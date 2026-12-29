import {
  DEFAULT_GOVERNANCE,
  computeGenesisHash,
  computeRollingRoot,
  createEventEnvelope,
  getWeightPolicy,
  reduceLedger,
  verifyLedgerChain,
  type ActorSnapshot,
  type ChainVerificationResult,
  type EventPayloadMap,
  type GenesisBlock,
  type HeadPointer,
  type LedgerEntry,
  type LedgerEvent,
  type LedgerEventType,
  type LedgerState,
  type RedactedEventStub,
  type WeightPolicy,
} from '@ireport/core'

export interface RepoInfo {
  mode: 'local-git' | 'github'
  owner?: string
  repo?: string
  branch: string
  repoUrl?: string
  rawBaseUrl?: string
  localPath?: string
}

export interface AppendBuilderContext {
  nextSeq: number
  prevHash: string
  rollingRoot: string
  head: HeadPointer
}

export interface AppendBuilderResult {
  event: LedgerEvent
  nextRollingRoot: string
}

export interface AppendCommitResult {
  event: LedgerEvent
  head: HeadPointer
  commitSha: string
  commitUrl?: string
}

export interface LoadedLedger {
  genesis: GenesisBlock
  head: HeadPointer
  entries: LedgerEntry[]
  commitSha: string
}

export interface LedgerStore {
  getRepoInfo(): RepoInfo
  initIfEmpty(genesis?: GenesisBlock): Promise<void>
  loadAll(): Promise<LoadedLedger>
  appendEvent(
    builder: (ctx: AppendBuilderContext) => Promise<AppendBuilderResult>,
  ): Promise<AppendCommitResult>
  applyComplianceTombstone?(params: {
    targetSeq: number
    stub: RedactedEventStub
    tombstoneBuilder: (ctx: AppendBuilderContext) => Promise<AppendBuilderResult>
  }): Promise<AppendCommitResult>
}

export function buildDefaultGenesis(repoHint = 'local/ireport-ledger'): GenesisBlock {
  return {
    protocol_version: 1,
    chain_id: 'ireport-v1',
    repo_hint: repoHint,
    created_at: new Date().toISOString(),
    default_governance: { ...DEFAULT_GOVERNANCE },
    compliance_maintainers: [],
  }
}

export class LedgerService {
  private genesis!: GenesisBlock
  private head!: HeadPointer
  private entries: LedgerEntry[] = []
  private state!: LedgerState
  private verification!: ChainVerificationResult
  private commitSha = ''
  private writeChain: Promise<unknown> = Promise.resolve()
  private pendingSync: Promise<void> | null = null
  private syncTimer: ReturnType<typeof setInterval> | null = null
  private initialized = false

  constructor(
    private readonly store: LedgerStore,
    private readonly options: {
      weightPolicy?: WeightPolicy
      syncIntervalMs?: number
      defaultGenesis?: GenesisBlock
    } = {},
  ) {}

  async init(): Promise<void> {
    await this.store.initIfEmpty(this.options.defaultGenesis)
    await this.loadAndRebuildInternal()
    this.initialized = true

    if (this.options.syncIntervalMs && this.options.syncIntervalMs > 0) {
      this.syncTimer = setInterval(() => {
        void this.syncFromStore().catch(() => {
          // Periodic background sync tolerates transient GitHub network blips
        })
      }, this.options.syncIntervalMs)
      this.syncTimer.unref?.()
    }
  }

  stop(): void {
    if (this.syncTimer) {
      clearInterval(this.syncTimer)
      this.syncTimer = null
    }
  }

  private ensureInit(): void {
    if (!this.initialized) {
      throw new Error('LedgerService not initialized; call init() first')
    }
  }

  private async rebuildDerivedState(): Promise<void> {
    this.verification = await verifyLedgerChain(this.genesis, this.entries, this.head)
    if (this.verification.status === 'TAMPER_DETECTED') {
      console.error(
        `[iReport] INTEGRITY WARNING: chain verification detected ${this.verification.errors.length} issue(s)`,
        this.verification.errors,
      )
    }
    this.state = reduceLedger(this.genesis, this.entries, {
      weightPolicy: this.options.weightPolicy,
      verifiedTombstoneSeqs: new Set(this.verification.verifiedTombstoneSeqs),
    })
  }

  private async loadAndRebuildInternal(): Promise<void> {
    const loaded = await this.store.loadAll()
    this.genesis = loaded.genesis
    this.head = loaded.head
    this.entries = loaded.entries
    this.commitSha = loaded.commitSha
    await this.rebuildDerivedState()
  }

  /** Serialized & single-flight sync through writeChain so an older sync never rolls back a newer append. */
  async syncFromStore(): Promise<void> {
    if (this.pendingSync) return this.pendingSync
    const task = this.writeChain.then(
      () => this.loadAndRebuildInternal(),
      () => this.loadAndRebuildInternal(),
    )
    this.pendingSync = task.finally(() => {
      this.pendingSync = null
    })
    this.writeChain = this.pendingSync.catch(() => {})
    return this.pendingSync
  }

  getRepoInfo(): RepoInfo {
    return this.store.getRepoInfo()
  }

  getState(): LedgerState {
    this.ensureInit()
    return this.state
  }

  getWeightPolicy(): WeightPolicy {
    this.ensureInit()
    return this.options.weightPolicy ?? getWeightPolicy(this.state.weightPolicyId)
  }

  getVerification(): ChainVerificationResult {
    this.ensureInit()
    return this.verification
  }

  getHead(): HeadPointer {
    this.ensureInit()
    return this.head
  }

  getCommitSha(): string {
    this.ensureInit()
    return this.commitSha
  }

  exportLedger(): {
    genesis: GenesisBlock
    head: HeadPointer
    entries: LedgerEntry[]
    commitSha: string
    repo: RepoInfo
  } {
    this.ensureInit()
    return {
      genesis: this.genesis,
      head: this.head,
      entries: this.entries,
      commitSha: this.commitSha,
      repo: this.store.getRepoInfo(),
    }
  }

  async append<T extends LedgerEventType>(
    actor: ActorSnapshot,
    type: T,
    payloadFactory: (seq: number, state: LedgerState) => EventPayloadMap[T],
    validateBeforeWrite?: (
      state: LedgerState,
      nowIso: string,
    ) => { ok: boolean; error?: string; status?: 400 | 403 | 404 | 409 | 410; code?: string },
  ): Promise<AppendCommitResult> {
    this.ensureInit()

    const run = async (): Promise<AppendCommitResult> => {
      const nowIso = new Date().toISOString()
      if (validateBeforeWrite) {
        const check = validateBeforeWrite(this.state, nowIso)
        if (!check.ok) {
          throw new LedgerRuleError(check.error ?? '操作不符合账本规则', check.status ?? 400, check.code)
        }
      }

      const result = await this.store.appendEvent(async ({ nextSeq, prevHash, rollingRoot }) => {
        if (nextSeq !== this.entries.length + 1) {
          // Another instance committed ahead of our local cache; refresh inside the lock before building payload
          await this.loadAndRebuildInternal()
          if (validateBeforeWrite) {
            const recheck = validateBeforeWrite(this.state, nowIso)
            if (!recheck.ok) {
              throw new LedgerRuleError(
                recheck.error ?? '操作不符合账本规则',
                recheck.status ?? 400,
                recheck.code,
              )
            }
          }
        }
        const payload = payloadFactory(nextSeq, this.state)
        const event = await createEventEnvelope({
          seq: nextSeq,
          prev_hash: prevHash,
          timestamp: nowIso,
          type,
          actor,
          payload,
        })
        const nextRollingRoot = await computeRollingRoot(rollingRoot, event.event_hash)
        return { event, nextRollingRoot }
      })

      if (result.event.seq === this.entries.length + 1) {
        this.entries = [...this.entries, result.event]
        this.head = result.head
        this.commitSha = result.commitSha
        await this.rebuildDerivedState()
      } else {
        await this.loadAndRebuildInternal()
      }

      return result
    }

    const nextTask = this.writeChain.then(run, run)
    this.writeChain = nextTask.catch(() => {})
    return nextTask
  }
}

export class LedgerRuleError extends Error {
  readonly status: 400 | 403 | 404 | 409 | 410
  readonly code?: string

  constructor(
    message: string,
    status: 400 | 403 | 404 | 409 | 410 = 400,
    code?: string,
  ) {
    super(message)
    this.name = 'LedgerRuleError'
    this.status = status
    this.code = code
  }
}

export async function createInitialHead(genesis: GenesisBlock): Promise<HeadPointer> {
  const genesisHash = await computeGenesisHash(genesis)
  return {
    latest_seq: 0,
    latest_hash: genesisHash,
    rolling_root: genesisHash,
    chunks: ['0000'],
    updated_at: genesis.created_at,
  }
}

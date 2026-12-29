import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {
  chunkFilePath,
  chunkIdForSeq,
  eventFilePath,
  type GenesisBlock,
  type HeadPointer,
  type LedgerEntry,
  type RedactedEventStub,
} from '@ireport/core'
import {
  buildDefaultGenesis,
  createInitialHead,
  type AppendBuilderContext,
  type AppendBuilderResult,
  type AppendCommitResult,
  type LedgerStore,
  type LoadedLedger,
  type RepoInfo,
} from './store.js'

export class LocalGitLedgerStore implements LedgerStore {
  private readonly branch: string

  constructor(
    private readonly dir: string,
    branch = 'main',
  ) {
    this.branch = branch
  }

  private git(args: string[]): string {
    return execFileSync('git', ['-C', this.dir, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
  }

  getRepoInfo(): RepoInfo {
    return {
      mode: 'local-git',
      branch: this.branch,
      localPath: this.dir,
    }
  }

  async initIfEmpty(customGenesis?: GenesisBlock): Promise<void> {
    fs.mkdirSync(this.dir, { recursive: true })
    if (!fs.existsSync(path.join(this.dir, '.git'))) {
      execFileSync('git', ['init', '-b', this.branch, this.dir], {
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      this.git(['config', 'user.name', 'iReport Ledger Bot'])
      this.git(['config', 'user.email', 'ledger@ireport.local'])
    }

    const genesisPath = path.join(this.dir, 'ledger/genesis.json')
    if (fs.existsSync(genesisPath)) {
      return
    }

    const genesis = customGenesis ?? buildDefaultGenesis('local/ireport-ledger')
    const head = await createInitialHead(genesis)

    fs.mkdirSync(path.join(this.dir, 'ledger/chunks'), { recursive: true })
    fs.mkdirSync(path.join(this.dir, 'ledger/events'), { recursive: true })
    fs.writeFileSync(genesisPath, `${JSON.stringify(genesis, null, 2)}\n`, 'utf8')
    fs.writeFileSync(
      path.join(this.dir, 'ledger/head.json'),
      `${JSON.stringify(head, null, 2)}\n`,
      'utf8',
    )
    fs.writeFileSync(path.join(this.dir, 'ledger/chunks/0000.ndjson'), '', 'utf8')
    fs.writeFileSync(
      path.join(this.dir, 'README.md'),
      `# iReport Append-Only Ledger\n\nChain ID: \`${genesis.chain_id}\`\n\nEvery report, evidence addendum, community vote, and dispute is stored here as an append-only SHA-256 hash-chained JSON event.\n`,
      'utf8',
    )

    this.git(['add', 'README.md', 'ledger/genesis.json', 'ledger/head.json', 'ledger/chunks/0000.ndjson'])
    this.git(['commit', '-m', `chore(ledger): initialize genesis block (${genesis.chain_id})`])
  }

  async loadAll(): Promise<LoadedLedger> {
    const genesis = JSON.parse(
      fs.readFileSync(path.join(this.dir, 'ledger/genesis.json'), 'utf8'),
    ) as GenesisBlock
    const head = JSON.parse(
      fs.readFileSync(path.join(this.dir, 'ledger/head.json'), 'utf8'),
    ) as HeadPointer

    const entries: LedgerEntry[] = []
    for (const chunkId of head.chunks) {
      const p = path.join(this.dir, chunkFilePath(chunkId))
      if (!fs.existsSync(p)) continue
      const raw = fs.readFileSync(p, 'utf8')
      for (const line of raw.split('\n')) {
        const trimmed = line.trim()
        if (!trimmed) continue
        entries.push(JSON.parse(trimmed) as LedgerEntry)
      }
    }

    entries.sort((a, b) => a.seq - b.seq)
    const commitSha = this.git(['rev-parse', 'HEAD'])
    return { genesis, head, entries, commitSha }
  }

  async appendEvent(
    builder: (ctx: AppendBuilderContext) => Promise<AppendBuilderResult>,
  ): Promise<AppendCommitResult> {
    const headPath = path.join(this.dir, 'ledger/head.json')
    const head = JSON.parse(fs.readFileSync(headPath, 'utf8')) as HeadPointer

    const { event, nextRollingRoot } = await builder({
      nextSeq: head.latest_seq + 1,
      prevHash: head.latest_hash,
      rollingRoot: head.rolling_root,
      head,
    })

    const evRel = eventFilePath(event.seq)
    const evAbs = path.join(this.dir, evRel)
    fs.mkdirSync(path.dirname(evAbs), { recursive: true })
    fs.writeFileSync(evAbs, `${JSON.stringify(event, null, 2)}\n`, 'utf8')

    const chunkId = chunkIdForSeq(event.seq)
    const chunkRel = chunkFilePath(chunkId)
    const chunkAbs = path.join(this.dir, chunkRel)
    fs.mkdirSync(path.dirname(chunkAbs), { recursive: true })
    fs.appendFileSync(chunkAbs, `${JSON.stringify(event)}\n`, 'utf8')

    const chunks = head.chunks.includes(chunkId) ? [...head.chunks] : [...head.chunks, chunkId]
    const nextHead: HeadPointer = {
      latest_seq: event.seq,
      latest_hash: event.event_hash,
      rolling_root: nextRollingRoot,
      chunks,
      updated_at: event.timestamp,
    }
    fs.writeFileSync(headPath, `${JSON.stringify(nextHead, null, 2)}\n`, 'utf8')

    this.git(['add', evRel, chunkRel, 'ledger/head.json'])
    const msg = `feat(ledger): #${String(event.seq).padStart(6, '0')} ${event.type} [${event.event_hash.slice(0, 8)}]`
    this.git(['commit', '-m', msg])
    const commitSha = this.git(['rev-parse', 'HEAD'])

    return {
      event,
      head: nextHead,
      commitSha,
    }
  }

  async applyComplianceTombstone(params: {
    targetSeq: number
    stub: RedactedEventStub
    tombstoneBuilder: (ctx: AppendBuilderContext) => Promise<AppendBuilderResult>
  }): Promise<AppendCommitResult> {
    const headPath = path.join(this.dir, 'ledger/head.json')
    const head = JSON.parse(fs.readFileSync(headPath, 'utf8')) as HeadPointer

    const { event, nextRollingRoot } = await params.tombstoneBuilder({
      nextSeq: head.latest_seq + 1,
      prevHash: head.latest_hash,
      rollingRoot: head.rolling_root,
      head,
    })

    // 1. Overwrite target single-event file with redacted stub
    const targetEvRel = eventFilePath(params.targetSeq)
    const targetEvAbs = path.join(this.dir, targetEvRel)
    fs.writeFileSync(targetEvAbs, `${JSON.stringify(params.stub, null, 2)}\n`, 'utf8')

    // 2. Replace target line inside its chunk NDJSON
    const targetChunkId = chunkIdForSeq(params.targetSeq)
    const targetChunkRel = chunkFilePath(targetChunkId)
    const targetChunkAbs = path.join(this.dir, targetChunkRel)
    const existingLines = fs
      .readFileSync(targetChunkAbs, 'utf8')
      .split('\n')
      .filter((l) => l.trim().length > 0)
    let replaced = false
    const updatedTargetLines = existingLines.map((line) => {
      const parsed = JSON.parse(line) as LedgerEntry
      if (parsed.seq === params.targetSeq) {
        replaced = true
        return JSON.stringify(params.stub)
      }
      return line
    })
    if (!replaced) {
      throw new Error(`Target seq #${params.targetSeq} was not found in ${targetChunkRel}`)
    }
    fs.writeFileSync(targetChunkAbs, `${updatedTargetLines.join('\n')}\n`, 'utf8')

    // 3. Write new compliance.tombstone event file & append to its chunk
    const tombEvRel = eventFilePath(event.seq)
    const tombEvAbs = path.join(this.dir, tombEvRel)
    fs.mkdirSync(path.dirname(tombEvAbs), { recursive: true })
    fs.writeFileSync(tombEvAbs, `${JSON.stringify(event, null, 2)}\n`, 'utf8')

    const tombChunkId = chunkIdForSeq(event.seq)
    const tombChunkRel = chunkFilePath(tombChunkId)
    const tombChunkAbs = path.join(this.dir, tombChunkRel)
    fs.mkdirSync(path.dirname(tombChunkAbs), { recursive: true })
    fs.appendFileSync(tombChunkAbs, `${JSON.stringify(event)}\n`, 'utf8')

    // 4. Update head.json
    const chunks = head.chunks.includes(tombChunkId)
      ? [...head.chunks]
      : [...head.chunks, tombChunkId]
    const nextHead: HeadPointer = {
      latest_seq: event.seq,
      latest_hash: event.event_hash,
      rolling_root: nextRollingRoot,
      chunks,
      updated_at: event.timestamp,
    }
    fs.writeFileSync(headPath, `${JSON.stringify(nextHead, null, 2)}\n`, 'utf8')

    const toStage = Array.from(
      new Set([targetEvRel, targetChunkRel, tombEvRel, tombChunkRel, 'ledger/head.json']),
    )
    this.git(['add', ...toStage])
    this.git([
      'commit',
      '-m',
      `compliance(ledger): #${String(event.seq).padStart(6, '0')} tombstone target=#${params.targetSeq} [${event.event_hash.slice(0, 8)}]`,
    ])
    const commitSha = this.git(['rev-parse', 'HEAD'])

    return {
      event,
      head: nextHead,
      commitSha,
    }
  }
}

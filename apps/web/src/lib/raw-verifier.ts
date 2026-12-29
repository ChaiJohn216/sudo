import {
  chunkFilePath,
  reduceLedger,
  verifyLedgerChain,
  type ChainVerificationResult,
  type GenesisBlock,
  type HeadPointer,
  type LedgerEntry,
} from '@ireport/core'

export interface RawRepoTarget {
  owner: string
  repo: string
  branch?: string
}

export interface BrowserAuditResult {
  source: 'github-raw' | 'server-export'
  sourceLabel: string
  genesis: GenesisBlock
  head: HeadPointer
  entries: LedgerEntry[]
  verification: ChainVerificationResult
  reportCount: number
  disputeCount: number
  backendMatch: boolean | null
  checkedAt: string
}

export function parseGitHubRepoInput(raw: string): RawRepoTarget | null {
  const clean = raw
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/, '')
    .replace(/\/+$/, '')
  const parts = clean.split('/').filter(Boolean)
  if (parts.length < 2) return null
  let branch = 'main'
  if (parts.length >= 4 && (parts[2] === 'tree' || parts[2] === 'blob')) {
    branch = parts.slice(3).join('/')
  } else if (parts.length >= 3) {
    branch = parts.slice(2).join('/')
  }
  return {
    owner: parts[0],
    repo: parts[1],
    branch,
  }
}

export async function verifyFromRawGitHub(
  target: RawRepoTarget,
  options: {
    expectedBackendRollingRoot?: string
    fetchImpl?: typeof fetch
  } = {},
): Promise<BrowserAuditResult> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const branch = target.branch ?? 'main'
  const encodedBranch = branch.split('/').map(encodeURIComponent).join('/')
  const base = `https://raw.githubusercontent.com/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.repo)}/${encodedBranch}`

  const [genesisRes, headRes] = await Promise.all([
    fetchImpl(`${base}/ledger/genesis.json`, { cache: 'no-store' }),
    fetchImpl(`${base}/ledger/head.json`, { cache: 'no-store' }),
  ])

  if (!genesisRes.ok) {
    throw new Error(`无法从 raw.githubusercontent.com 读取 genesis.json (${genesisRes.status})`)
  }
  if (!headRes.ok) {
    throw new Error(`无法从 raw.githubusercontent.com 读取 head.json (${headRes.status})`)
  }

  const genesis = (await genesisRes.json()) as GenesisBlock
  const head = (await headRes.json()) as HeadPointer

  if (!Array.isArray(head.chunks) || head.chunks.some((id) => !/^\d{4,}$/.test(id))) {
    throw new Error('head.json 包含非法的分块文件名，已拒绝拉取')
  }

  const chunkTexts = await Promise.all(
    head.chunks.map(async (chunkId) => {
      const r = await fetchImpl(`${base}/${chunkFilePath(chunkId)}`, { cache: 'no-store' })
      if (!r.ok) {
        throw new Error(`无法读取分块 ${chunkFilePath(chunkId)} (${r.status})`)
      }
      return r.text()
    }),
  )

  const entries: LedgerEntry[] = []
  for (const text of chunkTexts) {
    for (const line of text.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      entries.push(JSON.parse(trimmed) as LedgerEntry)
    }
  }
  entries.sort((a, b) => a.seq - b.seq)

  const verification = await verifyLedgerChain(genesis, entries, head)
  const reduced = reduceLedger(genesis, entries, {
    verifiedTombstoneSeqs: new Set(verification.verifiedTombstoneSeqs),
  })
  const backendMatch =
    options.expectedBackendRollingRoot !== undefined
      ? verification.rollingRoot === options.expectedBackendRollingRoot
      : null

  return {
    source: 'github-raw',
    sourceLabel: `raw.githubusercontent.com/${target.owner}/${target.repo}@${branch}`,
    genesis,
    head,
    entries,
    verification,
    reportCount: reduced.reportOrder.length,
    disputeCount: Object.keys(reduced.disputesById).length,
    backendMatch,
    checkedAt: new Date().toISOString(),
  }
}

export async function verifyFromExportedLedger(exported: {
  genesis: GenesisBlock
  head: HeadPointer
  entries: LedgerEntry[]
  sourceLabel: string
}): Promise<BrowserAuditResult> {
  const verification = await verifyLedgerChain(exported.genesis, exported.entries, exported.head)
  const reduced = reduceLedger(exported.genesis, exported.entries, {
    verifiedTombstoneSeqs: new Set(verification.verifiedTombstoneSeqs),
  })
  return {
    source: 'server-export',
    sourceLabel: exported.sourceLabel,
    genesis: exported.genesis,
    head: exported.head,
    entries: exported.entries,
    verification,
    reportCount: reduced.reportOrder.length,
    disputeCount: Object.keys(reduced.disputesById).length,
    backendMatch: true,
    checkedAt: new Date().toISOString(),
  }
}

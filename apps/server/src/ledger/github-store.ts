import {
  chunkFilePath,
  chunkIdForSeq,
  eventFilePath,
  type GenesisBlock,
  type HeadPointer,
  type LedgerEntry,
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

export interface GitHubLedgerConfig {
  owner: string
  repo: string
  branch: string
  token: string
  apiBaseUrl?: string
  maxRetries?: number
}

interface GitHubContentResponse {
  content?: string
  encoding?: string
  size?: number
  sha?: string
}

export class GitHubLedgerStore implements LedgerStore {
  private readonly apiBase: string
  private readonly maxRetries: number

  constructor(
    private readonly config: GitHubLedgerConfig,
    private readonly fetchImpl: typeof fetch = globalThis.fetch,
  ) {
    this.apiBase = (config.apiBaseUrl ?? 'https://api.github.com').replace(/\/$/, '')
    this.maxRetries = config.maxRetries ?? 5
  }

  getRepoInfo(): RepoInfo {
    const { owner, repo, branch } = this.config
    return {
      mode: 'github',
      owner,
      repo,
      branch,
      repoUrl: `https://github.com/${owner}/${repo}`,
      rawBaseUrl: `https://raw.githubusercontent.com/${owner}/${repo}/${branch}`,
    }
  }

  private headers(accept = 'application/vnd.github+json'): Record<string, string> {
    return {
      Accept: accept,
      Authorization: `Bearer ${this.config.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'iReport-Ledger-Gateway/1.0',
      'Content-Type': 'application/json',
    }
  }

  private repoUrl(subpath: string): string {
    return `${this.apiBase}/repos/${this.config.owner}/${this.config.repo}${subpath}`
  }

  private async ghJson<T>(subpath: string, init: RequestInit = {}): Promise<T> {
    const res = await this.fetchImpl(this.repoUrl(subpath), {
      ...init,
      headers: {
        ...this.headers(),
        ...(init.headers as Record<string, string> | undefined),
      },
    })
    if (!res.ok) {
      const text = await res.text()
      const err = new Error(
        `GitHub API ${init.method ?? 'GET'} ${subpath} failed (${res.status}): ${text}`,
      )
      ;(err as Error & { status?: number }).status = res.status
      throw err
    }
    return (await res.json()) as T
  }

  /**
   * Uses `Accept: application/vnd.github.raw+json` which supports up to 100 MB raw payloads
   * (avoiding the 1 MB base64 inline truncation limit of the standard JSON Contents API).
   * Also safely decodes base64 JSON envelopes if an endpoint/test responds with JSON metadata.
   */
  private async readTextFile(filePath: string, ref: string): Promise<string | null> {
    const res = await this.fetchImpl(
      this.repoUrl(`/contents/${filePath}?ref=${encodeURIComponent(ref)}`),
      { headers: this.headers('application/vnd.github.raw+json') },
    )
    if (res.status === 404) return null
    if (!res.ok) {
      throw new Error(`Failed to read ${filePath} from GitHub (${res.status})`)
    }

    const rawBody = await res.text()
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase()
    if (contentType.includes('application/json') || rawBody.trimStart().startsWith('{"content":')) {
      try {
        const parsed = JSON.parse(rawBody) as GitHubContentResponse
        if (typeof parsed === 'object' && parsed !== null && 'content' in parsed) {
          if (parsed.encoding === 'none' || ((parsed.size ?? 0) > 0 && !parsed.content)) {
            throw new Error(
              `GitHub Contents API returned truncated/empty content for ${filePath} (size=${parsed.size ?? 'unknown'})`,
            )
          }
          if (parsed.content !== undefined) {
            return Buffer.from(parsed.content.replace(/\n/g, ''), 'base64').toString('utf8')
          }
        }
      } catch (err) {
        if (err instanceof Error && err.message.includes('truncated/empty')) throw err
        // Otherwise it's a genuine JSON file (genesis.json / head.json) returned raw!
      }
    }
    return rawBody
  }

  async initIfEmpty(customGenesis?: GenesisBlock): Promise<void> {
    const refRes = await this.fetchImpl(
      this.repoUrl(`/git/ref/heads/${encodeURIComponent(this.config.branch)}`),
      { headers: this.headers() },
    )
    let parentCommitSha: string | null = null
    if (refRes.ok) {
      const refData = (await refRes.json()) as { object: { sha: string } }
      parentCommitSha = refData.object.sha
      const [existingGenesis, existingHead] = await Promise.all([
        this.readTextFile('ledger/genesis.json', parentCommitSha),
        this.readTextFile('ledger/head.json', parentCommitSha),
      ])
      if (existingGenesis && existingHead) return
      if (existingGenesis && !existingHead) {
        throw new Error(
          'GitHub ledger repo is half-initialized (found ledger/genesis.json without ledger/head.json)',
        )
      }
    }

    const genesis =
      customGenesis ?? buildDefaultGenesis(`${this.config.owner}/${this.config.repo}`)
    const head = await createInitialHead(genesis)
    const files: Array<{ path: string; content: string }> = [
      {
        path: 'README.md',
        content: `# iReport Append-Only Ledger\n\nChain ID: \`${genesis.chain_id}\`\n\nImmutable SHA-256 hash-chained community ledger for iReport.\n`,
      },
      { path: 'ledger/genesis.json', content: `${JSON.stringify(genesis, null, 2)}\n` },
      { path: 'ledger/head.json', content: `${JSON.stringify(head, null, 2)}\n` },
      { path: 'ledger/chunks/0000.ndjson', content: '' },
    ]

    if (parentCommitSha) {
      // Branch already exists (e.g. default GitHub README.md): initialize atomically via Git Data API
      const commitData = await this.ghJson<{ tree: { sha: string } }>(
        `/git/commits/${parentCommitSha}`,
      )
      const blobs = await Promise.all(
        files.map((f) =>
          this.ghJson<{ sha: string }>('/git/blobs', {
            method: 'POST',
            body: JSON.stringify({ content: f.content, encoding: 'utf-8' }),
          }).then((b) => ({ path: f.path, mode: '100644' as const, type: 'blob' as const, sha: b.sha })),
        ),
      )
      const tree = await this.ghJson<{ sha: string }>('/git/trees', {
        method: 'POST',
        body: JSON.stringify({ base_tree: commitData.tree.sha, tree: blobs }),
      })
      const newCommit = await this.ghJson<{ sha: string }>('/git/commits', {
        method: 'POST',
        body: JSON.stringify({
          message: `chore(ledger): initialize genesis block (${genesis.chain_id})`,
          tree: tree.sha,
          parents: [parentCommitSha],
        }),
      })
      await this.ghJson(`/git/refs/heads/${encodeURIComponent(this.config.branch)}`, {
        method: 'PATCH',
        body: JSON.stringify({ sha: newCommit.sha, force: false }),
      })
      return
    }

    // Completely empty repo (no branch yet): bootstrap first file via Contents API, then atomic commit rest
    const first = files[0]
    await this.ghJson(`/contents/${first.path}`, {
      method: 'PUT',
      body: JSON.stringify({
        message: `chore(ledger): bootstrap ${first.path}`,
        content: Buffer.from(first.content, 'utf8').toString('base64'),
        branch: this.config.branch,
      }),
    })
    // Now branch exists -> commit genesis/head/chunk0 atomically
    await this.initIfEmpty(genesis)
  }

  async loadAll(): Promise<LoadedLedger> {
    const refData = await this.ghJson<{ object: { sha: string } }>(
      `/git/ref/heads/${encodeURIComponent(this.config.branch)}`,
    )
    const commitSha = refData.object.sha
    const [genesisText, headText] = await Promise.all([
      this.readTextFile('ledger/genesis.json', commitSha),
      this.readTextFile('ledger/head.json', commitSha),
    ])
    if (!genesisText || !headText) {
      throw new Error('GitHub ledger repository is missing ledger/genesis.json or ledger/head.json')
    }
    const genesis = JSON.parse(genesisText) as GenesisBlock
    const head = JSON.parse(headText) as HeadPointer

    const chunkTexts = await Promise.all(
      head.chunks.map((chunkId) => this.readTextFile(chunkFilePath(chunkId), commitSha)),
    )

    const entries: LedgerEntry[] = []
    for (const raw of chunkTexts) {
      if (!raw) continue
      for (const line of raw.split('\n')) {
        const trimmed = line.trim()
        if (!trimmed) continue
        entries.push(JSON.parse(trimmed) as LedgerEntry)
      }
    }
    entries.sort((a, b) => a.seq - b.seq)
    return { genesis, head, entries, commitSha }
  }

  async appendEvent(
    builder: (ctx: AppendBuilderContext) => Promise<AppendBuilderResult>,
  ): Promise<AppendCommitResult> {
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      // 1. Read remote HEAD ref & base tree
      const refData = await this.ghJson<{ object: { sha: string } }>(
        `/git/ref/heads/${encodeURIComponent(this.config.branch)}`,
      )
      const parentCommitSha = refData.object.sha
      const commitData = await this.ghJson<{ tree: { sha: string } }>(
        `/git/commits/${parentCommitSha}`,
      )
      const baseTreeSha = commitData.tree.sha

      const headText = await this.readTextFile('ledger/head.json', parentCommitSha)
      if (!headText) {
        throw new Error('Missing ledger/head.json in GitHub ledger repo')
      }
      const head = JSON.parse(headText) as HeadPointer

      // 2. Build next event linked to fresh remote head
      const { event, nextRollingRoot } = await builder({
        nextSeq: head.latest_seq + 1,
        prevHash: head.latest_hash,
        rollingRoot: head.rolling_root,
        head,
      })

      const evPath = eventFilePath(event.seq)
      const chunkId = chunkIdForSeq(event.seq)
      const chunkPath = chunkFilePath(chunkId)
      const existingChunk = (await this.readTextFile(chunkPath, parentCommitSha)) ?? ''
      const normalizedPrefix =
        existingChunk.length > 0 && !existingChunk.endsWith('\n')
          ? `${existingChunk}\n`
          : existingChunk
      const nextChunkContent = `${normalizedPrefix}${JSON.stringify(event)}\n`

      const chunks = head.chunks.includes(chunkId) ? [...head.chunks] : [...head.chunks, chunkId]
      const nextHead: HeadPointer = {
        latest_seq: event.seq,
        latest_hash: event.event_hash,
        rolling_root: nextRollingRoot,
        chunks,
        updated_at: event.timestamp,
      }

      // 3. Create 3 blobs in parallel
      const [evBlob, chunkBlob, headBlob] = await Promise.all([
        this.ghJson<{ sha: string }>('/git/blobs', {
          method: 'POST',
          body: JSON.stringify({
            content: `${JSON.stringify(event, null, 2)}\n`,
            encoding: 'utf-8',
          }),
        }),
        this.ghJson<{ sha: string }>('/git/blobs', {
          method: 'POST',
          body: JSON.stringify({
            content: nextChunkContent,
            encoding: 'utf-8',
          }),
        }),
        this.ghJson<{ sha: string }>('/git/blobs', {
          method: 'POST',
          body: JSON.stringify({
            content: `${JSON.stringify(nextHead, null, 2)}\n`,
            encoding: 'utf-8',
          }),
        }),
      ])

      // 4. Create tree & commit
      const tree = await this.ghJson<{ sha: string }>('/git/trees', {
        method: 'POST',
        body: JSON.stringify({
          base_tree: baseTreeSha,
          tree: [
            { path: evPath, mode: '100644', type: 'blob', sha: evBlob.sha },
            { path: chunkPath, mode: '100644', type: 'blob', sha: chunkBlob.sha },
            { path: 'ledger/head.json', mode: '100644', type: 'blob', sha: headBlob.sha },
          ],
        }),
      })

      const commitMsg = `feat(ledger): #${String(event.seq).padStart(6, '0')} ${event.type} [${event.event_hash.slice(0, 8)}]`
      const newCommit = await this.ghJson<{ sha: string }>('/git/commits', {
        method: 'POST',
        body: JSON.stringify({
          message: commitMsg,
          tree: tree.sha,
          parents: [parentCommitSha],
        }),
      })

      // 5. Atomic CAS ref update (force: false guarantees linear chain without forks)
      const patchRes = await this.fetchImpl(
        this.repoUrl(`/git/refs/heads/${encodeURIComponent(this.config.branch)}`),
        {
          method: 'PATCH',
          headers: this.headers(),
          body: JSON.stringify({
            sha: newCommit.sha,
            force: false,
          }),
        },
      )

      if (patchRes.ok) {
        return {
          event,
          head: nextHead,
          commitSha: newCommit.sha,
          commitUrl: `https://github.com/${this.config.owner}/${this.config.repo}/commit/${newCommit.sha}`,
        }
      }

      if ((patchRes.status === 422 || patchRes.status === 409) && attempt < this.maxRetries) {
        const delayMs = 30 + Math.floor(Math.random() * 90) * attempt
        await new Promise((r) => setTimeout(r, delayMs))
        continue
      }

      const errText = await patchRes.text()
      throw new Error(
        `GitHub ref update failed after ${attempt} attempt(s) (${patchRes.status}): ${errText}`,
      )
    }

    throw new Error('Exhausted GitHub CAS retries')
  }
}

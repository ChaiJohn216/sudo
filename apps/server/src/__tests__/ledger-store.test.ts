import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_GOVERNANCE,
  computeGenesisHash,
  computeRollingRoot,
  createEventEnvelope,
  verifyLedgerChain,
  type ActorSnapshot,
  type GenesisBlock,
  type HeadPointer,
  type LedgerEvent,
} from '@ireport/core'
import { GitHubLedgerStore } from '../ledger/github-store.js'
import { LocalGitLedgerStore } from '../ledger/local-git-store.js'
import { LedgerService } from '../ledger/store.js'

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ireport-ledger-test-'))
  tempDirs.push(dir)
  return dir
}

function makeActor(id: number, login: string): ActorSnapshot {
  return {
    github_id: id,
    github_login: login,
    avatar_url: `https://avatars.githubusercontent.com/u/${id}?v=4`,
    github_created_at: '2020-01-01T00:00:00.000Z',
    github_public_repos: 18,
    github_followers: 33,
  }
}

describe('LocalGitLedgerStore & LedgerService', () => {
  it('commits dual-layer event + chunk ndjson + head to a real local git repo and passes chain verification', async () => {
    const dir = makeTempDir()
    const store = new LocalGitLedgerStore(dir)
    const service = new LedgerService(store)
    await service.init()

    const alice = makeActor(101, 'alice')
    const bob = makeActor(102, 'bob')

    const r1 = await service.append(alice, 'report.created', (seq) => ({
      report_id: `rpt_${seq}`,
      subject: 'TestVendor',
      category: 'ai-service',
      title: 'Rate limit changed silently without changelog',
      summary: 'Observed sudden 50% TPM cut across paid keys.',
      body_md: 'Benchmark logs and response headers attached.',
      evidence: [{ label: 'Header dump', sha256: 'b'.repeat(64) }],
    }))
    expect(r1.event.seq).toBe(1)

    const v1 = await service.append(bob, 'vote.cast', () => ({
      report_id: 'rpt_1',
      stance: 'credible',
      reason: 'Confirmed on my team workspace as well.',
      attestation_refs: [],
    }))
    expect(v1.event.seq).toBe(2)

    // Verify files exist on disk in dual-layer layout
    expect(fs.existsSync(path.join(dir, 'ledger/genesis.json'))).toBe(true)
    expect(fs.existsSync(path.join(dir, 'ledger/head.json'))).toBe(true)
    expect(fs.existsSync(path.join(dir, 'ledger/events/0000/00000001.json'))).toBe(true)
    expect(fs.existsSync(path.join(dir, 'ledger/events/0000/00000002.json'))).toBe(true)
    expect(fs.existsSync(path.join(dir, 'ledger/chunks/0000.ndjson'))).toBe(true)

    // Verify real git commits (1 genesis + 2 events = 3 commits)
    const commitCount = Number(
      execFileSync('git', ['-C', dir, 'rev-list', '--count', 'HEAD'], { encoding: 'utf8' }).trim(),
    )
    expect(commitCount).toBe(3)

    // Verify chain integrity via @ireport/core
    const exported = service.exportLedger()
    const verification = await verifyLedgerChain(
      exported.genesis,
      exported.entries,
      exported.head,
    )
    expect(verification.status).toBe('VERIFIED')
    expect(verification.verifiedCount).toBe(2)
  })

  it('serializes concurrent writes with zero lost events and unbroken hash linkage', async () => {
    const dir = makeTempDir()
    const store = new LocalGitLedgerStore(dir)
    const service = new LedgerService(store)
    await service.init()

    const author = makeActor(1, 'author')
    await service.append(author, 'report.created', (seq) => ({
      report_id: `rpt_${seq}`,
      subject: 'ConcurrencyTest',
      category: 'security',
      title: 'Concurrent voting stress report',
      summary: 'Testing simultaneous community votes.',
      body_md: 'Detailed stress test body content here.',
      evidence: [],
    }))

    const voters = [2, 3, 4, 5, 6].map((id) => makeActor(id, `dev${id}`))
    const results = await Promise.all(
      voters.map((voter) =>
        service.append(voter, 'vote.cast', () => ({
          report_id: 'rpt_1',
          stance: 'credible',
          reason: `Vote from ${voter.github_login}`,
          attestation_refs: [],
        })),
      ),
    )

    const seqs = results.map((r) => r.event.seq).sort((a, b) => a - b)
    expect(seqs).toEqual([2, 3, 4, 5, 6])

    const exported = service.exportLedger()
    const verified = await verifyLedgerChain(exported.genesis, exported.entries, exported.head)
    expect(verified.status).toBe('VERIFIED')
    expect(verified.verifiedCount).toBe(6)
    expect(service.getState().reportsById['rpt_1'].confidence.credibleWeight).toBe(5)
  })
})

describe('GitHubLedgerStore — CAS 422 conflict retry', () => {
  it('reloads remote head and re-sequences event when PATCH git/refs returns 422 non-fast-forward', async () => {
    const genesis: GenesisBlock = {
      protocol_version: 1,
      chain_id: 'ireport-gh-test',
      repo_hint: 'octo/ireport-ledger',
      created_at: '2026-12-29T00:00:00.000Z',
      default_governance: { ...DEFAULT_GOVERNANCE },
      compliance_maintainers: [],
    }
    const genesisHash = await computeGenesisHash(genesis)
    const otherActor = makeActor(77, 'other-instance')
    const remoteEvent1 = await createEventEnvelope({
      seq: 1,
      prev_hash: genesisHash,
      timestamp: '2026-12-29T00:01:00.000Z',
      type: 'report.created',
      actor: otherActor,
      payload: {
        report_id: 'rpt_1',
        subject: 'RemoteFirst',
        category: 'other',
        title: 'Committed by another Cloud Run instance',
        summary: 'Simulates concurrent write from instance B.',
        body_md: 'Full content from concurrent instance.',
        evidence: [],
      },
    })
    const remoteRoot1 = await computeRollingRoot(genesisHash, remoteEvent1.event_hash)

    // In-memory mock GitHub repository state
    let currentRefSha = 'commit_sha_0'
    let currentHead: HeadPointer = {
      latest_seq: 0,
      latest_hash: genesisHash,
      rolling_root: genesisHash,
      chunks: ['0000'],
      updated_at: '2026-12-29T00:00:00.000Z',
    }
    let chunk0Content = ''
    let patchAttempts = 0
    const patchForceValues: boolean[] = []
    const blobs = new Map<string, string>()
    let blobCounter = 0

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString()
      const method = (init?.method ?? 'GET').toUpperCase()

      if (method === 'GET' && url.includes('/git/ref/heads/main')) {
        return new Response(JSON.stringify({ object: { sha: currentRefSha } }), { status: 200 })
      }
      if (method === 'GET' && url.includes('/git/commits/')) {
        return new Response(JSON.stringify({ sha: currentRefSha, tree: { sha: `tree_${currentRefSha}` } }), {
          status: 200,
        })
      }
      if (method === 'GET' && url.includes('/contents/ledger/genesis.json')) {
        return new Response(
          JSON.stringify({ content: Buffer.from(JSON.stringify(genesis)).toString('base64') }),
          { status: 200 },
        )
      }
      if (method === 'GET' && url.includes('/contents/ledger/head.json')) {
        return new Response(
          JSON.stringify({ content: Buffer.from(JSON.stringify(currentHead)).toString('base64') }),
          { status: 200 },
        )
      }
      if (method === 'GET' && url.includes('/contents/ledger/chunks/0000.ndjson')) {
        return new Response(
          JSON.stringify({ content: Buffer.from(chunk0Content).toString('base64') }),
          { status: 200 },
        )
      }
      if (method === 'POST' && url.endsWith('/git/blobs')) {
        const body = JSON.parse(String(init?.body)) as { content: string }
        const sha = `blob_${++blobCounter}`
        blobs.set(sha, body.content)
        return new Response(JSON.stringify({ sha }), { status: 201 })
      }
      if (method === 'POST' && url.endsWith('/git/trees')) {
        return new Response(JSON.stringify({ sha: `tree_new_${blobCounter}` }), { status: 201 })
      }
      if (method === 'POST' && url.endsWith('/git/commits')) {
        return new Response(JSON.stringify({ sha: `commit_new_${blobCounter}` }), { status: 201 })
      }
      if (method === 'PATCH' && url.includes('/git/refs/heads/main')) {
        patchAttempts++
        const body = JSON.parse(String(init?.body)) as { sha: string; force: boolean }
        patchForceValues.push(body.force)
        if (patchAttempts === 1) {
          // Simulate concurrent commit winning the race!
          currentRefSha = 'commit_sha_1_concurrent'
          currentHead = {
            latest_seq: 1,
            latest_hash: remoteEvent1.event_hash,
            rolling_root: remoteRoot1,
            chunks: ['0000'],
            updated_at: remoteEvent1.timestamp,
          }
          chunk0Content = `${JSON.stringify(remoteEvent1)}\n`
          return new Response(
            JSON.stringify({ message: 'Update is not a fast forward' }),
            { status: 422 },
          )
        }
        currentRefSha = body.sha
        return new Response(JSON.stringify({ object: { sha: body.sha } }), { status: 200 })
      }
      return new Response('Not Found', { status: 404 })
    }

    const store = new GitHubLedgerStore(
      {
        owner: 'octo',
        repo: 'ireport-ledger',
        branch: 'main',
        token: 'ghp_test_token',
      },
      mockFetch,
    )

    const alice = makeActor(101, 'alice')
    const result = await store.appendEvent(async ({ nextSeq, prevHash, rollingRoot }) => {
      const ev: LedgerEvent = await createEventEnvelope({
        seq: nextSeq,
        prev_hash: prevHash,
        timestamp: '2026-12-29T00:02:00.000Z',
        type: 'vote.cast',
        actor: alice,
        payload: {
          report_id: 'rpt_1',
          stance: 'credible',
          reason: 'Re-sequenced cleanly after 422 conflict',
          attestation_refs: [],
        },
      })
      const nextRoot = await computeRollingRoot(rollingRoot, ev.event_hash)
      return { event: ev, nextRollingRoot: nextRoot }
    })

    expect(patchAttempts).toBe(2)
    expect(patchForceValues).toEqual([false, false])
    expect(result.event.seq).toBe(2)
    expect(result.event.prev_hash).toBe(remoteEvent1.event_hash)
    expect(result.commitSha).toMatch(/^commit_new_/)
  })

  it('initializes atomically via Git Data API when repo already has a default README commit and rejects truncated base64 content', async () => {
    let createdTreePaths: string[] = []
    let patchedRef = false
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString()
      const method = (init?.method ?? 'GET').toUpperCase()

      if (method === 'GET' && url.includes('/git/ref/heads/main')) {
        return new Response(JSON.stringify({ object: { sha: 'existing_readme_commit' } }), { status: 200 })
      }
      if (method === 'GET' && url.includes('/contents/ledger/')) {
        return new Response('Not Found', { status: 404 })
      }
      if (method === 'GET' && url.includes('/git/commits/existing_readme_commit')) {
        return new Response(JSON.stringify({ tree: { sha: 'readme_tree_sha' } }), { status: 200 })
      }
      if (method === 'POST' && url.endsWith('/git/blobs')) {
        return new Response(JSON.stringify({ sha: 'blob_init' }), { status: 201 })
      }
      if (method === 'POST' && url.endsWith('/git/trees')) {
        const body = JSON.parse(String(init?.body)) as { tree: Array<{ path: string }> }
        createdTreePaths = body.tree.map((t) => t.path).sort()
        return new Response(JSON.stringify({ sha: 'tree_init' }), { status: 201 })
      }
      if (method === 'POST' && url.endsWith('/git/commits')) {
        return new Response(JSON.stringify({ sha: 'commit_init' }), { status: 201 })
      }
      if (method === 'PATCH' && url.includes('/git/refs/heads/main')) {
        patchedRef = true
        return new Response(JSON.stringify({ object: { sha: 'commit_init' } }), { status: 200 })
      }
      return new Response('Not Found', { status: 404 })
    }

    const store = new GitHubLedgerStore(
      { owner: 'octo', repo: 'ireport-ledger', branch: 'main', token: 'tok' },
      mockFetch,
    )
    await store.initIfEmpty()
    expect(patchedRef).toBe(true)
    expect(createdTreePaths).toEqual([
      'README.md',
      'ledger/chunks/0000.ndjson',
      'ledger/genesis.json',
      'ledger/head.json',
    ])

    // Truncated (>1MB encoding: "none", empty content) response MUST throw loudly, never silently wipe chunk
    const truncFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/git/ref/heads/main')) {
        return new Response(JSON.stringify({ object: { sha: 'sha1' } }), { status: 200 })
      }
      return new Response(JSON.stringify({ encoding: 'none', size: 2_000_000, content: '' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    const store2 = new GitHubLedgerStore(
      { owner: 'octo', repo: 'ireport-ledger', branch: 'main', token: 'tok' },
      truncFetch,
    )
    await expect(store2.loadAll()).rejects.toThrow(/truncated\/empty/i)
  })
})

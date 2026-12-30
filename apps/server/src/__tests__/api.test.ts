import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { verifyLedgerChain, type GenesisBlock, type HeadPointer, type LedgerEntry } from '@ireport/core'
import { createApp } from '../app.js'
import { loadConfig, type ServerConfig } from '../config.js'
import { LocalGitLedgerStore } from '../ledger/local-git-store.js'
import { LedgerService } from '../ledger/store.js'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

async function buildTestApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ireport-api-test-'))
  tempDirs.push(dir)
  const store = new LocalGitLedgerStore(dir)
  const ledger = new LedgerService(store)
  await ledger.init()

  const config: ServerConfig = {
    nodeEnv: 'development',
    port: 8080,
    publicOrigin: 'http://localhost:8080',
    sessionSecret: 'test-session-secret-key-at-least-32-chars',
    ledgerMode: 'local-git',
    localLedgerDir: dir,
    githubBranch: 'main',
    enableDevAuth: true,
    syncIntervalMs: 0,
    weightPolicy: 'v1-uniform',
  }
  const app = createApp({ config, ledger })
  return { app, ledger, config }
}

async function loginDev(
  app: ReturnType<typeof createApp>,
  github_id: number,
  github_login: string,
): Promise<string> {
  const res = await app.request('/api/auth/dev-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ github_id, github_login }),
  })
  expect(res.status).toBe(200)
  const setCookie = res.headers.get('set-cookie')
  expect(setCookie).toBeTruthy()
  return setCookie!.split(';')[0]
}

describe('Server config & security guards', () => {
  it('refuses to start when NODE_ENV=production and ENABLE_DEV_AUTH=true', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        ENABLE_DEV_AUTH: 'true',
        SESSION_SECRET: 'a'.repeat(40),
        LEDGER_MODE: 'local-git',
      }),
    ).toThrow(/ENABLE_DEV_AUTH/i)
  })

  it('validates WEIGHT_POLICY env var (defaults to v2-reputation, accepts v1-uniform, rejects unknown)', () => {
    expect(loadConfig({ LEDGER_MODE: 'local-git' }).weightPolicy).toBe('v2-reputation')
    expect(loadConfig({ LEDGER_MODE: 'local-git', WEIGHT_POLICY: '' }).weightPolicy).toBe(
      'v2-reputation',
    )
    expect(
      loadConfig({ LEDGER_MODE: 'local-git', WEIGHT_POLICY: 'v2-reputation' }).weightPolicy,
    ).toBe('v2-reputation')
    expect(
      loadConfig({ LEDGER_MODE: 'local-git', WEIGHT_POLICY: 'v1-uniform' }).weightPolicy,
    ).toBe('v1-uniform')
    expect(() =>
      loadConfig({ LEDGER_MODE: 'local-git', WEIGHT_POLICY: 'unknown-policy' }),
    ).toThrow(/CONFIGURATION ERROR.*WEIGHT_POLICY/i)
  })

  it('rejects GitHub OAuth callback with missing or mismatched CSRF state cookie', async () => {
    const { app } = await buildTestApp()
    const res1 = await app.request('/api/auth/callback?code=abc&state=xyz')
    expect(res1.status).toBe(400)

    const res2 = await app.request('/api/auth/callback?code=abc&state=wrong', {
      headers: { Cookie: 'ireport_oauth_state=expected' },
    })
    expect(res2.status).toBe(400)
  })

  it('sets strict CSP header protecting reader IP from third-party images', async () => {
    const { app } = await buildTestApp()
    const res = await app.request('/api/health')
    expect(res.status).toBe(200)
    const csp = res.headers.get('content-security-policy') ?? ''
    expect(csp).toContain("img-src 'self' https://avatars.githubusercontent.com data:")
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
  })
})

describe('iReport API end-to-end ledger & governance flow', () => {
  it('rejects unauthenticated report creation with 401', async () => {
    const { app } = await buildTestApp()
    const res = await app.request('/api/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject: 'Anon',
        category: 'other',
        title: 'Unauthenticated attempt',
        summary: 'Should be rejected immediately.',
        body_md: 'Body must be at least twenty characters long.',
        evidence: [],
      }),
    })
    expect(res.status).toBe(401)
  })

  it('executes full report -> vote -> addendum -> reversible dispute -> ledger export verification flow', async () => {
    const { app } = await buildTestApp()
    const aliceCookie = await loginDev(app, 1001, 'alice-dev')

    // 1. Create report
    const createRes = await app.request('/api/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({
        subject: 'ModelRouterX',
        category: 'ai-service',
        title: 'API gateway swaps requested flagship model to cheaper variant',
        summary: 'Response headers and deterministic prompt benchmarks show silent downgrade.',
        body_md: 'Tested across 50 prompts with temperature=0. Log hashes attached below.',
        evidence: [{ label: 'Benchmark CSV', sha256: 'c'.repeat(64) }],
      }),
    })
    expect(createRes.status).toBe(201)
    const created = (await createRes.json()) as { report: { report_id: string }; seq: number }
    const reportId = created.report.report_id
    expect(reportId).toBe('rpt_1')

    // 2. Vote credible & post community addendum
    const bobCookie = await loginDev(app, 1002, 'bob-dev')
    const voteRes = await app.request(`/api/reports/${reportId}/votes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bobCookie },
      body: JSON.stringify({ stance: 'credible', reason: 'Reproduced exact same behavior today.' }),
    })
    expect(voteRes.status).toBe(201)

    const addRes = await app.request(`/api/reports/${reportId}/addenda`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bobCookie },
      body: JSON.stringify({
        kind: 'community_evidence',
        body_md: 'Attached my own curl timing trace matching the exact cutoff window.',
        evidence: [{ label: 'Trace log', sha256: 'd'.repeat(64) }],
      }),
    })
    expect(addRes.status).toBe(201)

    // 3. Open dispute & push to collapsed (5 sustain votes)
    const dispRes = await app.request(`/api/reports/${reportId}/disputes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bobCookie },
      body: JSON.stringify({
        reason_code: 'fabricated_evidence',
        detail: 'Testing community dispute voting and reversibility workflow.',
      }),
    })
    expect(dispRes.status).toBe(201)
    const { dispute } = (await dispRes.json()) as { dispute: { dispute_id: string } }

    for (let i = 1; i <= 5; i++) {
      const c = await loginDev(app, 2000 + i, `sustainer${i}`)
      const dv = await app.request(`/api/disputes/${dispute.dispute_id}/votes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: c },
        body: JSON.stringify({ decision: 'sustain' }),
      })
      expect(dv.status).toBe(201)
    }

    const collapsedRes = await app.request(`/api/reports/${reportId}`)
    const collapsedBody = (await collapsedRes.json()) as { report: { status: string } }
    expect(collapsedBody.report.status).toBe('collapsed')

    // 4. Two community members vote reject => 5/7 = 71.4% < 75% => automatically un-collapses!
    for (let i = 1; i <= 2; i++) {
      const c = await loginDev(app, 3000 + i, `defender${i}`)
      const dv = await app.request(`/api/disputes/${dispute.dispute_id}/votes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: c },
        body: JSON.stringify({ decision: 'reject', reason: 'Evidence checks out!' }),
      })
      expect(dv.status).toBe(201)
    }

    const restoredRes = await app.request(`/api/reports/${reportId}`)
    const restoredBody = (await restoredRes.json()) as { report: { status: string } }
    expect(restoredBody.report.status).not.toBe('collapsed')

    // 5. Export ledger and verify entire chain cryptographically
    const exportRes = await app.request('/api/ledger/export')
    expect(exportRes.status).toBe(200)
    const exported = (await exportRes.json()) as {
      genesis: GenesisBlock
      head: HeadPointer
      entries: LedgerEntry[]
    }
    const verified = await verifyLedgerChain(exported.genesis, exported.entries, exported.head)
    expect(verified.status).toBe('VERIFIED')
    expect(verified.verifiedCount).toBe(11)
  })

  it('enforces per-user rate limiting on report creation (returns 429 on 4th report within hour)', async () => {
    const { app } = await buildTestApp()
    const spammerCookie = await loginDev(app, 9999, 'rate-tester')

    const makeBody = (idx: number) =>
      JSON.stringify({
        subject: `Target-${idx}`,
        category: 'other',
        title: `Rate limit test report number ${idx}`,
        summary: 'Summary text long enough to pass validation.',
        body_md: 'Report body text that easily clears the twenty character minimum.',
        evidence: [],
      })

    for (let i = 1; i <= 3; i++) {
      const r = await app.request('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: spammerCookie },
        body: makeBody(i),
      })
      expect(r.status).toBe(201)
    }

    const blocked = await app.request('/api/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: spammerCookie },
      body: makeBody(4),
    })
    expect(blocked.status).toBe(429)
  })

  it('does not burn rate limit quota on invalid 400 payload and rejects unauthenticated POST /api/chain/sync', async () => {
    const { app } = await buildTestApp()

    // Unauthenticated sync MUST be rejected with 401 (anti-DoS)
    const unauthSync = await app.request('/api/chain/sync', { method: 'POST' })
    expect(unauthSync.status).toBe(401)

    // Invalid payloads should return 400 without consuming report quota
    const userCookie = await loginDev(app, 8888, 'validation-first-tester')
    for (let i = 0; i < 4; i++) {
      const bad = await app.request('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: userCookie },
        body: JSON.stringify({ subject: 'x', category: 'other', title: 'no', summary: 'no', body_md: 'no', evidence: [] }),
      })
      expect(bad.status).toBe(400)
    }

    const good = await app.request('/api/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: userCookie },
      body: JSON.stringify({
        subject: 'ValidTarget',
        category: 'other',
        title: 'Valid report after four bad drafts',
        summary: 'Summary long enough to pass validation cleanly.',
        body_md: 'Body content long enough to pass twenty-character validation.',
        evidence: [],
      }),
    })
    expect(good.status).toBe(201)

    // Invalid PORT / LEDGER_SYNC_INTERVAL_MS MUST throw in loadConfig
    expect(() =>
      loadConfig({ PORT: 'not-a-number', LEDGER_MODE: 'local-git' }),
    ).toThrow(/PORT/i)
    expect(() =>
      loadConfig({ LEDGER_SYNC_INTERVAL_MS: 'abc', LEDGER_MODE: 'local-git' }),
    ).toThrow(/LEDGER_SYNC_INTERVAL_MS/i)
  })

  it('allows configured ALLOWED_ORIGINS alongside PUBLIC_ORIGIN while still rejecting foreign origins', async () => {
    const cfg = loadConfig({
      LEDGER_MODE: 'local-git',
      PUBLIC_ORIGIN: 'https://sudo-forum.cloud.run/',
      ALLOWED_ORIGINS: 'https://sudo-abc.run.app/ , https://sudo-forum.cloud.run',
    })
    expect(cfg.publicOrigin).toBe('https://sudo-forum.cloud.run')
    expect(cfg.allowedOrigins).toEqual([
      'https://sudo-forum.cloud.run',
      'https://sudo-abc.run.app',
    ])

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ireport-origin-test-'))
    tempDirs.push(dir)
    const store = new LocalGitLedgerStore(dir)
    const ledger = new LedgerService(store, { syncIntervalMs: 0 })
    await ledger.init()
    const app = createApp({
      config: {
        ...cfg,
        localLedgerDir: dir,
        enableDevAuth: true,
      },
      ledger,
    })

    const allowedRes = await app.request('/api/auth/logout', {
      method: 'POST',
      headers: { Origin: 'https://sudo-abc.run.app' },
    })
    expect(allowedRes.status).toBe(200)

    const primaryRes = await app.request('/api/auth/logout', {
      method: 'POST',
      headers: { Origin: 'https://sudo-forum.cloud.run' },
    })
    expect(primaryRes.status).toBe(200)

    const blockedRes = await app.request('/api/auth/logout', {
      method: 'POST',
      headers: { Origin: 'https://evil.example.com' },
    })
    expect(blockedRes.status).toBe(403)
  })
})

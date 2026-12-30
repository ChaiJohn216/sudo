import { Hono } from 'hono'
import { PLANNED_AI_PROVIDERS } from '@ireport/core'
import { SESSION_COOKIE_NAME, parseCookieHeader, verifySessionToken } from '../auth/session.js'
import type { ServerConfig } from '../config.js'
import type { LedgerService } from '../ledger/store.js'
import type { MemoryRateLimiter } from '../middleware/rate-limit.js'

export function createChainRoutes(
  config: ServerConfig,
  ledger: LedgerService,
  rateLimiter: MemoryRateLimiter,
) {
  const router = new Hono()

  router.get('/health', (c) => {
    const head = ledger.getHead()
    const verification = ledger.getVerification()
    return c.json({
      ok: true,
      service: 'ireport-gateway',
      latestSeq: head.latest_seq,
      commitSha: ledger.getCommitSha(),
      verificationStatus: verification.status,
      mode: ledger.getRepoInfo().mode,
    })
  })

  // Serves cached ChainVerificationResult updated on init/sync/append (zero per-request full-chain CPU work)
  router.get('/chain/status', (c) => {
    const exported = ledger.exportLedger()
    const state = ledger.getState()
    const verification = ledger.getVerification()
    return c.json({
      verification,
      genesis: exported.genesis,
      head: exported.head,
      commitSha: exported.commitSha,
      repo: exported.repo,
      stats: {
        totalEvents: exported.entries.length,
        totalArticles: state.articleOrder.length,
        totalAnnotations: Object.keys(state.annotationsById).length,
        totalIssues: Object.keys(state.issuesById).length,
        totalMergeRequests: Object.keys(state.mergeRequestsById).length,
        totalReports: state.reportOrder.length,
        totalDisputes: Object.keys(state.disputesById).length,
      },
      weightPolicy: {
        id: state.weightPolicyId,
        label: state.weightPolicyLabel,
      },
      plannedAiProviders: PLANNED_AI_PROVIDERS,
    })
  })

  router.get('/ledger/export', (c) => {
    const exported = ledger.exportLedger()
    return c.json(exported)
  })

  // Protected manual sync: requires logged-in session + global 15s cooldown to prevent GitHub quota DoS
  router.post('/chain/sync', async (c) => {
    const cookies = parseCookieHeader(c.req.header('cookie'))
    const user = verifySessionToken(cookies[SESSION_COOKIE_NAME], config.sessionSecret)
    if (!user) {
      return c.json({ error: '请先登录 GitHub 账号后再触发同步' }, 401)
    }
    const check = rateLimiter.consume('chain.sync', 'global')
    if (!check.allowed) {
      c.header('Retry-After', String(check.retryAfterSec ?? 15))
      return c.json(
        { error: `账本刚刚已完成同步，请在 ${check.retryAfterSec ?? 15} 秒后再试` },
        429,
      )
    }
    try {
      await ledger.syncFromStore()
      return c.json({
        ok: true,
        latestSeq: ledger.getHead().latest_seq,
        commitSha: ledger.getCommitSha(),
        verificationStatus: ledger.getVerification().status,
      })
    } catch (err) {
      console.error('[iReport] manual sync error:', err)
      return c.json({ error: '同步账本失败，请稍后重试' }, 502)
    }
  })

  return router
}

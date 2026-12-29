import { Hono, type Context } from 'hono'
import {
  addendumSchema,
  canOpenDispute,
  createReportSchema,
  disputeVoteSchema,
  openDisputeSchema,
  voteSchema,
  type ActorSnapshot,
} from '@ireport/core'
import { SESSION_COOKIE_NAME, parseCookieHeader, verifySessionToken } from '../auth/session.js'
import type { ServerConfig } from '../config.js'
import { LedgerRuleError, type LedgerService } from '../ledger/store.js'
import { MemoryRateLimiter, type RateLimitBucket } from '../middleware/rate-limit.js'

function getClientIp(c: Context): string {
  const xff = c.req.header('x-forwarded-for')
  if (xff) {
    const first = xff.split(',')[0]?.trim()
    if (first) return first
  }
  return c.req.header('x-real-ip') ?? 'unknown'
}

export function createReportRoutes(
  config: ServerConfig,
  ledger: LedgerService,
  rateLimiter: MemoryRateLimiter,
) {
  const router = new Hono()

  const requireAuth = (c: Context): ActorSnapshot | null => {
    const cookies = parseCookieHeader(c.req.header('cookie'))
    return verifySessionToken(cookies[SESSION_COOKIE_NAME], config.sessionSecret)
  }

  const checkLimit = (
    c: Context,
    bucket: Exclude<RateLimitBucket, `${string}.ip` | 'chain.sync'>,
    actor: ActorSnapshot,
  ): Response | null => {
    const userCheck = rateLimiter.consume(bucket, String(actor.github_id))
    if (!userCheck.allowed) {
      c.header('Retry-After', String(userCheck.retryAfterSec ?? 60))
      return c.json(
        { error: `操作过于频繁，请在 ${userCheck.retryAfterSec ?? 60} 秒后重试` },
        429,
      )
    }
    const ipBucket = `${bucket}.ip` as RateLimitBucket
    const ipCheck = rateLimiter.consume(ipBucket, getClientIp(c))
    if (!ipCheck.allowed) {
      c.header('Retry-After', String(ipCheck.retryAfterSec ?? 60))
      return c.json(
        { error: `当前网络请求过于频繁，请在 ${ipCheck.retryAfterSec ?? 60} 秒后重试` },
        429,
      )
    }
    return null
  }

  const handleWriteError = (c: Context, err: unknown, fallbackMessage: string) => {
    if (err instanceof LedgerRuleError) {
      return c.json({ error: err.message }, 400)
    }
    console.error('[iReport] ledger write error:', err)
    return c.json({ error: fallbackMessage }, 500)
  }

  // List reports with filter, search, sort & pagination
  router.get('/reports', (c) => {
    const state = ledger.getState()
    const tab = c.req.query('tab') ?? 'all'
    const category = c.req.query('category') ?? 'all'
    const q = (c.req.query('q') ?? '').trim().toLowerCase()
    const page = Math.max(1, Number(c.req.query('page') ?? 1) || 1)
    const limit = Math.min(50, Math.max(1, Number(c.req.query('limit') ?? 15) || 15))

    let list = state.reportOrder.map((id) => state.reportsById[id]).filter(Boolean)

    if (category && category !== 'all') {
      list = list.filter((r) => r.category === category)
    }

    if (q) {
      list = list.filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          r.subject.toLowerCase().includes(q) ||
          r.summary.toLowerCase().includes(q) ||
          r.event_hash.toLowerCase().includes(q) ||
          r.report_id.toLowerCase().includes(q),
      )
    }

    if (tab === 'high_confidence') {
      list = list
        .filter((r) => r.status === 'high_confidence')
        .sort(
          (a, b) =>
            b.confidence.score - a.confidence.score ||
            b.confidence.totalWeight - a.confidence.totalWeight,
        )
    } else if (tab === 'contested') {
      list = list
        .filter(
          (r) =>
            r.status === 'contested' ||
            r.status === 'collapsed' ||
            r.activeDisputeCount > 0,
        )
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    } else if (tab === 'latest') {
      list = [...list].sort((a, b) => b.seq - a.seq)
    } else {
      list = [...list].sort((a, b) => {
        const rankA = a.status === 'redacted' ? 2 : a.status === 'collapsed' ? 1 : 0
        const rankB = b.status === 'redacted' ? 2 : b.status === 'collapsed' ? 1 : 0
        if (rankA !== rankB) return rankA - rankB
        return b.seq - a.seq
      })
    }

    const total = list.length
    const start = (page - 1) * limit
    const items = list.slice(start, start + limit).map((r) => ({
      ...r,
      disputes: r.disputeIds.map((dId) => state.disputesById[dId]).filter(Boolean),
    }))

    return c.json({
      items,
      total,
      page,
      limit,
      hasMore: start + limit < total,
      weightPolicy: {
        id: state.weightPolicyId,
        label: state.weightPolicyLabel,
      },
      latestSeq: state.latestSeq,
    })
  })

  // Single report detail
  router.get('/reports/:id', (c) => {
    const id = c.req.param('id')
    const state = ledger.getState()
    const report = state.reportsById[id]
    if (!report) {
      return c.json({ error: '报告不存在' }, 404)
    }
    const disputes = report.disputeIds
      .map((dId) => state.disputesById[dId])
      .filter(Boolean)
    return c.json({
      report,
      disputes,
      repo: ledger.getRepoInfo(),
      weightPolicy: {
        id: state.weightPolicyId,
        label: state.weightPolicyLabel,
      },
    })
  })

  // Create new immutable report (validate BEFORE consuming rate-limit quota!)
  router.post('/reports', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const body = await c.req.json().catch(() => null)
    const parsed = createReportSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '参数校验失败', issues: parsed.error.issues },
        400,
      )
    }

    const limited = checkLimit(c, 'report.create', actor)
    if (limited) return limited

    try {
      const committed = await ledger.append(actor, 'report.created', (seq) => ({
        report_id: `rpt_${seq}`,
        ...parsed.data,
      }))
      const reportId = (committed.event.payload as { report_id: string }).report_id
      const report = ledger.getState().reportsById[reportId]
      return c.json(
        {
          report,
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, '写入账本失败，请稍后重试')
    }
  })

  // Cast or update community confidence vote
  router.post('/reports/:id/votes', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const reportId = c.req.param('id')
    const body = await c.req.json().catch(() => null)
    const parsed = voteSchema.safeParse(body)
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? '投票参数无效' }, 400)
    }

    const limited = checkLimit(c, 'vote.cast', actor)
    if (limited) return limited

    try {
      const committed = await ledger.append(
        actor,
        'vote.cast',
        () => ({
          report_id: reportId,
          stance: parsed.data.stance,
          reason: parsed.data.reason || undefined,
          attestation_refs: [],
        }),
        (state) => {
          const rpt = state.reportsById[reportId]
          if (!rpt) return { ok: false, error: '目标报告不存在' }
          if (rpt.status === 'redacted') {
            return { ok: false, error: '该报告已完成合规脱敏并锁定投票' }
          }
          return { ok: true }
        },
      )
      return c.json(
        {
          report: ledger.getState().reportsById[reportId],
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, '投票写入账本失败，请稍后重试')
    }
  })

  // Append evidence addendum / counter-evidence
  router.post('/reports/:id/addenda', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const reportId = c.req.param('id')
    const body = await c.req.json().catch(() => null)
    const parsed = addendumSchema.safeParse(body)
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? '补充内容参数无效' }, 400)
    }

    const limited = checkLimit(c, 'addendum.create', actor)
    if (limited) return limited

    try {
      const committed = await ledger.append(
        actor,
        'report.addendum',
        () => ({
          report_id: reportId,
          ...parsed.data,
        }),
        (state) => {
          const rpt = state.reportsById[reportId]
          if (!rpt) return { ok: false, error: '目标报告不存在' }
          if (rpt.status === 'redacted') {
            return { ok: false, error: '该报告已完成合规脱敏并锁定追加内容' }
          }
          if (
            parsed.data.kind === 'author_update' &&
            rpt.author.github_id !== actor.github_id
          ) {
            return { ok: false, error: '只有原报告发布者可以提交“原作者补充”类型' }
          }
          return { ok: true }
        },
      )
      return c.json(
        {
          report: ledger.getState().reportsById[reportId],
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, '补充证据写入账本失败，请稍后重试')
    }
  })

  // Open public community dispute
  router.post('/reports/:id/disputes', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const reportId = c.req.param('id')
    const body = await c.req.json().catch(() => null)
    const parsed = openDisputeSchema.safeParse(body)
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? '合议参数无效' }, 400)
    }

    const limited = checkLimit(c, 'dispute.open', actor)
    if (limited) return limited

    try {
      const committed = await ledger.append(
        actor,
        'dispute.opened',
        (seq) => ({
          dispute_id: `dsp_${seq}`,
          report_id: reportId,
          reason_code: parsed.data.reason_code,
          detail: parsed.data.detail,
        }),
        (state, nowIso) => {
          const check = canOpenDispute(state, reportId, parsed.data.reason_code, nowIso)
          return { ok: check.allowed, error: check.reason }
        },
      )
      const disputeId = (committed.event.payload as { dispute_id: string }).dispute_id
      const state = ledger.getState()
      return c.json(
        {
          dispute: state.disputesById[disputeId],
          report: state.reportsById[reportId],
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, '合议发起失败，请稍后重试')
    }
  })

  // Vote on an open/sustained/rejected community dispute (dynamic & reversible!)
  router.post('/disputes/:id/votes', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const disputeId = c.req.param('id')
    const body = await c.req.json().catch(() => null)
    const parsed = disputeVoteSchema.safeParse(body)
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? '合议表决参数无效' }, 400)
    }

    const limited = checkLimit(c, 'dispute.vote', actor)
    if (limited) return limited

    try {
      const committed = await ledger.append(
        actor,
        'dispute.voted',
        () => ({
          dispute_id: disputeId,
          decision: parsed.data.decision,
          reason: parsed.data.reason || undefined,
        }),
        (state) => {
          const dispute = state.disputesById[disputeId]
          if (!dispute) return { ok: false, error: '目标社区合议不存在' }
          const rpt = state.reportsById[dispute.report_id]
          if (rpt?.status === 'redacted') {
            return { ok: false, error: '目标报告已完成合规脱敏并锁定表决' }
          }
          return { ok: true }
        },
      )
      const state = ledger.getState()
      const dispute = state.disputesById[disputeId]
      return c.json(
        {
          dispute,
          report: state.reportsById[dispute.report_id],
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, '合议表决写入失败，请稍后重试')
    }
  })

  return router
}

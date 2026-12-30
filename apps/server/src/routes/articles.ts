import { Hono, type Context } from 'hono'
import { z } from 'zod'
import {
  ARTICLE_BODY_MAX_LENGTH,
  ARTICLE_BODY_MIN_LENGTH,
  ARTICLE_SUMMARY_MAX_LENGTH,
  ARTICLE_TITLE_MAX_LENGTH,
  ARTICLE_TITLE_MIN_LENGTH,
  annotateSentenceSchema,
  articleCoverSchema,
  createArticleSchema,
  extractSentences,
  getSentence,
  issueCommentSchema,
  issueStateChangeSchema,
  mergeMergeRequestSchema,
  mergeRequestCommentSchema,
  mergeRequestStateChangeSchema,
  openIssueSchema,
  openMergeRequestSchema,
  replyCommentSchema,
  reviseArticleSchema,
  starArticleSchema,
  toggleReactionSchema,
  voteArticleSchema,
  type ActorSnapshot,
  type ArticleCardDto,
  type ArticleState,
  type LedgerState,
  type ReactionSummary,
  type ReactionTargetType,
  type RevisionRecord,
  type SentenceCarryover,
} from '@ireport/core'
import { SESSION_COOKIE_NAME, parseCookieHeader, verifySessionToken } from '../auth/session.js'
import type { ServerConfig } from '../config.js'
import { LedgerRuleError, type LedgerService } from '../ledger/store.js'
import { MemoryRateLimiter, type RateLimitBucket } from '../middleware/rate-limit.js'

const forkRequestSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(ARTICLE_TITLE_MIN_LENGTH, `标题至少 ${ARTICLE_TITLE_MIN_LENGTH} 个字符`)
      .max(ARTICLE_TITLE_MAX_LENGTH, `标题最多 ${ARTICLE_TITLE_MAX_LENGTH} 个字符`)
      .optional(),
    summary: z
      .string()
      .trim()
      .max(ARTICLE_SUMMARY_MAX_LENGTH, `摘要最多 ${ARTICLE_SUMMARY_MAX_LENGTH} 个字符`)
      .optional(),
    body_md: z
      .string()
      .trim()
      .min(ARTICLE_BODY_MIN_LENGTH, '正文不能为空')
      .max(ARTICLE_BODY_MAX_LENGTH, `正文最多 ${ARTICLE_BODY_MAX_LENGTH} 个字符`)
      .optional(),
    tags: z
      .array(z.string().trim().min(1, '标签不能为空').max(20, '单个标签最多 20 个字符'))
      .max(5, '最多添加 5 个标签')
      .optional(),
    cover: articleCoverSchema.optional(),
    revision_seq: z.number().int().positive('revision_seq 必须为正整数').optional(),
  })
  .optional()

function getClientIp(c: Context): string {
  const xff = c.req.header('x-forwarded-for')
  if (xff) {
    const first = xff.split(',')[0]?.trim()
    if (first) return first
  }
  return c.req.header('x-real-ip') ?? 'unknown'
}

export function toArticleCard(
  article: ArticleState,
  state: LedgerState,
  viewerGithubId?: number,
): ArticleCardDto {
  let issueCount = 0
  let discussionCount = 0
  for (const issueId of article.issue_ids) {
    const issue = state.issuesById[issueId]
    if (!issue) continue
    if (issue.kind === 'discussion') {
      discussionCount++
    } else {
      issueCount++
    }
  }
  let mrCount = 0
  let openMrCount = 0
  for (const mrId of article.mr_ids) {
    const mr = state.mergeRequestsById[mrId]
    if (!mr) continue
    mrCount++
    if (mr.status === 'open') openMrCount++
  }
  const viewerVote =
    viewerGithubId !== undefined ? (article.votesByUser[viewerGithubId]?.stance ?? null) : null
  return {
    article_id: article.article_id,
    seq: article.seq,
    event_hash: article.event_hash,
    author: article.author,
    title: article.title,
    summary: article.summary,
    tags: article.tags,
    ...(article.cover ? { cover: article.cover } : {}),
    ...(article.forked_from ? { forked_from: article.forked_from } : {}),
    latest_revision_seq: article.latest_revision_seq,
    revision_count: article.revisions.length,
    star_count: article.star_count,
    starredBy: article.starredBy,
    vote_up_weight: article.vote_up_weight,
    vote_down_weight: article.vote_down_weight,
    vote_up_count: article.vote_up_count,
    vote_down_count: article.vote_down_count,
    vote_score: article.vote_score,
    viewer_vote: viewerVote,
    fork_count: article.fork_ids.length,
    issue_count: issueCount,
    discussion_count: discussionCount,
    mr_count: mrCount,
    open_mr_count: openMrCount,
    annotation_count: article.annotation_count,
    reply_count: article.reply_count,
    created_at: article.created_at,
    updated_at: article.updated_at,
    status: article.status,
    ...(article.tombstone ? { tombstone: article.tombstone } : {}),
  }
}

function hotScore(article: ArticleState): number {
  return article.annotation_count + article.reply_count + article.star_count
}

function recommendScore(article: ArticleState, nowMs: number): number {
  const base = article.star_count * 2 + article.annotation_count + article.vote_score * 2
  const ts = Date.parse(article.updated_at || article.created_at)
  const ageHours = Number.isFinite(ts) ? Math.max(0, (nowMs - ts) / 3_600_000) : 0
  // Exponential freshness decay with 72h half-life; incorporates weighted vote_score (2 * vote_score)
  return (base + 1) * Math.pow(0.5, ageHours / 72)
}

function resolveRevision(
  article: ArticleState,
  revisionQuery: string | undefined,
): { revision?: RevisionRecord; error?: string; status?: 400 | 404 } {
  if (revisionQuery !== undefined && revisionQuery.trim() !== '') {
    const revSeq = Number(revisionQuery)
    if (!Number.isInteger(revSeq) || revSeq <= 0) {
      return { error: '无效的修订版本号', status: 400 }
    }
    const found = article.revisions.find((r) => r.seq === revSeq)
    if (!found) {
      return { error: '指定的修订版本不存在', status: 404 }
    }
    return { revision: found }
  }
  const latest =
    article.revisions.find((r) => r.seq === article.latest_revision_seq) ??
    article.revisions[article.revisions.length - 1]
  if (!latest) {
    return { error: '文章修订记录缺失', status: 404 }
  }
  return { revision: latest }
}

function buildAsciiSlug(title: string, fallbackId: string): string {
  const ascii = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return ascii.length >= 3 ? ascii : fallbackId
}

function buildUtf8Filename(title: string, fallbackId: string): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 80)
  return cleaned || fallbackId
}

function validateAndNormalizeCarryovers(
  prevBodyMd: string,
  nextBodyMd: string,
  rawCarryovers:
    | ReadonlyArray<{
        from_sentence_hash: string
        to_sentence_hash: string
      }>
    | undefined,
): { ok: true; carryovers: SentenceCarryover[] } | { ok: false; error: string } {
  if (!rawCarryovers || rawCarryovers.length === 0) {
    return { ok: true, carryovers: [] }
  }
  const prevByHash = new Map(extractSentences(prevBodyMd).map((s) => [s.hash, s]))
  const nextByHash = new Map(extractSentences(nextBodyMd).map((s) => [s.hash, s]))
  const seen = new Set<string>()
  const normalized: SentenceCarryover[] = []

  for (const item of rawCarryovers) {
    if (item.from_sentence_hash === item.to_sentence_hash) continue
    const prevS = prevByHash.get(item.from_sentence_hash)
    if (!prevS) {
      return { ok: false, error: `评论保留映射中的原句哈希 ${item.from_sentence_hash} 不存在于上一修订版本中` }
    }
    const nextS = nextByHash.get(item.to_sentence_hash)
    if (!nextS) {
      return { ok: false, error: `评论保留映射中的新句哈希 ${item.to_sentence_hash} 不存在于更新后的正文中` }
    }
    const key = `${prevS.hash}->${nextS.hash}`
    if (seen.has(key)) continue
    seen.add(key)
    normalized.push({
      from_sentence_hash: prevS.hash,
      to_sentence_hash: nextS.hash,
      from_sentence_text: prevS.text.slice(0, 500),
      to_sentence_text: nextS.text.slice(0, 500),
    })
  }
  return { ok: true, carryovers: normalized }
}

function getReactionsForTarget(
  state: LedgerState,
  targetType: ReactionTargetType,
  targetId: string,
): ReactionSummary {
  switch (targetType) {
    case 'annotation':
      return state.annotationsById[targetId]?.reactions ?? {}
    case 'reply':
      return state.repliesById[targetId]?.reactions ?? {}
    case 'issue':
      return state.issuesById[targetId]?.reactions ?? {}
    case 'issue_comment':
      return state.issueCommentsById[targetId]?.reactions ?? {}
    case 'mr':
      return state.mergeRequestsById[targetId]?.reactions ?? {}
    case 'mr_comment':
      return state.mrCommentsById[targetId]?.reactions ?? {}
  }
}

export function createArticleRoutes(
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
      return c.json(
        err.code ? { error: err.message, code: err.code } : { error: err.message },
        err.status,
      )
    }
    console.error('[#Sudo] ledger write error:', err)
    return c.json({ error: fallbackMessage }, 500)
  }

  // List articles (ArticleCardDto without body_md)
  router.get('/articles', (c) => {
    const state = ledger.getState()
    const tab = (c.req.query('tab') ?? 'recommend').trim().toLowerCase()
    const q = (c.req.query('q') ?? '').trim().toLowerCase()
    const tag = (c.req.query('tag') ?? '').trim().toLowerCase()
    const page = Math.max(1, Number(c.req.query('page') ?? 1) || 1)
    const limit = Math.min(50, Math.max(1, Number(c.req.query('limit') ?? 20) || 20))

    const allArticles = state.articleOrder.map((id) => state.articlesById[id]).filter(Boolean)

    // Aggregate popular tags across all active articles for filter pills
    const tagCounts = new Map<string, number>()
    for (const a of allArticles) {
      if (a.status === 'redacted') continue
      for (const t of a.tags) {
        tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1)
      }
    }
    const availableTags = [...tagCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([t]) => t)

    let list = allArticles

    if (tag) {
      list = list.filter((a) => a.tags.some((t) => t.toLowerCase() === tag))
    }

    if (q) {
      list = list.filter(
        (a) =>
          a.title.toLowerCase().includes(q) ||
          a.summary.toLowerCase().includes(q) ||
          a.author.github_login.toLowerCase().includes(q) ||
          a.article_id.toLowerCase().includes(q) ||
          a.event_hash.toLowerCase().includes(q) ||
          a.tags.some((t) => t.toLowerCase().includes(q)),
      )
    }

    if (tab === 'latest') {
      list = [...list].sort(
        (a, b) => b.created_at.localeCompare(a.created_at) || b.seq - a.seq,
      )
    } else if (tab === 'hot') {
      list = [...list].sort((a, b) => {
        const rankA = a.status === 'redacted' ? 1 : 0
        const rankB = b.status === 'redacted' ? 1 : 0
        if (rankA !== rankB) return rankA - rankB
        return (
          hotScore(b) - hotScore(a) ||
          b.updated_at.localeCompare(a.updated_at) ||
          b.seq - a.seq
        )
      })
    } else {
      const nowMs = Date.now()
      list = [...list].sort((a, b) => {
        const rankA = a.status === 'redacted' ? 1 : 0
        const rankB = b.status === 'redacted' ? 1 : 0
        if (rankA !== rankB) return rankA - rankB
        return (
          recommendScore(b, nowMs) - recommendScore(a, nowMs) ||
          b.updated_at.localeCompare(a.updated_at) ||
          b.seq - a.seq
        )
      })
    }

    const viewer = requireAuth(c)
    const total = list.length
    const start = (page - 1) * limit
    const items = list
      .slice(start, start + limit)
      .map((a) => toArticleCard(a, state, viewer?.github_id))

    return c.json({
      items,
      total,
      page,
      limit,
      hasMore: start + limit < total,
      availableTags,
      latestSeq: state.latestSeq,
    })
  })

  // Article detail (with optional ?revision=<seq>)
  router.get('/articles/:id', (c) => {
    const id = c.req.param('id')
    const state = ledger.getState()
    const article = state.articlesById[id]
    if (!article) {
      return c.json({ error: '文章不存在' }, 404)
    }

    const resolved = resolveRevision(article, c.req.query('revision'))
    if (!resolved.revision) {
      return c.json({ error: resolved.error ?? '修订版本不存在' }, resolved.status ?? 404)
    }

    const viewer = requireAuth(c)
    const viewerVote = viewer ? (article.votesByUser[viewer.github_id]?.stance ?? null) : null
    const sentenceAggregates = Object.values(state.sentenceAggregates[id] ?? {})
    const annotations = article.annotation_ids
      .map((aid) => state.annotationsById[aid])
      .filter(Boolean)
    const replies = annotations.flatMap((ann) =>
      ann.reply_ids.map((rid) => state.repliesById[rid]).filter(Boolean),
    )
    const forks = article.fork_ids
      .map((fid) => state.articlesById[fid])
      .filter(Boolean)
      .map((a) => toArticleCard(a, state, viewer?.github_id))
    const sourceArticle = article.forked_from
      ? state.articlesById[article.forked_from.article_id]
      : undefined
    const source = sourceArticle
      ? toArticleCard(sourceArticle, state, viewer?.github_id)
      : undefined

    const card = toArticleCard(article, state, viewer?.github_id)

    return c.json({
      article: {
        ...article,
        viewer_vote: viewerVote,
      },
      viewer_vote: viewerVote,
      revision: resolved.revision,
      sentenceAggregates,
      annotations,
      replies,
      forks,
      ...(source ? { source } : {}),
      issue_count: card.issue_count,
      discussion_count: card.discussion_count,
      mr_count: card.mr_count,
      open_mr_count: card.open_mr_count,
      repo: ledger.getRepoInfo(),
    })
  })

  // Raw Markdown download with YAML front matter
  router.get('/articles/:id/raw', (c) => {
    const id = c.req.param('id')
    const state = ledger.getState()
    const article = state.articlesById[id]
    if (!article) {
      return c.json({ error: '文章不存在' }, 404)
    }

    const resolved = resolveRevision(article, c.req.query('revision'))
    if (!resolved.revision) {
      return c.json({ error: resolved.error ?? '修订版本不存在' }, resolved.status ?? 404)
    }

    const revision = resolved.revision
    const asciiSlug = buildAsciiSlug(revision.title, article.article_id)
    const utf8Name = buildUtf8Filename(revision.title, article.article_id)
    const sourceUrl =
      revision.seq === article.latest_revision_seq
        ? `${config.publicOrigin}/#/a/${article.article_id}`
        : `${config.publicOrigin}/#/a/${article.article_id}?revision=${revision.seq}`

    const markdown = [
      '---',
      `title: ${JSON.stringify(revision.title)}`,
      `author: ${JSON.stringify(article.author.github_login)}`,
      `article_id: ${JSON.stringify(article.article_id)}`,
      `revision_seq: ${revision.seq}`,
      `event_hash: ${JSON.stringify(revision.event_hash)}`,
      `source_url: ${JSON.stringify(sourceUrl)}`,
      '---',
      '',
      revision.body_md,
      '',
    ].join('\n')

    return c.body(markdown, 200, {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Disposition': `attachment; filename="${asciiSlug}.md"; filename*=UTF-8''${encodeURIComponent(`${utf8Name}.md`)}`,
    })
  })

  // Create new article (validate BEFORE rate limit)
  router.post('/articles', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const body = await c.req.json().catch(() => null)
    const parsed = createArticleSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '文章参数校验失败', issues: parsed.error.issues },
        400,
      )
    }

    const limited = checkLimit(c, 'article.create', actor)
    if (limited) return limited

    try {
      const committed = await ledger.append(actor, 'article.created', (seq) => ({
        article_id: `art_${seq}`,
        title: parsed.data.title,
        summary: parsed.data.summary,
        body_md: parsed.data.body_md,
        tags: parsed.data.tags,
        ...(parsed.data.cover ? { cover: parsed.data.cover } : {}),
      }))
      const articleId = (committed.event.payload as { article_id: string }).article_id
      const state = ledger.getState()
      const article = state.articlesById[articleId]
      return c.json(
        {
          article,
          card: toArticleCard(article, state, actor.github_id),
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, '发布文章写入账本失败，请稍后重试')
    }
  })

  // Revise article (author only)
  router.post('/articles/:id/revisions', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const articleId = c.req.param('id')
    const body = await c.req.json().catch(() => null)
    const parsed = reviseArticleSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '修订参数无效', issues: parsed.error.issues },
        400,
      )
    }

    const limited = checkLimit(c, 'article.revise', actor)
    if (limited) return limited

    try {
      let validatedCarryovers: SentenceCarryover[] = []
      const committed = await ledger.append(
        actor,
        'article.revised',
        () => ({
          article_id: articleId,
          ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
          ...(parsed.data.summary !== undefined ? { summary: parsed.data.summary } : {}),
          body_md: parsed.data.body_md,
          message: parsed.data.message,
          ...(validatedCarryovers.length > 0 ? { sentence_carryovers: validatedCarryovers } : {}),
        }),
        (state) => {
          const article = state.articlesById[articleId]
          if (!article) return { ok: false, status: 404, error: '目标文章不存在' }
          if (article.status === 'redacted') {
            return { ok: false, status: 400, error: '该文章已完成合规脱敏，禁止修订' }
          }
          if (article.author.github_id !== actor.github_id) {
            return { ok: false, status: 403, error: '只有文章原作者可以提交修订' }
          }
          const latestRev =
            article.revisions.find((r) => r.seq === article.latest_revision_seq) ??
            article.revisions[article.revisions.length - 1]
          const check = validateAndNormalizeCarryovers(
            latestRev?.body_md ?? '',
            parsed.data.body_md,
            parsed.data.sentence_carryovers,
          )
          if (!check.ok) {
            return { ok: false, status: 400, error: check.error }
          }
          validatedCarryovers = check.carryovers
          return { ok: true }
        },
      )
      const state = ledger.getState()
      const article = state.articlesById[articleId]
      const revision =
        article.revisions.find((r) => r.seq === committed.event.seq) ??
        article.revisions[article.revisions.length - 1]
      return c.json(
        {
          article,
          revision,
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, '文章修订写入账本失败，请稍后重试')
    }
  })

  // Fork an article (accepts empty body or optional overrides)
  router.post('/articles/:id/fork', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const sourceId = c.req.param('id')
    const queryRevRaw = c.req.query('revision')
    let queryRevSeq: number | undefined
    if (queryRevRaw !== undefined && queryRevRaw.trim() !== '') {
      const n = Number(queryRevRaw)
      if (!Number.isInteger(n) || n <= 0) {
        return c.json({ error: '无效的修订版本号' }, 400)
      }
      queryRevSeq = n
    }

    const rawText = await c.req.text().catch(() => '')
    let body: unknown = undefined
    if (rawText.trim() !== '') {
      try {
        body = JSON.parse(rawText)
      } catch {
        return c.json({ error: '请求体必须为合法 JSON' }, 400)
      }
    }

    const parsed = forkRequestSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'Fork 参数无效', issues: parsed.error.issues },
        400,
      )
    }

    const limited = checkLimit(c, 'article.create', actor)
    if (limited) return limited

    const overrides = parsed.data
    const requestedRevSeq = overrides?.revision_seq ?? queryRevSeq

    try {
      const committed = await ledger.append(
        actor,
        'article.created',
        (seq, state) => {
          const source = state.articlesById[sourceId]!
          const targetRev =
            (requestedRevSeq
              ? source.revisions.find((r) => r.seq === requestedRevSeq)
              : source.revisions.find((r) => r.seq === source.latest_revision_seq)) ??
            source.revisions[source.revisions.length - 1]!
          const cover = overrides?.cover ?? source.cover
          return {
            article_id: `art_${seq}`,
            title: overrides?.title ?? targetRev.title,
            summary: overrides?.summary ?? targetRev.summary,
            body_md: overrides?.body_md ?? targetRev.body_md,
            tags: overrides?.tags ?? [...source.tags],
            ...(cover ? { cover } : {}),
            forked_from: {
              article_id: source.article_id,
              revision_seq: targetRev.seq,
            },
          }
        },
        (state) => {
          const source = state.articlesById[sourceId]
          if (!source) return { ok: false, status: 404, error: '源文章不存在' }
          if (source.status === 'redacted') {
            return { ok: false, status: 400, error: '该文章已完成合规脱敏，禁止 Fork' }
          }
          if (requestedRevSeq !== undefined) {
            const rev = source.revisions.find((r) => r.seq === requestedRevSeq)
            if (!rev) return { ok: false, status: 404, error: '指定的源修订版本不存在' }
          }
          return { ok: true }
        },
      )

      const articleId = (committed.event.payload as { article_id: string }).article_id
      const state = ledger.getState()
      const article = state.articlesById[articleId]
      const source = state.articlesById[sourceId]
      return c.json(
        {
          article,
          card: toArticleCard(article, state, actor.github_id),
          ...(source ? { source: toArticleCard(source, state, actor.github_id) } : {}),
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, 'Fork 文章写入账本失败，请稍后重试')
    }
  })

  // Toggle star on an article
  router.post('/articles/:id/star', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const articleId = c.req.param('id')
    const body = await c.req.json().catch(() => null)
    const parsed = starArticleSchema.safeParse(body)
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Star 参数无效' }, 400)
    }

    const limited = checkLimit(c, 'reaction.toggle', actor)
    if (limited) return limited

    try {
      const committed = await ledger.append(
        actor,
        'article.starred',
        () => ({
          article_id: articleId,
          starred: parsed.data.starred,
        }),
        (state) => {
          const article = state.articlesById[articleId]
          if (!article) return { ok: false, status: 404, error: '目标文章不存在' }
          if (article.status === 'redacted') {
            return { ok: false, status: 400, error: '该文章已完成合规脱敏' }
          }
          return { ok: true }
        },
      )
      const state = ledger.getState()
      const article = state.articlesById[articleId]
      return c.json(
        {
          article,
          card: toArticleCard(article, state, actor.github_id),
          starred: parsed.data.starred,
          star_count: article.star_count,
          starredBy: article.starredBy,
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, 'Star 操作写入账本失败，请稍后重试')
    }
  })

  // Cast, change, or withdraw weighted vote on an article
  router.post('/articles/:id/vote', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const articleId = c.req.param('id')
    const body = await c.req.json().catch(() => null)
    const parsed = voteArticleSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '投票参数无效', issues: parsed.error.issues },
        400,
      )
    }

    const limited = checkLimit(c, 'articleVote', actor)
    if (limited) return limited

    try {
      const committed = await ledger.append(
        actor,
        'article.voted',
        () => ({
          article_id: articleId,
          stance: parsed.data.stance,
        }),
        (state) => {
          const article = state.articlesById[articleId]
          if (!article) return { ok: false, status: 404, error: '目标文章不存在' }
          if (article.status === 'redacted') {
            return {
              ok: false,
              status: 410,
              code: 'ARTICLE_REDACTED',
              error: '该文章已完成合规脱敏，禁止投票',
            }
          }
          if (article.author.github_id === actor.github_id) {
            return {
              ok: false,
              status: 403,
              code: 'SELF_VOTE_FORBIDDEN',
              error: '不能给自己的文章投票',
            }
          }
          return { ok: true }
        },
      )
      const article = ledger.getState().articlesById[articleId]
      const viewerVote = article.votesByUser[actor.github_id]?.stance ?? null
      return c.json(
        {
          ok: true,
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
          vote: {
            vote_up_weight: article.vote_up_weight,
            vote_down_weight: article.vote_down_weight,
            vote_up_count: article.vote_up_count,
            vote_down_count: article.vote_down_count,
            vote_score: article.vote_score,
            viewer_vote: viewerVote,
          },
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, '文章投票写入账本失败，请稍后重试')
    }
  })

  // List issues or discussions on an article
  router.get('/articles/:id/issues', (c) => {
    const articleId = c.req.param('id')
    const state = ledger.getState()
    const article = state.articlesById[articleId]
    if (!article) {
      return c.json({ error: '文章不存在' }, 404)
    }

    const kindRaw = (c.req.query('kind') ?? '').trim().toLowerCase()
    if (kindRaw && kindRaw !== 'all' && kindRaw !== 'issue' && kindRaw !== 'discussion') {
      return c.json({ error: '无效的 kind 参数（仅支持 issue 或 discussion）' }, 400)
    }

    let items = article.issue_ids
      .map((iid) => state.issuesById[iid])
      .filter(Boolean)
    if (kindRaw === 'issue' || kindRaw === 'discussion') {
      items = items.filter((item) => item.kind === kindRaw)
    }
    items = [...items].sort((a, b) => b.seq - a.seq)

    return c.json({
      items,
      total: items.length,
    })
  })

  // Get single issue/discussion detail
  router.get('/issues/:id', (c) => {
    const issueId = c.req.param('id')
    const state = ledger.getState()
    const issue = state.issuesById[issueId]
    if (!issue) {
      return c.json({ error: 'Issue 或讨论不存在' }, 404)
    }
    return c.json({ issue })
  })

  // Open an issue or discussion on an article
  router.post('/articles/:id/issues', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const articleId = c.req.param('id')
    const body = await c.req.json().catch(() => null)
    const parsed = openIssueSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'Issue 参数无效', issues: parsed.error.issues },
        400,
      )
    }

    const limited = checkLimit(c, 'issue.open', actor)
    if (limited) return limited

    try {
      const committed = await ledger.append(
        actor,
        'issue.opened',
        (seq) => ({
          issue_id: `iss_${seq}`,
          article_id: articleId,
          kind: parsed.data.kind,
          title: parsed.data.title,
          body_md: parsed.data.body_md,
        }),
        (state) => {
          const article = state.articlesById[articleId]
          if (!article) return { ok: false, status: 404, error: '目标文章不存在' }
          if (article.status === 'redacted') {
            return { ok: false, status: 400, error: '该文章已完成合规脱敏，禁止新建 Issue' }
          }
          return { ok: true }
        },
      )
      const issueId = (committed.event.payload as { issue_id: string }).issue_id
      const issue = ledger.getState().issuesById[issueId]
      return c.json(
        {
          issue,
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, '创建 Issue 写入账本失败，请稍后重试')
    }
  })

  // Comment on an issue or discussion
  router.post('/issues/:id/comments', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const issueId = c.req.param('id')
    const body = await c.req.json().catch(() => null)
    const parsed = issueCommentSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '评论参数无效', issues: parsed.error.issues },
        400,
      )
    }

    const limited = checkLimit(c, 'issue.comment', actor)
    if (limited) return limited

    try {
      const committed = await ledger.append(
        actor,
        'issue.commented',
        (seq) => ({
          comment_id: `ic_${seq}`,
          issue_id: issueId,
          body_md: parsed.data.body_md,
        }),
        (state) => {
          const issue = state.issuesById[issueId]
          if (!issue) return { ok: false, status: 404, error: '目标 Issue 不存在' }
          const article = state.articlesById[issue.article_id]
          if (!article || article.status === 'redacted') {
            return { ok: false, status: 400, error: '所属文章已完成合规脱敏，禁止评论' }
          }
          return { ok: true }
        },
      )
      const commentId = (committed.event.payload as { comment_id: string }).comment_id
      const state = ledger.getState()
      return c.json(
        {
          comment: state.issueCommentsById[commentId],
          issue: state.issuesById[issueId],
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, '提交 Issue 评论写入账本失败，请稍后重试')
    }
  })

  // Open/close an issue (article author or issue opener only)
  router.post('/issues/:id/state', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const issueId = c.req.param('id')
    const body = await c.req.json().catch(() => null)
    const parsed = issueStateChangeSchema.safeParse(body)
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? '状态参数无效' }, 400)
    }

    const limited = checkLimit(c, 'issue.comment', actor)
    if (limited) return limited

    try {
      const committed = await ledger.append(
        actor,
        'issue.state_changed',
        () => ({
          issue_id: issueId,
          state: parsed.data.state,
        }),
        (state) => {
          const issue = state.issuesById[issueId]
          if (!issue) return { ok: false, status: 404, error: '目标 Issue 不存在' }
          const article = state.articlesById[issue.article_id]
          if (!article || article.status === 'redacted') {
            return { ok: false, status: 400, error: '所属文章已完成合规脱敏' }
          }
          const isOpener = issue.author.github_id === actor.github_id
          const isAuthor = article.author.github_id === actor.github_id
          if (!isOpener && !isAuthor) {
            return { ok: false, status: 403, error: '只有文章作者或 Issue 发起人可以变更状态' }
          }
          return { ok: true }
        },
      )
      return c.json(
        {
          issue: ledger.getState().issuesById[issueId],
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, '变更 Issue 状态写入账本失败，请稍后重试')
    }
  })

  // Annotate a single sentence (server re-splits revision, verifies index+hash, computes sentence_text)
  router.post('/articles/:id/annotations', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const articleId = c.req.param('id')
    const body = await c.req.json().catch(() => null)
    const parsed = annotateSentenceSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '批注参数无效', issues: parsed.error.issues },
        400,
      )
    }

    const limited = checkLimit(c, 'sentence.annotate', actor)
    if (limited) return limited

    try {
      const committed = await ledger.append(
        actor,
        'sentence.annotated',
        (seq, state) => {
          const article = state.articlesById[articleId]!
          const revision = article.revisions.find((r) => r.seq === parsed.data.revision_seq)!
          const sentence = getSentence(revision.body_md, parsed.data.sentence_index)!
          return {
            annotation_id: `ann_${seq}`,
            article_id: articleId,
            revision_seq: parsed.data.revision_seq,
            sentence_index: parsed.data.sentence_index,
            sentence_hash: sentence.hash,
            sentence_text: sentence.text.slice(0, 500),
            stance: parsed.data.stance,
            ...(parsed.data.reason ? { reason: parsed.data.reason } : {}),
          }
        },
        (state) => {
          const article = state.articlesById[articleId]
          if (!article) return { ok: false, status: 404, error: '目标文章不存在' }
          if (article.status === 'redacted') {
            return { ok: false, status: 400, error: '该文章已完成合规脱敏，禁止批注' }
          }
          const revision = article.revisions.find((r) => r.seq === parsed.data.revision_seq)
          if (!revision) {
            return { ok: false, status: 400, error: '指定的修订版本不存在' }
          }
          const sentence = getSentence(revision.body_md, parsed.data.sentence_index)
          if (!sentence || sentence.hash !== parsed.data.sentence_hash) {
            return { ok: false, status: 400, error: '句子索引或内容哈希与该修订版本不匹配' }
          }
          return { ok: true }
        },
      )

      const annotationId = (committed.event.payload as { annotation_id: string }).annotation_id
      const state = ledger.getState()
      const annotation = state.annotationsById[annotationId]
      const sentenceAggregate =
        state.sentenceAggregates[articleId]?.[annotation.sentence_hash] ?? null
      return c.json(
        {
          annotation,
          sentenceAggregate,
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, '提交句子批注写入账本失败，请稍后重试')
    }
  })

  // Reply to a sentence annotation (threaded 楼中楼; reply_to_id must belong to same annotation_id)
  router.post('/annotations/:id/replies', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const annotationId = c.req.param('id')
    const body = await c.req.json().catch(() => null)
    const parsed = replyCommentSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '回复参数无效', issues: parsed.error.issues },
        400,
      )
    }

    const limited = checkLimit(c, 'comment.reply', actor)
    if (limited) return limited

    try {
      const committed = await ledger.append(
        actor,
        'comment.replied',
        (seq) => ({
          reply_id: `rep_${seq}`,
          annotation_id: annotationId,
          ...(parsed.data.reply_to_id ? { reply_to_id: parsed.data.reply_to_id } : {}),
          body_md: parsed.data.body_md,
        }),
        (state) => {
          const annotation = state.annotationsById[annotationId]
          if (!annotation) return { ok: false, status: 404, error: '目标批注不存在' }
          const article = state.articlesById[annotation.article_id]
          if (!article || article.status === 'redacted') {
            return { ok: false, status: 400, error: '所属文章已完成合规脱敏，禁止回复' }
          }
          if (parsed.data.reply_to_id) {
            const parentReply = state.repliesById[parsed.data.reply_to_id]
            if (!parentReply || parentReply.annotation_id !== annotationId) {
              return {
                ok: false,
                status: 400,
                error: '引用的回复不存在或不属于同一条批注',
              }
            }
          }
          return { ok: true }
        },
      )

      const replyId = (committed.event.payload as { reply_id: string }).reply_id
      const state = ledger.getState()
      const reply = state.repliesById[replyId]
      const annotation = state.annotationsById[annotationId]
      const sentenceAggregate =
        state.sentenceAggregates[annotation.article_id]?.[annotation.sentence_hash] ?? null
      return c.json(
        {
          reply,
          annotation,
          sentenceAggregate,
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, '提交回复写入账本失败，请稍后重试')
    }
  })

  // List Merge Requests on an article
  router.get('/articles/:id/mrs', (c) => {
    const articleId = c.req.param('id')
    const state = ledger.getState()
    const article = state.articlesById[articleId]
    if (!article) {
      return c.json({ error: '文章不存在' }, 404)
    }

    const statusRaw = (c.req.query('state') ?? '').trim().toLowerCase()
    if (
      statusRaw &&
      statusRaw !== 'all' &&
      statusRaw !== 'open' &&
      statusRaw !== 'merged' &&
      statusRaw !== 'closed'
    ) {
      return c.json({ error: '无效的 state 参数（仅支持 open、merged 或 closed）' }, 400)
    }

    let items = article.mr_ids
      .map((id) => state.mergeRequestsById[id])
      .filter(Boolean)
    if (statusRaw === 'open' || statusRaw === 'merged' || statusRaw === 'closed') {
      items = items.filter((item) => item.status === statusRaw)
    }
    items = [...items].sort((a, b) => b.seq - a.seq)

    return c.json({
      items,
      total: items.length,
    })
  })

  // Get single Merge Request detail with base revision snapshot
  router.get('/mrs/:id', (c) => {
    const mrId = c.req.param('id')
    const state = ledger.getState()
    const mr = state.mergeRequestsById[mrId]
    if (!mr) {
      return c.json({ error: 'Merge Request 不存在' }, 404)
    }
    const article = state.articlesById[mr.article_id]
    const baseRevision =
      article?.revisions.find((r) => r.seq === mr.base_revision_seq) ?? null
    const latestRevision =
      article?.revisions.find((r) => r.seq === article.latest_revision_seq) ??
      article?.revisions[article.revisions.length - 1] ??
      null
    return c.json({
      mr,
      baseRevision,
      latestRevision,
      latestRevisionSeq: article?.latest_revision_seq ?? null,
    })
  })

  // Open a Merge Request (reader proposes edits to an article)
  router.post('/articles/:id/mrs', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const articleId = c.req.param('id')
    const body = await c.req.json().catch(() => null)
    const parsed = openMergeRequestSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'MR 参数无效', issues: parsed.error.issues },
        400,
      )
    }

    const limited = checkLimit(c, 'mr.open', actor)
    if (limited) return limited

    try {
      let validatedCarryovers: SentenceCarryover[] = []
      const committed = await ledger.append(
        actor,
        'mr.opened',
        (seq) => ({
          mr_id: `mr_${seq}`,
          article_id: articleId,
          base_revision_seq: parsed.data.base_revision_seq,
          ...(parsed.data.source_fork_id ? { source_fork_id: parsed.data.source_fork_id } : {}),
          title: parsed.data.title,
          description: parsed.data.description,
          ...(parsed.data.proposed_title !== undefined
            ? { proposed_title: parsed.data.proposed_title }
            : {}),
          ...(parsed.data.proposed_summary !== undefined
            ? { proposed_summary: parsed.data.proposed_summary }
            : {}),
          proposed_body_md: parsed.data.proposed_body_md,
          ...(validatedCarryovers.length > 0 ? { sentence_carryovers: validatedCarryovers } : {}),
        }),
        (state) => {
          const article = state.articlesById[articleId]
          if (!article) return { ok: false, status: 404, error: '目标文章不存在' }
          if (article.status === 'redacted') {
            return { ok: false, status: 400, error: '该文章已完成合规脱敏，禁止提交 MR' }
          }
          const baseRev = article.revisions.find((r) => r.seq === parsed.data.base_revision_seq)
          if (!baseRev) {
            return { ok: false, status: 400, error: '指定的基线修订版本不存在' }
          }
          const titleChanged =
            parsed.data.proposed_title !== undefined &&
            parsed.data.proposed_title !== baseRev.title
          const summaryChanged =
            parsed.data.proposed_summary !== undefined &&
            parsed.data.proposed_summary !== baseRev.summary
          const bodyChanged = parsed.data.proposed_body_md !== baseRev.body_md
          if (!titleChanged && !summaryChanged && !bodyChanged) {
            return { ok: false, status: 400, error: '提交的 MR 内容与原文完全一致，请先做出修改' }
          }
          if (parsed.data.source_fork_id) {
            const forkArt = state.articlesById[parsed.data.source_fork_id]
            if (!forkArt || forkArt.forked_from?.article_id !== articleId) {
              return { ok: false, status: 400, error: '指定的来源 Fork 不存在或不属于本文' }
            }
          }
          const check = validateAndNormalizeCarryovers(
            baseRev.body_md,
            parsed.data.proposed_body_md,
            parsed.data.sentence_carryovers,
          )
          if (!check.ok) {
            return { ok: false, status: 400, error: check.error }
          }
          validatedCarryovers = check.carryovers
          return { ok: true }
        },
      )
      const mrId = (committed.event.payload as { mr_id: string }).mr_id
      const mr = ledger.getState().mergeRequestsById[mrId]
      return c.json(
        {
          mr,
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, '创建 MR 写入账本失败，请稍后重试')
    }
  })

  // Comment on a Merge Request
  router.post('/mrs/:id/comments', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const mrId = c.req.param('id')
    const body = await c.req.json().catch(() => null)
    const parsed = mergeRequestCommentSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'MR 评论参数无效', issues: parsed.error.issues },
        400,
      )
    }

    const limited = checkLimit(c, 'mr.comment', actor)
    if (limited) return limited

    try {
      const committed = await ledger.append(
        actor,
        'mr.commented',
        (seq) => ({
          comment_id: `mrc_${seq}`,
          mr_id: mrId,
          body_md: parsed.data.body_md,
        }),
        (state) => {
          const mr = state.mergeRequestsById[mrId]
          if (!mr) return { ok: false, status: 404, error: '目标 MR 不存在' }
          const article = state.articlesById[mr.article_id]
          if (!article || article.status === 'redacted') {
            return { ok: false, status: 400, error: '所属文章已完成合规脱敏，禁止评论' }
          }
          return { ok: true }
        },
      )
      const commentId = (committed.event.payload as { comment_id: string }).comment_id
      const state = ledger.getState()
      return c.json(
        {
          comment: state.mrCommentsById[commentId],
          mr: state.mergeRequestsById[mrId],
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, '提交 MR 评论写入账本失败，请稍后重试')
    }
  })

  // Merge an open MR into the article (article author ONLY)
  router.post('/mrs/:id/merge', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const mrId = c.req.param('id')
    const rawText = await c.req.text().catch(() => '')
    let rawBody: unknown = undefined
    if (rawText.trim() !== '') {
      try {
        rawBody = JSON.parse(rawText)
      } catch {
        return c.json({ error: '请求体必须为合法 JSON' }, 400)
      }
    }
    const parsed = mergeMergeRequestSchema.safeParse(rawBody)
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '合并 MR 参数无效', issues: parsed.error.issues },
        400,
      )
    }

    const limited = checkLimit(c, 'article.revise', actor)
    if (limited) return limited

    try {
      let validatedCarryovers: SentenceCarryover[] = []
      const overrides = parsed.data
      const committed = await ledger.append(
        actor,
        'mr.merged',
        (_seq, state) => {
          const mr = state.mergeRequestsById[mrId]!
          const mergedBody = overrides?.merged_body_md ?? mr.proposed_body_md
          const mergedTitle = overrides?.merged_title ?? mr.proposed_title
          const mergedSummary = overrides?.merged_summary ?? mr.proposed_summary
          const mergeMessage =
            overrides?.merge_message ?? `Merge MR #${mr.seq}: ${mr.title}`.slice(0, 120)
          return {
            mr_id: mrId,
            article_id: mr.article_id,
            merge_message: mergeMessage,
            ...(mergedTitle !== undefined ? { merged_title: mergedTitle } : {}),
            ...(mergedSummary !== undefined ? { merged_summary: mergedSummary } : {}),
            merged_body_md: mergedBody,
            ...(validatedCarryovers.length > 0 ? { sentence_carryovers: validatedCarryovers } : {}),
          }
        },
        (state) => {
          const mr = state.mergeRequestsById[mrId]
          if (!mr) return { ok: false, status: 404, error: '目标 MR 不存在' }
          if (mr.status === 'merged') {
            return { ok: false, status: 409, error: '该 MR 已经合并，无需重复操作' }
          }
          if (mr.status === 'closed') {
            return { ok: false, status: 409, error: '该 MR 已关闭，请先重新打开后再合并' }
          }
          const article = state.articlesById[mr.article_id]
          if (!article) return { ok: false, status: 404, error: '所属文章不存在' }
          if (article.status === 'redacted') {
            return { ok: false, status: 400, error: '所属文章已完成合规脱敏，禁止合并 MR' }
          }
          if (article.author.github_id !== actor.github_id) {
            return { ok: false, status: 403, error: '只有文章原作者可以合并 MR' }
          }
          const latestRev =
            article.revisions.find((r) => r.seq === article.latest_revision_seq) ??
            article.revisions[article.revisions.length - 1]
          const mergedBody = overrides?.merged_body_md ?? mr.proposed_body_md
          const check = validateAndNormalizeCarryovers(
            latestRev?.body_md ?? '',
            mergedBody,
            overrides?.sentence_carryovers,
          )
          if (!check.ok) {
            return { ok: false, status: 400, error: check.error }
          }
          validatedCarryovers = check.carryovers
          return { ok: true }
        },
      )
      const state = ledger.getState()
      const mr = state.mergeRequestsById[mrId]
      const article = state.articlesById[mr.article_id]
      const revision =
        article.revisions.find((r) => r.seq === committed.event.seq) ??
        article.revisions[article.revisions.length - 1]
      return c.json(
        {
          mr,
          article,
          revision,
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, '合并 MR 写入账本失败，请稍后重试')
    }
  })

  // Close or reopen a non-merged MR (article author or MR author only)
  router.post('/mrs/:id/state', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const mrId = c.req.param('id')
    const body = await c.req.json().catch(() => null)
    const parsed = mergeRequestStateChangeSchema.safeParse(body)
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'MR 状态参数无效' }, 400)
    }

    const limited = checkLimit(c, 'mr.comment', actor)
    if (limited) return limited

    try {
      const committed = await ledger.append(
        actor,
        'mr.state_changed',
        () => ({
          mr_id: mrId,
          state: parsed.data.state,
          ...(parsed.data.note ? { note: parsed.data.note } : {}),
        }),
        (state) => {
          const mr = state.mergeRequestsById[mrId]
          if (!mr) return { ok: false, status: 404, error: '目标 MR 不存在' }
          if (mr.status === 'merged') {
            return { ok: false, status: 409, error: '已合并的 MR 状态不可更改' }
          }
          const article = state.articlesById[mr.article_id]
          if (!article || article.status === 'redacted') {
            return { ok: false, status: 400, error: '所属文章已完成合规脱敏' }
          }
          const isOpener = mr.author.github_id === actor.github_id
          const isAuthor = article.author.github_id === actor.github_id
          if (!isOpener && !isAuthor) {
            return { ok: false, status: 403, error: '只有文章原作者或 MR 发起人可以变更状态' }
          }
          return { ok: true }
        },
      )
      return c.json(
        {
          mr: ledger.getState().mergeRequestsById[mrId],
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, '变更 MR 状态写入账本失败，请稍后重试')
    }
  })

  // Toggle emoji reaction on annotation, reply, issue, issue_comment, mr, or mr_comment
  router.post('/reactions', async (c) => {
    const actor = requireAuth(c)
    if (!actor) return c.json({ error: '请先使用 GitHub 账号登录' }, 401)

    const body = await c.req.json().catch(() => null)
    const parsed = toggleReactionSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? '表情反应参数无效', issues: parsed.error.issues },
        400,
      )
    }

    const limited = checkLimit(c, 'reaction.toggle', actor)
    if (limited) return limited

    const { target_type, target_id, emoji, active } = parsed.data

    try {
      const committed = await ledger.append(
        actor,
        'reaction.toggled',
        () => ({
          target_type,
          target_id,
          emoji,
          active,
        }),
        (state) => {
          let articleId: string | undefined
          if (target_type === 'annotation') {
            const ann = state.annotationsById[target_id]
            if (!ann) return { ok: false, status: 404, error: '目标批注不存在' }
            articleId = ann.article_id
          } else if (target_type === 'reply') {
            const rep = state.repliesById[target_id]
            if (!rep) return { ok: false, status: 404, error: '目标回复不存在' }
            articleId = rep.article_id
          } else if (target_type === 'issue') {
            const iss = state.issuesById[target_id]
            if (!iss) return { ok: false, status: 404, error: '目标 Issue 不存在' }
            articleId = iss.article_id
          } else if (target_type === 'issue_comment') {
            const ic = state.issueCommentsById[target_id]
            if (!ic) return { ok: false, status: 404, error: '目标 Issue 评论不存在' }
            articleId = state.issuesById[ic.issue_id]?.article_id
          } else if (target_type === 'mr') {
            const mr = state.mergeRequestsById[target_id]
            if (!mr) return { ok: false, status: 404, error: '目标 MR 不存在' }
            articleId = mr.article_id
          } else {
            const mc = state.mrCommentsById[target_id]
            if (!mc) return { ok: false, status: 404, error: '目标 MR 评论不存在' }
            articleId = state.mergeRequestsById[mc.mr_id]?.article_id
          }
          const article = articleId ? state.articlesById[articleId] : undefined
          if (!article || article.status === 'redacted') {
            return { ok: false, status: 400, error: '所属文章已完成合规脱敏，禁止表情反应' }
          }
          return { ok: true }
        },
      )

      const state = ledger.getState()
      const reactions = getReactionsForTarget(state, target_type, target_id)
      return c.json(
        {
          target_type,
          target_id,
          emoji,
          active,
          reactions,
          seq: committed.event.seq,
          event_hash: committed.event.event_hash,
          commitSha: committed.commitSha,
          commitUrl: committed.commitUrl,
        },
        201,
      )
    } catch (err) {
      return handleWriteError(c, err, '表情反应写入账本失败，请稍后重试')
    }
  })

  return router
}

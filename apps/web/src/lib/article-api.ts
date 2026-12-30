import {
  REACTION_EMOJIS,
  REACTION_EMOJI_GLYPHS,
  formatVoteWeight,
  type AnnotationStance,
  type AnnotationState,
  type ArticleCardDto,
  type ArticleState,
  type ArticleVoteStance,
  type IssueCommentState,
  type IssueKind,
  type IssueOpenState,
  type IssueState,
  type MergeRequestCommentState,
  type MergeRequestState,
  type MergeRequestStatus,
  type ReactionEmoji,
  type ReactionSummary,
  type ReactionTargetType,
  type ReplyState,
  type RevisionRecord,
  type SentenceAggregate,
  type SentenceCarryover,
  type StickerSeed,
} from '@ireport/core'

export interface VoteWeightInfo {
  policy_id: string
  policy_label: string
  weight: number
  breakdown: Record<string, number>
}

export interface ArticleVoteSummary {
  vote_up_weight: number
  vote_down_weight: number
  vote_up_count: number
  vote_down_count: number
  vote_score: number
  viewer_vote: 'up' | 'down' | null
}

export interface ArticleDetailResponse {
  article: ArticleState
  revision: RevisionRecord
  sentenceAggregates: SentenceAggregate[]
  annotations: AnnotationState[]
  replies: ReplyState[]
  forks: ArticleCardDto[]
  source?: ArticleCardDto | null
  issue_count?: number
  discussion_count?: number
  mr_count?: number
  open_mr_count?: number
  vote_up_weight?: number
  vote_down_weight?: number
  vote_up_count?: number
  vote_down_count?: number
  vote_score?: number
  viewer_vote?: 'up' | 'down' | null
}

export interface IssueListResponse {
  items: IssueState[]
}

export interface IssueDetailResponse {
  issue: IssueState
}

export interface WriteEventMeta {
  seq: number
  event_hash: string
}

export const REACTION_EMOJI_LABELS: Record<ReactionEmoji, string> = {
  '+1': '赞同',
  '-1': '反对',
  laugh: '大笑',
  hooray: '庆祝',
  confused: '困惑',
  heart: '喜欢',
  rocket: '起飞',
  eyes: '围观',
}

export const REACTION_PICKER_ITEMS: ReadonlyArray<{
  emoji: ReactionEmoji
  glyph: string
  label: string
}> = REACTION_EMOJIS.map((emoji) => ({
  emoji,
  glyph: REACTION_EMOJI_GLYPHS[emoji],
  label: REACTION_EMOJI_LABELS[emoji],
}))

export const MAX_SENTENCE_STICKERS = 12
export const MAX_CARD_STICKERS = 8

/**
 * Extracts a deterministic, capped list of StickerSeeds from one or more
 * ReactionSummary maps (sorted by seq then seedHex for stable ordering across renders).
 */
export function collectStickerSeeds(
  summaries: readonly (ReactionSummary | undefined)[],
  maxCount: number,
): StickerSeed[] {
  if (maxCount <= 0) return []
  const collected: StickerSeed[] = []
  const seen = new Set<string>()

  for (const summary of summaries) {
    if (!summary) continue
    for (const emoji of REACTION_EMOJIS) {
      const bucket = summary[emoji]
      if (!bucket || bucket.count <= 0) continue
      for (const seed of bucket.stickers) {
        const key = `${seed.seedHex}:${seed.emoji}:${seed.user_id}`
        if (seen.has(key)) continue
        seen.add(key)
        collected.push(seed)
      }
    }
  }

  collected.sort((a, b) => {
    if (a.seq !== b.seq) return a.seq - b.seq
    if (a.seedHex !== b.seedHex) return a.seedHex.localeCompare(b.seedHex)
    return a.user_id - b.user_id
  })

  return collected.slice(0, maxCount)
}

export function getArticleRawUrl(articleId: string, revisionSeq?: number): string {
  const base = `/api/articles/${encodeURIComponent(articleId)}/raw`
  if (revisionSeq !== undefined && Number.isInteger(revisionSeq) && revisionSeq > 0) {
    return `${base}?revision=${revisionSeq}`
  }
  return base
}

/**
 * Formats vote weights compactly while preserving up to 2 decimal digits for
 * values under 100 (matching v2-reputation's round2 weight precision) and
 * delegating >= 100 to `@ireport/core`'s `formatVoteWeight`.
 */
export function formatPreciseWeight(n: number): string {
  if (!Number.isFinite(n)) return '0'
  const abs = Math.abs(n)
  if (abs < 0.005) return '0'
  if (abs >= 100) return formatVoteWeight(n)
  const rounded = Math.round((abs + Number.EPSILON) * 100) / 100
  const sign = n < 0 ? '-' : ''
  return `${sign}${String(rounded)}`
}

export function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return iso
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (diffSec < 60) return '刚刚'
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`
  if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)} 天前`
  return new Date(ts).toLocaleDateString('zh-CN')
}

async function readerFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  })
  const data = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) {
    throw new Error(data.error ?? `请求失败 (${res.status})`)
  }
  return data
}

export const articleApi = {
  getArticle: (articleId: string, revisionSeq?: number) => {
    const query =
      revisionSeq !== undefined && Number.isInteger(revisionSeq) && revisionSeq > 0
        ? `?revision=${revisionSeq}`
        : ''
    return readerFetch<ArticleDetailResponse>(
      `/api/articles/${encodeURIComponent(articleId)}${query}`,
    )
  },

  toggleStar: (articleId: string, starred: boolean) =>
    readerFetch<WriteEventMeta & { article?: ArticleState; starred?: boolean }>(
      `/api/articles/${encodeURIComponent(articleId)}/star`,
      {
        method: 'POST',
        body: JSON.stringify({ starred }),
      },
    ),

  voteArticle: (articleId: string, stance: ArticleVoteStance) =>
    readerFetch<{
      ok: boolean
      seq: number
      event_hash?: string
      vote: ArticleVoteSummary
    }>(`/api/articles/${encodeURIComponent(articleId)}/vote`, {
      method: 'POST',
      body: JSON.stringify({ stance }),
    }),

  getViewerVoteWeight: async (): Promise<VoteWeightInfo | null> => {
    const res = await readerFetch<{ vote_weight?: VoteWeightInfo | null }>('/api/auth/me')
    return res.vote_weight ?? null
  },

  forkArticle: async (articleId: string) => {
    const res = await readerFetch<
      WriteEventMeta & { article?: ArticleState; article_id?: string }
    >(`/api/articles/${encodeURIComponent(articleId)}/fork`, {
      method: 'POST',
      body: JSON.stringify({}),
    })
    const forkedId = res.article?.article_id ?? res.article_id
    if (!forkedId) {
      throw new Error('Fork 成功但未返回新文章 ID')
    }
    return { ...res, article_id: forkedId }
  },

  createAnnotation: (
    articleId: string,
    payload: {
      revision_seq: number
      sentence_index: number
      sentence_hash: string
      stance: AnnotationStance
      reason?: string
    },
  ) =>
    readerFetch<WriteEventMeta & { annotation: AnnotationState }>(
      `/api/articles/${encodeURIComponent(articleId)}/annotations`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  createReply: (
    annotationId: string,
    payload: {
      body_md: string
      reply_to_id?: string
    },
  ) =>
    readerFetch<WriteEventMeta & { reply: ReplyState }>(
      `/api/annotations/${encodeURIComponent(annotationId)}/replies`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  toggleReaction: (payload: {
    target_type: ReactionTargetType
    target_id: string
    emoji: ReactionEmoji
    active: boolean
  }) =>
    readerFetch<WriteEventMeta & { reactions?: ReactionSummary }>('/api/reactions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listIssues: async (articleId: string, kind?: IssueKind): Promise<IssueState[]> => {
    const query = kind ? `?kind=${encodeURIComponent(kind)}` : ''
    const res = await readerFetch<IssueListResponse | { issues: IssueState[] } | IssueState[]>(
      `/api/articles/${encodeURIComponent(articleId)}/issues${query}`,
    )
    if (Array.isArray(res)) return res
    if ('items' in res && Array.isArray(res.items)) return res.items
    if ('issues' in res && Array.isArray(res.issues)) return res.issues
    return []
  },

  getIssue: async (issueId: string): Promise<IssueState> => {
    const res = await readerFetch<IssueDetailResponse | IssueState>(
      `/api/issues/${encodeURIComponent(issueId)}`,
    )
    return 'issue' in res ? res.issue : res
  },

  openIssue: (
    articleId: string,
    payload: { kind: IssueKind; title: string; body_md: string },
  ) =>
    readerFetch<WriteEventMeta & { issue: IssueState }>(
      `/api/articles/${encodeURIComponent(articleId)}/issues`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  commentIssue: (issueId: string, payload: { body_md: string }) =>
    readerFetch<WriteEventMeta & { comment?: IssueCommentState; issue?: IssueState }>(
      `/api/issues/${encodeURIComponent(issueId)}/comments`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  changeIssueState: (issueId: string, state: IssueOpenState) =>
    readerFetch<WriteEventMeta & { issue?: IssueState }>(
      `/api/issues/${encodeURIComponent(issueId)}/state`,
      {
        method: 'POST',
        body: JSON.stringify({ state }),
      },
    ),

  listMergeRequests: async (
    articleId: string,
    state?: MergeRequestStatus,
  ): Promise<MergeRequestState[]> => {
    const query = state ? `?state=${encodeURIComponent(state)}` : ''
    const res = await readerFetch<{ items: MergeRequestState[] }>(
      `/api/articles/${encodeURIComponent(articleId)}/mrs${query}`,
    )
    return Array.isArray(res.items) ? res.items : []
  },

  getMergeRequest: (mrId: string) =>
    readerFetch<{
      mr: MergeRequestState
      baseRevision: RevisionRecord | null
      latestRevision: RevisionRecord | null
      latestRevisionSeq: number | null
    }>(`/api/mrs/${encodeURIComponent(mrId)}`),

  openMergeRequest: (
    articleId: string,
    payload: {
      base_revision_seq: number
      source_fork_id?: string
      title: string
      description: string
      proposed_title?: string
      proposed_summary?: string
      proposed_body_md: string
      sentence_carryovers?: Array<Pick<SentenceCarryover, 'from_sentence_hash' | 'to_sentence_hash'>>
    },
  ) =>
    readerFetch<WriteEventMeta & { mr: MergeRequestState }>(
      `/api/articles/${encodeURIComponent(articleId)}/mrs`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  commentMergeRequest: (mrId: string, payload: { body_md: string }) =>
    readerFetch<WriteEventMeta & { comment?: MergeRequestCommentState; mr?: MergeRequestState }>(
      `/api/mrs/${encodeURIComponent(mrId)}/comments`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  mergeMergeRequest: (
    mrId: string,
    payload?: {
      merge_message?: string
      merged_title?: string
      merged_summary?: string
      merged_body_md?: string
      sentence_carryovers?: Array<Pick<SentenceCarryover, 'from_sentence_hash' | 'to_sentence_hash'>>
    },
  ) =>
    readerFetch<
      WriteEventMeta & { mr: MergeRequestState; article: ArticleState; revision: RevisionRecord }
    >(`/api/mrs/${encodeURIComponent(mrId)}/merge`, {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  changeMergeRequestState: (
    mrId: string,
    payload: { state: 'open' | 'closed'; note?: string },
  ) =>
    readerFetch<WriteEventMeta & { mr: MergeRequestState }>(
      `/api/mrs/${encodeURIComponent(mrId)}/state`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
}

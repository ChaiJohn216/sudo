import type {
  ActorSnapshot,
  AnnotationState,
  ArticleCardDto,
  ArticleCover,
  ArticleState,
  ArticleVoteStance,
  ChainVerificationResult,
  GenesisBlock,
  HeadPointer,
  LedgerEntry,
  ReplyState,
  RevisionRecord,
  SentenceAggregate,
  SentenceCarryover,
} from '@ireport/core'

export type { ArticleCardDto, ArticleCover, ArticleState, ArticleVoteStance, RevisionRecord }

export type FeedTab = 'recommend' | 'latest' | 'hot'
export type ArticleTab = 'article' | 'mrs' | 'issues' | 'discussions' | 'history' | 'forks'

export type ParsedHashRoute =
  | { view: 'feed' }
  | { view: 'article'; articleId: string; articleTab: ArticleTab }
  | { view: 'write'; editArticleId: string | null }
  | { view: 'audit' }
  | { view: 'profile' }

export function parseHashRoute(rawHash: string): ParsedHashRoute {
  const hash = rawHash.trim()

  const articleMatch =
    /^#\/a\/([a-zA-Z0-9_-]+)(?:\/(mrs|issues|discussions|history|forks))?\/?(?:\?.*)?$/.exec(hash)
  if (articleMatch) {
    return {
      view: 'article',
      articleId: articleMatch[1],
      articleTab: (articleMatch[2] as ArticleTab | undefined) ?? 'article',
    }
  }

  const writeMatch = /^#\/write\/?(?:\?(.*))?$/.exec(hash)
  if (writeMatch) {
    const sp = new URLSearchParams(writeMatch[1] ?? '')
    const edit = sp.get('edit')?.trim()
    return {
      view: 'write',
      editArticleId: edit && /^[a-zA-Z0-9_-]+$/.test(edit) ? edit : null,
    }
  }

  if (/^#\/audit\/?(?:\?.*)?$/.test(hash)) return { view: 'audit' }
  if (/^#\/profile\/?(?:\?.*)?$/.test(hash)) return { view: 'profile' }

  return { view: 'feed' }
}

export function formatArticleHash(articleId: string, tab?: ArticleTab): string {
  return tab && tab !== 'article' ? `#/a/${articleId}/${tab}` : `#/a/${articleId}`
}

export interface RepoInfoDto {
  mode: 'local-git' | 'github'
  owner?: string
  repo?: string
  branch: string
  repoUrl?: string
  rawBaseUrl?: string
  localPath?: string
}

export interface VoteWeightBreakdown {
  base?: number
  account_age?: number
  open_source?: number
  followers?: number
  ai_attestations?: number
  [key: string]: number | undefined
}

export interface VoteWeightInfo {
  policy_id: string
  policy_label: string
  weight: number
  breakdown: VoteWeightBreakdown
}

export interface ArticleVoteSummary {
  vote_up_weight: number
  vote_down_weight: number
  vote_up_count: number
  vote_down_count: number
  vote_score: number
  viewer_vote: 'up' | 'down' | null
}

export interface ArticleVoteResponse {
  ok: boolean
  seq: number
  vote: ArticleVoteSummary
}

export interface AuthMeResponse {
  user: ActorSnapshot | null
  oauthConfigured: boolean
  devAuthEnabled: boolean
  devPersonas: ActorSnapshot[]
  vote_weight?: VoteWeightInfo | null
}

export interface ArticleListResponse {
  items: ArticleCardDto[]
  total: number
  page?: number
  limit?: number
  hasMore: boolean
  availableTags?: string[]
  tags?: string[]
  latestSeq?: number
}

export interface ArticleDetailForEditResponse {
  article: ArticleState
  revision: RevisionRecord
  sentenceAggregates?: SentenceAggregate[]
  annotations?: AnnotationState[]
  replies?: ReplyState[]
}

export interface ChainStatusResponse {
  verification: ChainVerificationResult
  genesis: GenesisBlock
  head: HeadPointer
  commitSha: string
  repo: RepoInfoDto
  stats: {
    totalEvents: number
    totalReports: number
    totalDisputes: number
    totalArticles?: number
    totalAnnotations?: number
    totalIssues?: number
  }
  weightPolicy: { id: string; label: string }
  plannedAiProviders: ReadonlyArray<{
    provider: string
    name: string
    badge: string
    description: string
  }>
}

export interface LedgerExportResponse {
  genesis: GenesisBlock
  head: HeadPointer
  entries: LedgerEntry[]
  commitSha: string
  repo: RepoInfoDto
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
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

export const api = {
  getMe: () => apiFetch<AuthMeResponse>('/api/auth/me'),
  logout: () => apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  devLogin: (persona: Pick<ActorSnapshot, 'github_id' | 'github_login'>) =>
    apiFetch<{ user: ActorSnapshot }>('/api/auth/dev-login', {
      method: 'POST',
      body: JSON.stringify(persona),
    }),

  listArticles: (params: {
    tab?: FeedTab
    q?: string
    tag?: string
    page?: number
    limit?: number
  }) => {
    const sp = new URLSearchParams()
    if (params.tab) sp.set('tab', params.tab)
    if (params.q) sp.set('q', params.q)
    if (params.tag) sp.set('tag', params.tag)
    if (params.page) sp.set('page', String(params.page))
    if (params.limit) sp.set('limit', String(params.limit))
    const qs = sp.toString()
    return apiFetch<ArticleListResponse>(qs ? `/api/articles?${qs}` : '/api/articles')
  },

  getArticle: (articleId: string, revision?: number) => {
    const base = `/api/articles/${encodeURIComponent(articleId)}`
    const url = revision !== undefined ? `${base}?revision=${encodeURIComponent(String(revision))}` : base
    return apiFetch<ArticleDetailForEditResponse>(url)
  },

  createArticle: (payload: {
    title: string
    summary: string
    body_md: string
    tags: string[]
    cover?: ArticleCover
  }) =>
    apiFetch<{
      article?: ArticleCardDto | ArticleState
      article_id?: string
      seq: number
      event_hash: string
    }>('/api/articles', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  reviseArticle: (
    articleId: string,
    payload: {
      title?: string
      summary?: string
      body_md: string
      message: string
      sentence_carryovers?: Array<Pick<SentenceCarryover, 'from_sentence_hash' | 'to_sentence_hash'>>
    },
  ) =>
    apiFetch<{
      article?: ArticleCardDto | ArticleState
      seq: number
      event_hash: string
    }>(`/api/articles/${encodeURIComponent(articleId)}/revisions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  voteArticle: (articleId: string, stance: ArticleVoteStance) =>
    apiFetch<ArticleVoteResponse>(`/api/articles/${encodeURIComponent(articleId)}/vote`, {
      method: 'POST',
      body: JSON.stringify({ stance }),
    }),

  getChainStatus: () => apiFetch<ChainStatusResponse>('/api/chain/status'),
  exportLedger: () => apiFetch<LedgerExportResponse>('/api/ledger/export'),
  syncChain: () =>
    apiFetch<{ ok: boolean; latestSeq: number }>('/api/chain/sync', { method: 'POST' }),
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - Date.parse(iso)
  if (Number.isNaN(diffMs) || diffMs < 0) return '刚刚'
  const sec = Math.floor(diffMs / 1000)
  if (sec < 60) return '刚刚'
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min} 分钟前`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr} 小时前`
  const days = Math.floor(hr / 24)
  if (days < 30) return `${days} 天前`
  return iso.slice(0, 10)
}

export function computeVoteBarPercent(upWeight: number, downWeight: number): number | null {
  const up = Number.isFinite(upWeight) ? Math.max(0, upWeight) : 0
  const down = Number.isFinite(downWeight) ? Math.max(0, downWeight) : 0
  const total = up + down
  if (total <= 0) return null
  return Math.max(0, Math.min(100, (up / total) * 100))
}

export function buildArticleVoteAriaLabel(
  upWeight: number,
  downWeight: number,
  upCount: number,
  downCount: number,
  formatWeight: (n: number) => string,
): string {
  const up = Number.isFinite(upWeight) ? Math.max(0, upWeight) : 0
  const down = Number.isFinite(downWeight) ? Math.max(0, downWeight) : 0
  const voters = Math.max(
    0,
    (Number.isFinite(upCount) ? upCount : 0) + (Number.isFinite(downCount) ? downCount : 0),
  )
  return `加权赞同 ${formatWeight(up)}，加权反对 ${formatWeight(down)}，共 ${voters} 人投票`
}

export function formatVoteMultiplier(weight: number): string {
  if (!Number.isFinite(weight)) return '1'
  return String(Number(weight.toFixed(2)))
}

const BREAKDOWN_LABELS: ReadonlyArray<{ key: keyof VoteWeightBreakdown; label: string }> = [
  { key: 'base', label: '基础' },
  { key: 'account_age', label: '账号年龄' },
  { key: 'open_source', label: '开源' },
  { key: 'followers', label: '关注者' },
  { key: 'ai_attestations', label: 'AI 认证' },
]

export interface VoteWeightBreakdownChip {
  key: string
  label: string
  value: number
  formatted: string
}

export function buildVoteWeightBreakdownItems(
  breakdown: VoteWeightBreakdown | undefined,
): VoteWeightBreakdownChip[] {
  const src = breakdown ?? {}
  return BREAKDOWN_LABELS.map(({ key, label }) => {
    const raw = src[key]
    const value = typeof raw === 'number' && Number.isFinite(raw) ? Number(raw.toFixed(2)) : 0
    return {
      key: String(key),
      label,
      value,
      formatted: `+${value}`,
    }
  })
}

export function opacityToPercent(opacity: number): number {
  if (!Number.isFinite(opacity)) return 40
  return Math.round(opacity * 100)
}

export function percentToOpacity(percent: number): number {
  if (!Number.isFinite(percent)) return 0.4
  return Number((percent / 100).toFixed(2))
}

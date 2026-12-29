import type {
  ActorSnapshot,
  AddendumKind,
  ChainVerificationResult,
  DisputeDecision,
  DisputeReasonCode,
  DisputeState,
  EvidenceItem,
  GenesisBlock,
  HeadPointer,
  LedgerEntry,
  ReportCategory,
  ReportState,
  ReportStatus,
  VoteStance,
} from '@ireport/core'

export interface RepoInfoDto {
  mode: 'local-git' | 'github'
  owner?: string
  repo?: string
  branch: string
  repoUrl?: string
  rawBaseUrl?: string
  localPath?: string
}

export interface ReportWithDisputes extends ReportState {
  disputes: DisputeState[]
}

export interface AuthMeResponse {
  user: ActorSnapshot | null
  oauthConfigured: boolean
  devAuthEnabled: boolean
  devPersonas: ActorSnapshot[]
}

export interface ReportListResponse {
  items: ReportWithDisputes[]
  total: number
  page: number
  limit: number
  hasMore: boolean
  weightPolicy: { id: string; label: string }
  latestSeq: number
}

export interface ReportDetailResponse {
  report: ReportState
  disputes: DisputeState[]
  repo: RepoInfoDto
  weightPolicy: { id: string; label: string }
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

  listReports: (params: {
    tab?: string
    category?: string
    q?: string
    page?: number
    limit?: number
  }) => {
    const sp = new URLSearchParams()
    if (params.tab) sp.set('tab', params.tab)
    if (params.category) sp.set('category', params.category)
    if (params.q) sp.set('q', params.q)
    if (params.page) sp.set('page', String(params.page))
    if (params.limit) sp.set('limit', String(params.limit))
    return apiFetch<ReportListResponse>(`/api/reports?${sp.toString()}`)
  },

  getReport: (id: string) => apiFetch<ReportDetailResponse>(`/api/reports/${encodeURIComponent(id)}`),

  createReport: (payload: {
    subject: string
    category: ReportCategory
    title: string
    summary: string
    body_md: string
    evidence: EvidenceItem[]
  }) =>
    apiFetch<{ report: ReportState; seq: number; event_hash: string; commitUrl?: string }>(
      '/api/reports',
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  castVote: (reportId: string, payload: { stance: VoteStance; reason?: string }) =>
    apiFetch<{ report: ReportState; seq: number; event_hash: string; commitUrl?: string }>(
      `/api/reports/${encodeURIComponent(reportId)}/votes`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  addAddendum: (
    reportId: string,
    payload: { kind: AddendumKind; body_md: string; evidence: EvidenceItem[] },
  ) =>
    apiFetch<{ report: ReportState; seq: number; event_hash: string }>(
      `/api/reports/${encodeURIComponent(reportId)}/addenda`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  openDispute: (reportId: string, payload: { reason_code: DisputeReasonCode; detail: string }) =>
    apiFetch<{ dispute: DisputeState; report: ReportState; seq: number }>(
      `/api/reports/${encodeURIComponent(reportId)}/disputes`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  voteDispute: (disputeId: string, payload: { decision: DisputeDecision; reason?: string }) =>
    apiFetch<{ dispute: DisputeState; report: ReportState; seq: number }>(
      `/api/disputes/${encodeURIComponent(disputeId)}/votes`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  getChainStatus: () => apiFetch<ChainStatusResponse>('/api/chain/status'),
  exportLedger: () => apiFetch<LedgerExportResponse>('/api/ledger/export'),
  syncChain: () => apiFetch<{ ok: boolean; latestSeq: number }>('/api/chain/sync', { method: 'POST' }),
}

export const CATEGORY_LABELS: Record<ReportCategory, string> = {
  'ai-service': 'AI 服务',
  'open-source': '开源生态',
  'cloud-saas': '云与 SaaS',
  career: '职场招聘',
  security: '安全隐私',
  other: '其他极客',
}

export const STATUS_META: Record<
  ReportStatus,
  { label: string; badgeClass: string; barClass: string }
> = {
  high_confidence: {
    label: '高置信',
    badgeClass: 'bg-emerald-500/18 text-emerald-700 dark:text-emerald-300 ring-emerald-500/35',
    barClass: 'bg-gradient-to-r from-emerald-500 to-teal-400',
  },
  contested: {
    label: '争议中',
    badgeClass: 'bg-amber-500/18 text-amber-800 dark:text-amber-300 ring-amber-500/35',
    barClass: 'bg-gradient-to-r from-amber-500 to-orange-400',
  },
  low_confidence: {
    label: '偏不实',
    badgeClass: 'bg-rose-500/18 text-rose-700 dark:text-rose-300 ring-rose-500/35',
    barClass: 'bg-gradient-to-r from-rose-500 to-pink-500',
  },
  unverified: {
    label: '待验证',
    badgeClass: 'bg-sky-500/16 text-sky-700 dark:text-sky-300 ring-sky-500/30',
    barClass: 'bg-gradient-to-r from-sky-500 to-indigo-400',
  },
  collapsed: {
    label: '合议折叠',
    badgeClass: 'bg-orange-500/20 text-orange-800 dark:text-orange-300 ring-orange-500/40',
    barClass: 'bg-gradient-to-r from-orange-500 to-rose-500',
  },
  redacted: {
    label: '合规脱敏',
    badgeClass: 'bg-neutral-500/20 text-neutral-700 dark:text-neutral-300 ring-neutral-500/35',
    barClass: 'bg-neutral-400',
  },
}

export const DISPUTE_REASON_LABELS: Record<DisputeReasonCode, string> = {
  pii_doxxing: '涉嫌泄露个人隐私 (PII)',
  fabricated_evidence: '证据造假或明显误导',
  spam_ad: '垃圾广告 / 恶意灌水',
  duplicate: '重复报告',
  github_tos: '涉嫌违反 GitHub 规则',
}

export const ADDENDUM_KIND_LABELS: Record<AddendumKind, string> = {
  author_update: '原作者补充',
  community_evidence: '社区佐证',
  counter_evidence: '社区反证 / 回应',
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

import {
  diffArticleDocuments,
  resolveSentenceViewForRevision,
  type ActorSnapshot,
  type AnnotationStance,
  type ArticleVoteStance,
  type IssueState,
  type MergeRequestState,
  type ResolvedSentenceAnnotation,
  type Sentence,
} from '@ireport/core'
import {
  ArrowLeft,
  Download,
  Edit3,
  GitCompareArrows,
  GitFork,
  GitPullRequest,
  History,
  Share2,
  ShieldOff,
  Star,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { GlassButton, GlassCard, GlassTabs } from '@/components/liquid-glass'
import { toast } from '@/components/liquid-glass/glass-toast'
import { AnnotationSheet } from '@/components/reader/AnnotationSheet'
import { ArticleBody } from '@/components/reader/ArticleBody'
import { ForksTab } from '@/components/reader/ForksTab'
import { IssueBoard } from '@/components/reader/IssueBoard'
import { DiffStatsBadges } from '@/components/reader/MarkdownDiffView'
import {
  MergeRequestBoard,
  type InitialMrProposal,
} from '@/components/reader/MergeRequestBoard'
import { RevisionHistoryTab } from '@/components/reader/RevisionHistoryTab'
import { ThreadDrawer } from '@/components/reader/ThreadDrawer'
import {
  articleApi,
  formatPreciseWeight,
  formatRelativeTime,
  getArticleRawUrl,
  type ArticleDetailResponse,
  type VoteWeightInfo,
} from '@/lib/article-api'
import { getConfidenceBackdrop } from '@/lib/confidence-color'

export type ArticleReaderTab = 'article' | 'mrs' | 'issues' | 'discussions' | 'history' | 'forks'

export interface ArticlePageProps {
  articleId: string
  initialTab?: ArticleReaderTab
  currentUser: ActorSnapshot | null
  initialMrProposal?: InitialMrProposal | null
  onConsumeMrProposal?: () => void
  onProposeMrToUpstream?: (targetArticleId: string, proposal: InitialMrProposal) => void
  onBack: () => void
  onNeedLogin: () => void
  onLedgerChanged: () => void
  onOpenArticle: (articleId: string, tab?: ArticleReaderTab) => void
  onEditArticle?: (articleId: string) => void
}

function parseRevisionFromHash(): number | undefined {
  if (typeof window === 'undefined') return undefined
  const qIdx = window.location.hash.indexOf('?')
  if (qIdx === -1) return undefined
  const params = new URLSearchParams(window.location.hash.slice(qIdx + 1))
  const raw = params.get('revision')
  if (!raw) return undefined
  const num = Number(raw)
  return Number.isInteger(num) && num > 0 ? num : undefined
}

export function ArticlePage({
  articleId,
  initialTab = 'article',
  currentUser,
  initialMrProposal = null,
  onConsumeMrProposal,
  onProposeMrToUpstream,
  onBack,
  onNeedLogin,
  onLedgerChanged,
  onOpenArticle,
  onEditArticle,
}: ArticlePageProps) {
  const [activeTab, setActiveTab] = useState<ArticleReaderTab>(initialTab)
  const [selectedRevisionSeq, setSelectedRevisionSeq] = useState<number | undefined>(() =>
    parseRevisionFromHash(),
  )

  const [detail, setDetail] = useState<ArticleDetailResponse | null>(null)
  const [issues, setIssues] = useState<IssueState[]>([])
  const [mergeRequests, setMergeRequests] = useState<MergeRequestState[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [starBusy, setStarBusy] = useState(false)
  const [forkBusy, setForkBusy] = useState(false)
  const [voteBusy, setVoteBusy] = useState(false)
  const [authorAvatarBroken, setAuthorAvatarBroken] = useState(false)
  const [viewerVoteWeight, setViewerVoteWeight] = useState<VoteWeightInfo | null>(null)

  // Floating Diff history toggle & base revision comparison state
  const [showDiff, setShowDiff] = useState(false)
  const [diffBaseSeq, setDiffBaseSeq] = useState<number | undefined>(undefined)

  // MR auto-open composer flag when clicking "提 MR"
  const [autoOpenMrCreate, setAutoOpenMrCreate] = useState(false)

  // Sentence annotation composer state
  const [annotateTarget, setAnnotateTarget] = useState<{
    sentence: Sentence
    stance: AnnotationStance
  } | null>(null)

  // Thread drawer state (normal current sentence OR struck-through historical sentence)
  const [threadTarget, setThreadTarget] = useState<{
    sentence: Sentence
    historical?: { revisionSeq: number; revisionLabel?: string }
  } | null>(null)

  const currentUserId = currentUser?.github_id ?? null

  // Reset per-article local state when navigating to a different article
  useEffect(() => {
    setSelectedRevisionSeq(parseRevisionFromHash())
    setAnnotateTarget(null)
    setThreadTarget(null)
    setShowDiff(false)
    setDiffBaseSeq(undefined)
    setAutoOpenMrCreate(false)
    setAuthorAvatarBroken(false)
    setLoading(true)
  }, [articleId])

  // Sync active tab when router passes a new initialTab
  useEffect(() => {
    setActiveTab(initialTab)
  }, [initialTab])

  const loadAll = useCallback(async () => {
    setError(null)
    try {
      const [articleRes, issueList, mrList] = await Promise.all([
        articleApi.getArticle(articleId, selectedRevisionSeq),
        articleApi.listIssues(articleId),
        articleApi.listMergeRequests(articleId),
      ])
      setDetail(articleRes)
      setIssues(issueList)
      setMergeRequests(mrList)
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载文章失败')
    } finally {
      setLoading(false)
    }
  }, [articleId, selectedRevisionSeq, currentUserId])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  // Load viewer's real-time vote weight from /api/auth/me when signed in
  useEffect(() => {
    if (currentUserId === null) {
      setViewerVoteWeight(null)
      return
    }
    let cancelled = false
    void articleApi
      .getViewerVoteWeight()
      .then((vw) => {
        if (!cancelled) setViewerVoteWeight(vw)
      })
      .catch(() => {
        if (!cancelled) setViewerVoteWeight(null)
      })
    return () => {
      cancelled = true
    }
  }, [currentUserId])

  const handleTabChange = (nextTab: ArticleReaderTab) => {
    setActiveTab(nextTab)
    const nextHash =
      nextTab === 'article'
        ? `#/a/${encodeURIComponent(articleId)}`
        : `#/a/${encodeURIComponent(articleId)}/${nextTab}`
    if (typeof window !== 'undefined' && window.location.hash !== nextHash) {
      window.history.replaceState(null, '', nextHash)
    }
  }

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      toast.success('已复制文章链接')
    } catch {
      toast.error('剪贴板复制失败')
    }
  }

  const handleToggleStar = async () => {
    if (!detail) return
    if (!currentUser) {
      onNeedLogin()
      return
    }
    const currentlyStarred = detail.article.starredBy.includes(currentUser.github_id)
    setStarBusy(true)
    try {
      const res = await articleApi.toggleStar(detail.article.article_id, !currentlyStarred)
      toast.success(`${!currentlyStarred ? '已 Star 文章' : '已取消 Star'} · 区块 #${res.seq}`)
      onLedgerChanged()
      await loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Star 操作失败')
    } finally {
      setStarBusy(false)
    }
  }

  const handleVote = async (clicked: 'up' | 'down') => {
    if (!detail) return
    if (!currentUser) {
      onNeedLogin()
      return
    }
    if (currentUser.github_id === detail.article.author.github_id) {
      toast.error('不能给自己的文章投票')
      return
    }
    const currentVote =
      detail.viewer_vote !== undefined
        ? detail.viewer_vote
        : detail.article.votesByUser?.[currentUser.github_id]?.stance ?? null
    const nextStance: ArticleVoteStance = currentVote === clicked ? 'none' : clicked
    setVoteBusy(true)
    try {
      const res = await articleApi.voteArticle(detail.article.article_id, nextStance)
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              vote_up_weight: res.vote.vote_up_weight,
              vote_down_weight: res.vote.vote_down_weight,
              vote_up_count: res.vote.vote_up_count,
              vote_down_count: res.vote.vote_down_count,
              vote_score: res.vote.vote_score,
              viewer_vote: res.vote.viewer_vote,
              article: {
                ...prev.article,
                vote_up_weight: res.vote.vote_up_weight,
                vote_down_weight: res.vote.vote_down_weight,
                vote_up_count: res.vote.vote_up_count,
                vote_down_count: res.vote.vote_down_count,
                vote_score: res.vote.vote_score,
              },
            }
          : prev,
      )
      const label =
        nextStance === 'up'
          ? '👍 已赞同本文'
          : nextStance === 'down'
            ? '👎 已反对本文'
            : '已撤回投票'
      toast.success(`${label} · 区块 #${res.seq}`)
      onLedgerChanged()
      void loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '投票失败')
    } finally {
      setVoteBusy(false)
    }
  }

  const handleFork = async () => {
    if (!detail) return
    if (!currentUser) {
      onNeedLogin()
      return
    }
    setForkBusy(true)
    try {
      const res = await articleApi.forkArticle(detail.article.article_id)
      toast.success(`Fork 成功 · 区块 #${res.seq}`)
      onLedgerChanged()
      onOpenArticle(res.article_id, 'article')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Fork 失败')
    } finally {
      setForkBusy(false)
    }
  }

  const handleEdit = () => {
    if (!detail) return
    if (onEditArticle) {
      onEditArticle(detail.article.article_id)
      return
    }
    window.location.hash = `#/write?edit=${encodeURIComponent(detail.article.article_id)}`
  }

  const handleSelectRevision = (revSeq: number) => {
    const nextRev = revSeq === detail?.article.latest_revision_seq ? undefined : revSeq
    setSelectedRevisionSeq(nextRev)
    setDiffBaseSeq(undefined)
    setActiveTab('article')
    const nextHash =
      nextRev !== undefined
        ? `#/a/${encodeURIComponent(articleId)}?revision=${nextRev}`
        : `#/a/${encodeURIComponent(articleId)}`
    if (typeof window !== 'undefined' && window.location.hash !== nextHash) {
      window.history.replaceState(null, '', nextHash)
    }
  }

  const handleInspectDiff = (targetRevSeq: number, baseRevSeq: number) => {
    const nextRev = targetRevSeq === detail?.article.latest_revision_seq ? undefined : targetRevSeq
    setSelectedRevisionSeq(nextRev)
    setDiffBaseSeq(baseRevSeq)
    setShowDiff(true)
    setActiveTab('article')
    const nextHash =
      nextRev !== undefined
        ? `#/a/${encodeURIComponent(articleId)}?revision=${nextRev}`
        : `#/a/${encodeURIComponent(articleId)}`
    if (typeof window !== 'undefined' && window.location.hash !== nextHash) {
      window.history.replaceState(null, '', nextHash)
    }
  }

  const handleOpenCreateMr = () => {
    if (!currentUser) {
      onNeedLogin()
      return
    }
    setAutoOpenMrCreate(true)
    handleTabChange('mrs')
  }

  const issueCount = useMemo(
    () => issues.filter((item) => item.kind === 'issue').length,
    [issues],
  )
  const discussionCount = useMemo(
    () => issues.filter((item) => item.kind === 'discussion').length,
    [issues],
  )
  const openMrCount = useMemo(
    () => mergeRequests.filter((m) => m.status === 'open').length,
    [mergeRequests],
  )

  // Revision-scoped sentence view: prevents un-carried-over old comments from pointing to edited sentences
  // while transparently linking explicit author-approved carryovers!
  const sentenceView = useMemo(() => {
    if (!detail) return null
    return resolveSentenceViewForRevision(
      detail.article,
      detail.revision.seq,
      detail.annotations,
      detail.replies,
    )
  }, [detail])

  const effectiveAggregatesList = useMemo(
    () => (sentenceView ? Object.values(sentenceView.effectiveAggregatesByHash) : []),
    [sentenceView],
  )

  // Compute eligible earlier revisions for Diff comparison
  const earlierRevisions = useMemo(() => {
    if (!detail) return []
    const idx = detail.article.revisions.findIndex((r) => r.seq === detail.revision.seq)
    if (idx <= 0) return []
    return detail.article.revisions.slice(0, idx)
  }, [detail])

  const compareBaseRevision = useMemo(() => {
    if (earlierRevisions.length === 0) return null
    if (diffBaseSeq !== undefined) {
      const explicit = earlierRevisions.find((r) => r.seq === diffBaseSeq)
      if (explicit) return explicit
    }
    // Default: immediately preceding revision
    return earlierRevisions[earlierRevisions.length - 1]
  }, [earlierRevisions, diffBaseSeq])

  const currentDiffSummary = useMemo(() => {
    if (!showDiff || !compareBaseRevision || !detail) return null
    return diffArticleDocuments(compareBaseRevision.body_md, detail.revision.body_md)
  }, [showDiff, compareBaseRevision, detail])

  const threadAggregate = useMemo(() => {
    if (!threadTarget || !sentenceView) return undefined
    if (threadTarget.historical) {
      return sentenceView.directAggregatesByHash[threadTarget.sentence.hash]
    }
    return sentenceView.effectiveAggregatesByHash[threadTarget.sentence.hash]
  }, [threadTarget, sentenceView])

  const threadResolvedAnnotations = useMemo<ResolvedSentenceAnnotation[] | undefined>(() => {
    if (!threadTarget || !detail || !sentenceView) return undefined
    if (threadTarget.historical) {
      return detail.annotations
        .filter((a) => a.sentence_hash === threadTarget.sentence.hash)
        .slice()
        .sort((a, b) => a.seq - b.seq)
        .map((a) => ({ ...a, carriedOver: false }))
    }
    return sentenceView.annotationsByEffectiveHash[threadTarget.sentence.hash] ?? []
  }, [threadTarget, detail, sentenceView])

  if (loading && (!detail || detail.article.article_id !== articleId)) {
    return (
      <GlassCard className="rounded-[26px] p-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
        正在从链上账本加载文章…
      </GlassCard>
    )
  }

  if (error || !detail) {
    return (
      <GlassCard surface="frosted" adaptive={false} className="space-y-3 rounded-[26px] p-6 text-center">
        <p className="text-sm text-rose-600 dark:text-rose-400">{error ?? '文章不存在'}</p>
        <GlassButton size="sm" onClick={onBack} aria-label="返回首页">
          返回首页
        </GlassButton>
      </GlassCard>
    )
  }

  const { article, revision, annotations, replies, forks, source } = detail
  const isAuthor = currentUser !== null && currentUser.github_id === article.author.github_id
  const isStarred =
    currentUser !== null && article.starredBy.includes(currentUser.github_id)
  const isHistoricalRevision = revision.seq !== article.latest_revision_seq
  const rawUrl = getArticleRawUrl(article.article_id, revision.seq)
  const latestRevisionRecord =
    article.revisions.find((r) => r.seq === article.latest_revision_seq) ??
    article.revisions[article.revisions.length - 1] ??
    revision
  const activeRevisionNumber =
    Math.max(1, article.revisions.findIndex((r) => r.seq === revision.seq) + 1)
  const compareBaseNumber = compareBaseRevision
    ? Math.max(1, article.revisions.findIndex((r) => r.seq === compareBaseRevision.seq) + 1)
    : null
  const hasEditHistory = article.revisions.length > 1

  const voteUpWeight = detail.vote_up_weight ?? article.vote_up_weight ?? 0
  const voteDownWeight = detail.vote_down_weight ?? article.vote_down_weight ?? 0
  const voteUpCount = detail.vote_up_count ?? article.vote_up_count ?? 0
  const voteDownCount = detail.vote_down_count ?? article.vote_down_count ?? 0
  const voteScore = detail.vote_score ?? article.vote_score ?? voteUpWeight - voteDownWeight
  const viewerVote: 'up' | 'down' | null =
    detail.viewer_vote !== undefined
      ? detail.viewer_vote
      : currentUser
        ? article.votesByUser?.[currentUser.github_id]?.stance ?? null
        : null
  const totalVoters = voteUpCount + voteDownCount
  const totalVoteWeight = voteUpWeight + voteDownWeight
  const upPct = totalVoteWeight > 0 ? (voteUpWeight / totalVoteWeight) * 100 : 0
  const headerConfidence = getConfidenceBackdrop(voteUpWeight, voteDownWeight)
  const headerFallbackStyle = {
    '--glass-card-tint': '76%',
    '--glass-card-tint-dark': '58%',
  } as CSSProperties

  const tabOptions: Array<{ value: ArticleReaderTab; label: string; 'aria-label': string }> = [
    { value: 'article', label: '文章', 'aria-label': '查看文章正文' },
    {
      value: 'mrs',
      label: openMrCount > 0 ? `MR(${openMrCount})` : `MR(${mergeRequests.length})`,
      'aria-label': `Merge Requests (${mergeRequests.length})`,
    },
    { value: 'issues', label: `Issues(${issueCount})`, 'aria-label': `Issues (${issueCount})` },
    {
      value: 'discussions',
      label: `讨论(${discussionCount})`,
      'aria-label': `讨论 (${discussionCount})`,
    },
    {
      value: 'history',
      label: `历史(${article.revisions.length})`,
      'aria-label': `修订历史 (${article.revisions.length})`,
    },
    { value: 'forks', label: 'Forks', 'aria-label': `Forks (${article.fork_ids.length})` },
  ]

  return (
    <div className="min-w-0 space-y-3.5">
      {/* Top compact navigation bar */}
      <div className="flex items-center justify-between gap-2">
        <GlassButton size="sm" onClick={onBack} aria-label="返回文章列表">
          <ArrowLeft className="size-3.5" />
          <span>返回</span>
        </GlassButton>

        <div className="flex items-center gap-1.5">
          <GlassButton
            size="sm"
            onClick={() => void handleCopyLink()}
            aria-label="复制文章链接"
            className="px-3"
          >
            <Share2 className="size-3.5" />
          </GlassButton>
          {isAuthor && (
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-sky-600 text-white"
              onClick={handleEdit}
              aria-label="编辑文章"
            >
              <Edit3 className="size-3.5" />
              <span>编辑</span>
            </GlassButton>
          )}
        </div>
      </div>

      {/* GitHub-repo-style Header Card with Liquid Glass backside confidence tint */}
      <div className="relative rounded-[26px]">
        <div
          aria-hidden
          data-confidence-backdrop="true"
          data-confidence-level={headerConfidence.level}
          data-confidence-hue={headerConfidence.hue ?? 'neutral'}
          className="sudo-confidence-backdrop pointer-events-none absolute inset-0 rounded-[26px]"
          style={headerConfidence.style}
        />
        <GlassCard
          surface="frosted"
          tintAmount={0.5}
          adaptive={false}
          style={headerFallbackStyle}
          className="space-y-3 rounded-[26px] p-4"
        >
        <div className="space-y-1.5">
          {/* @author / title breadcrumb */}
          <div className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-200">
            {!authorAvatarBroken && article.author.avatar_url ? (
              <img
                src={article.author.avatar_url}
                alt={`@${article.author.github_login}`}
                onError={() => setAuthorAvatarBroken(true)}
                className="size-5 shrink-0 rounded-full object-cover ring-1 ring-black/10 dark:ring-white/15"
              />
            ) : (
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-sky-500/20 font-mono text-[10px] font-bold text-sky-700 dark:text-sky-300">
                {article.author.github_login.slice(0, 1).toUpperCase()}
              </span>
            )}
            <span className="truncate font-mono font-semibold text-neutral-900 dark:text-white">
              @{article.author.github_login}
            </span>
            <span className="text-neutral-500 dark:text-neutral-300">/</span>
            <span className="shrink-0 font-mono text-[11px] text-neutral-600 dark:text-neutral-200/85">
              {article.article_id}
            </span>
          </div>

          <h1 className="text-lg leading-snug font-extrabold break-words text-neutral-950 dark:text-white">
            {revision.title || article.title}
          </h1>

          {/* forked-from link + Contribute MR upstream button */}
          {article.forked_from && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onOpenArticle(article.forked_from!.article_id, 'article')}
                aria-label={`查看上游源文章 ${source?.title ?? article.forked_from.article_id}`}
                className="inline-flex max-w-full cursor-pointer items-center gap-1 rounded-full bg-black/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-sky-700 transition hover:bg-sky-500/12 dark:bg-white/[0.08] dark:text-sky-300"
              >
                <GitFork className="size-3 shrink-0" />
                <span className="truncate">
                  forked from{' '}
                  {source
                    ? `@${source.author.github_login} / ${source.title}`
                    : article.forked_from.article_id}
                </span>
              </button>

              {onProposeMrToUpstream && (
                <button
                  type="button"
                  onClick={() => {
                    if (!currentUser) {
                      onNeedLogin()
                      return
                    }
                    onProposeMrToUpstream(article.forked_from!.article_id, {
                      sourceForkId: article.article_id,
                      title: `来自 @${article.author.github_login} Fork 的修改建议`,
                      description: `基于 Fork ${article.article_id} 提交的合并请求。`,
                      proposedTitle: revision.title || article.title,
                      proposedSummary: revision.summary || article.summary,
                      proposedBodyMd: revision.body_md,
                    })
                  }}
                  aria-label="将此 Fork 修改向上游提 MR"
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-emerald-500/16 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 transition hover:bg-emerald-500/24 dark:bg-emerald-500/20 dark:text-emerald-200"
                >
                  <GitPullRequest className="size-3 shrink-0" />
                  <span>向上游提 MR</span>
                </button>
              )}
            </div>
          )}

          {(revision.summary || article.summary) && (
            <p className="text-xs leading-relaxed break-words text-neutral-600 dark:text-neutral-300">
              {revision.summary || article.summary}
            </p>
          )}
        </div>

        {/* Tags & metadata */}
        <div className="flex flex-wrap items-center gap-1.5">
          {article.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full bg-sky-500/12 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-sky-800 dark:bg-sky-400/15 dark:text-sky-300"
            >
              #{tag}
            </span>
          ))}
          <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
            更新于 {formatRelativeTime(article.updated_at)} · {article.annotation_count} 批注 ·{' '}
            {article.reply_count} 回复
          </span>
        </div>

        {/* GitHub-style repo actions: Star / Fork / Propose MR / Download .md */}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <GlassButton
            size="sm"
            disabled={starBusy}
            onClick={() => void handleToggleStar()}
            aria-label={isStarred ? '取消 Star' : 'Star 文章'}
            aria-pressed={isStarred}
            className={`px-3 ${
              isStarred ? 'text-amber-600 dark:text-amber-300' : ''
            }`}
          >
            <Star
              className={`size-3.5 ${isStarred ? 'fill-amber-500 text-amber-500' : ''}`}
            />
            <span>{isStarred ? 'Starred' : 'Star'}</span>
            <span className="font-mono text-[11px] opacity-80">{article.star_count}</span>
          </GlassButton>

          <GlassButton
            size="sm"
            disabled={forkBusy}
            onClick={() => void handleFork()}
            aria-label="Fork 文章"
            className="px-3"
          >
            <GitFork className="size-3.5" />
            <span>{forkBusy ? 'Fork中…' : 'Fork'}</span>
            <span className="font-mono text-[11px] opacity-80">{article.fork_ids.length}</span>
          </GlassButton>

          {article.status !== 'redacted' && (
            <GlassButton
              size="sm"
              onClick={handleOpenCreateMr}
              aria-label="向作者提交合并请求 MR"
              className="px-3"
            >
              <GitPullRequest className="size-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>提 MR</span>
              {openMrCount > 0 && (
                <span className="font-mono text-[11px] opacity-80">{openMrCount}</span>
              )}
            </GlassButton>
          )}

          <GlassButton asChild size="sm" className="px-3">
            <a href={rawUrl} download aria-label="下载 Markdown 源码 (.md)">
              <Download className="size-3.5" />
              <span>.md</span>
            </a>
          </GlassButton>
        </div>

        {/* Weighted Article Voting Bar (high-contrast surface so metrics stay sharp over red/terminal-green glass) */}
        <div
          data-article-vote-bar="true"
          className="space-y-2 rounded-2xl border border-black/10 bg-white/75 p-3 dark:border-white/14 dark:bg-black/45"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={voteBusy || isAuthor || article.status === 'redacted'}
                onClick={() => void handleVote('up')}
                aria-label={
                  isAuthor
                    ? '不能给自己的文章投票'
                    : viewerVote === 'up'
                      ? `撤回赞同投票（当前加权赞同 ${formatPreciseWeight(voteUpWeight)}）`
                      : `赞同文章（当前加权赞同 ${formatPreciseWeight(voteUpWeight)}）`
                }
                aria-pressed={viewerVote === 'up'}
                data-vote-action="up"
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-45 ${
                  viewerVote === 'up'
                    ? 'border-emerald-500/70 bg-emerald-600 text-white shadow-xs'
                    : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-300'
                }`}
              >
                <ThumbsUp
                  className={`size-3.5 ${viewerVote === 'up' ? 'fill-current' : ''}`}
                />
                <span>赞同</span>
                <span data-vote-up-weight={voteUpWeight} className="font-mono text-[11.5px]">
                  {formatPreciseWeight(voteUpWeight)}
                </span>
              </button>

              <button
                type="button"
                disabled={voteBusy || isAuthor || article.status === 'redacted'}
                onClick={() => void handleVote('down')}
                aria-label={
                  isAuthor
                    ? '不能给自己的文章投票'
                    : viewerVote === 'down'
                      ? `撤回反对投票（当前加权反对 ${formatPreciseWeight(voteDownWeight)}）`
                      : `反对文章（当前加权反对 ${formatPreciseWeight(voteDownWeight)}）`
                }
                aria-pressed={viewerVote === 'down'}
                data-vote-action="down"
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-45 ${
                  viewerVote === 'down'
                    ? 'border-rose-500/70 bg-rose-600 text-white shadow-xs'
                    : 'border-rose-500/25 bg-rose-500/10 text-rose-700 hover:bg-rose-500/20 dark:border-rose-400/30 dark:bg-rose-500/15 dark:text-rose-300'
                }`}
              >
                <ThumbsDown
                  className={`size-3.5 ${viewerVote === 'down' ? 'fill-current' : ''}`}
                />
                <span>反对</span>
                <span data-vote-down-weight={voteDownWeight} className="font-mono text-[11.5px]">
                  {formatPreciseWeight(voteDownWeight)}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 text-[11px] font-medium text-neutral-700 dark:text-neutral-200">
              <span
                data-vote-score={voteScore}
                className={`font-mono font-bold ${
                  voteScore > 0
                    ? 'text-emerald-700 dark:text-[#00e676]'
                    : voteScore < 0
                      ? 'text-rose-600 dark:text-rose-300'
                      : 'text-neutral-600 dark:text-neutral-300'
                }`}
              >
                净分{' '}
                {voteScore > 0
                  ? `+${formatPreciseWeight(voteScore)}`
                  : formatPreciseWeight(voteScore)}
              </span>
              <span className="text-neutral-400">·</span>
              <span data-vote-count={totalVoters}>{totalVoters} 人</span>
            </div>
          </div>

          {/* Weighted ratio bar */}
          <div
            role="img"
            aria-label={`加权赞同 ${formatPreciseWeight(voteUpWeight)}，加权反对 ${formatPreciseWeight(voteDownWeight)}，共 ${totalVoters} 人投票`}
            className="flex h-1.5 w-full overflow-hidden rounded-full bg-neutral-300/70 dark:bg-white/12"
          >
            {totalVoteWeight > 0 && (
              <>
                <div
                  className="h-full bg-[#00c853] transition-all duration-300 dark:bg-[#00e676]"
                  style={{ width: `${upPct.toFixed(2)}%` }}
                />
                <div
                  className="h-full bg-rose-500 transition-all duration-300"
                  style={{ width: `${(100 - upPct).toFixed(2)}%` }}
                />
              </>
            )}
          </div>

          {/* Self-vote hint & viewer vote weight */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
            {isAuthor ? (
              <span className="font-medium text-amber-700 dark:text-amber-300">
                不能给自己的文章投票
              </span>
            ) : viewerVote ? (
              <span className="text-neutral-500 dark:text-neutral-400">
                已投{viewerVote === 'up' ? '赞同' : '反对'} · 再次点击可撤回
              </span>
            ) : (
              <span className="text-neutral-500 dark:text-neutral-400">
                {currentUser ? '声誉加权投票，可随时改票或撤回' : '登录后参与声誉加权投票'}
              </span>
            )}

            {currentUser && viewerVoteWeight && (
              <span
                data-viewer-vote-weight={viewerVoteWeight.weight}
                className="inline-flex items-center gap-1 rounded-full bg-amber-500/14 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-amber-800 dark:bg-amber-400/18 dark:text-amber-200"
              >
                你的票权 ×{formatPreciseWeight(viewerVoteWeight.weight)}
              </span>
            )}
          </div>
        </div>
      </GlassCard>
      </div>

      {/* Redacted transparent notice */}
      {article.status === 'redacted' && (
        <GlassCard surface="frosted" adaptive={false} className="rounded-[22px] p-3.5">
          <div className="flex items-start gap-2 text-xs text-neutral-700 dark:text-neutral-200">
            <ShieldOff className="mt-0.5 size-4 shrink-0 text-neutral-500" />
            <div className="min-w-0 space-y-0.5">
              <p className="font-semibold">
                本文已完成双层透明合规脱敏（存根区块 #{article.tombstone?.tombstone_seq}）
              </p>
              {article.tombstone?.public_note && (
                <p className="opacity-80">{article.tombstone.public_note}</p>
              )}
            </div>
          </div>
        </GlassCard>
      )}

      {/* Tabs: 文章 | Issues(n) | 讨论(n) | 历史 | Forks */}
      <div className="max-w-full overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <GlassTabs
          aria-label="文章导航标签"
          size="sm"
          value={activeTab}
          onValueChange={handleTabChange}
          options={tabOptions}
          className="min-w-max"
        />
      </div>

      {/* Tab panels — lightweight native glass shell for long Markdown body (avoids multi-million-pixel WebGL canvas lag) */}
      {activeTab === 'article' && (
        <div className="space-y-3 rounded-[26px] border border-white/60 bg-white/82 p-4 shadow-[0_14px_34px_rgba(0,0,0,0.06)] backdrop-blur-md sm:p-5 dark:border-white/15 dark:bg-neutral-900/78">
          {isHistoricalRevision && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/12 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
              <div className="flex min-w-0 items-center gap-1.5">
                <History className="size-3.5 shrink-0" />
                <span className="truncate">
                  正在查看历史修订 v{activeRevisionNumber} · #{revision.seq}（{revision.message || '历史快照'}）
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleSelectRevision(article.latest_revision_seq)}
                aria-label="返回最新修订版本"
                className="shrink-0 cursor-pointer rounded-full bg-amber-600 px-2.5 py-0.5 text-[11px] font-semibold text-white transition hover:bg-amber-500"
              >
                返回最新
              </button>
            </div>
          )}

          {/* Inline Edit History Diff Comparison Strip (visible when floating Diff toggle is ON) */}
          {showDiff && (
            <div
              data-diff-banner="true"
              className="space-y-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.08] p-3 text-xs dark:border-emerald-400/28 dark:bg-emerald-500/[0.1]"
            >
              {compareBaseRevision && compareBaseNumber !== null ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-semibold text-emerald-950 dark:text-emerald-100">
                      <GitCompareArrows className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>
                        编辑历史 Diff：v{compareBaseNumber} → v{activeRevisionNumber}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowDiff(false)}
                      className="cursor-pointer rounded-full bg-black/[0.07] px-2 py-0.5 text-[10.5px] font-semibold text-neutral-700 hover:bg-black/[0.12] dark:bg-white/[0.12] dark:text-neutral-200"
                    >
                      关闭 Diff
                    </button>
                  </div>

                  {earlierRevisions.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10.5px] text-neutral-600 dark:text-neutral-300">
                        对比基线：
                      </span>
                      {earlierRevisions.map((rev, idx) => {
                        const selected = rev.seq === compareBaseRevision.seq
                        return (
                          <button
                            key={rev.seq}
                            type="button"
                            onClick={() => setDiffBaseSeq(rev.seq)}
                            className={`cursor-pointer rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold transition ${
                              selected
                                ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                                : 'bg-white/75 text-neutral-700 hover:bg-white dark:bg-white/[0.1] dark:text-neutral-200'
                            }`}
                          >
                            v{idx + 1}
                          </button>
                        )
                      })}
                    </div>
                  )}

                  {currentDiffSummary && <DiffStatsBadges diff={currentDiffSummary} />}

                  <p className="text-[10.5px] leading-relaxed text-neutral-600 dark:text-neutral-300">
                    <span className="mr-2 rounded bg-rose-500/18 px-1 text-rose-800 line-through dark:text-rose-200">
                      红色划线 = 编辑前原句
                    </span>
                    <span className="rounded bg-emerald-500/20 px-1 text-emerald-900 dark:text-emerald-200">
                      绿色高亮 = 新增/更新内容
                    </span>
                    <span className="ml-1.5">· 点击原句角标可查看修改前的历史评议</span>
                  </p>
                </>
              ) : (
                <div className="flex items-center justify-between gap-2 text-neutral-700 dark:text-neutral-200">
                  <span>当前为初版（v1），没有更早的版本可供 Diff 对比。</span>
                  <button
                    type="button"
                    onClick={() => setShowDiff(false)}
                    className="cursor-pointer rounded-full bg-black/[0.07] px-2 py-0.5 text-[10.5px] font-semibold dark:bg-white/[0.12]"
                  >
                    收起
                  </button>
                </div>
              )}
            </div>
          )}

          <p className="rounded-xl bg-black/[0.03] px-3 py-1.5 text-[11px] text-neutral-500 dark:bg-white/[0.04] dark:text-neutral-400">
            轻点或划选任意句子即可 👍 赞同 / 👎 反对；点击高亮句或句末数字角标查看完整评议与楼中楼。
          </p>

          <ArticleBody
            markdown={revision.body_md}
            revisionSeq={revision.seq}
            sentenceAggregates={effectiveAggregatesList}
            annotations={annotations}
            showDiff={showDiff && Boolean(compareBaseRevision)}
            compareBaseMarkdown={compareBaseRevision?.body_md}
            compareBaseRevisionSeq={compareBaseRevision?.seq}
            directAggregatesByHash={sentenceView?.directAggregatesByHash}
            annotationsByEffectiveHash={sentenceView?.annotationsByEffectiveHash}
            carriedOverTargets={sentenceView?.carriedOverTargets}
            onStartAnnotate={(sentence, stance) => setAnnotateTarget({ sentence, stance })}
            onOpenThread={(sentence) => setThreadTarget({ sentence })}
            onOpenHistoricalThread={(sentence, originSeq) => {
              const revIdx = article.revisions.findIndex((r) => r.seq === originSeq)
              const label =
                revIdx >= 0 ? `v${revIdx + 1} · 区块 #${originSeq}` : `区块 #${originSeq}`
              setThreadTarget({
                sentence,
                historical: { revisionSeq: originSeq, revisionLabel: label },
              })
            }}
          />
        </div>
      )}

      {activeTab === 'mrs' && (
        <MergeRequestBoard
          article={article}
          latestRevision={latestRevisionRecord}
          mergeRequests={mergeRequests}
          effectiveAggregatesByHash={sentenceView?.effectiveAggregatesByHash ?? {}}
          currentUser={currentUser}
          autoOpenCreate={autoOpenMrCreate}
          initialProposal={initialMrProposal}
          onConsumeInitialCreate={() => {
            setAutoOpenMrCreate(false)
            onConsumeMrProposal?.()
          }}
          onNeedLogin={onNeedLogin}
          onMutated={async () => {
            onLedgerChanged()
            await loadAll()
          }}
          onMergedToArticle={(newRevSeq) => {
            const prevSeq = latestRevisionRecord.seq
            setSelectedRevisionSeq(undefined)
            setDiffBaseSeq(prevSeq !== newRevSeq ? prevSeq : undefined)
            setShowDiff(true)
            handleTabChange('article')
          }}
        />
      )}

      {activeTab === 'issues' && (
        <IssueBoard
          articleId={article.article_id}
          articleAuthorId={article.author.github_id}
          kind="issue"
          issues={issues}
          currentUser={currentUser}
          onNeedLogin={onNeedLogin}
          onMutated={async () => {
            onLedgerChanged()
            await loadAll()
          }}
        />
      )}

      {activeTab === 'discussions' && (
        <IssueBoard
          articleId={article.article_id}
          articleAuthorId={article.author.github_id}
          kind="discussion"
          issues={issues}
          currentUser={currentUser}
          onNeedLogin={onNeedLogin}
          onMutated={async () => {
            onLedgerChanged()
            await loadAll()
          }}
        />
      )}

      {activeTab === 'history' && (
        <RevisionHistoryTab
          article={article}
          activeRevision={revision}
          onSelectRevision={handleSelectRevision}
          onInspectDiff={handleInspectDiff}
        />
      )}

      {activeTab === 'forks' && (
        <ForksTab
          source={source}
          forks={forks}
          forking={forkBusy}
          onOpenArticle={(id) => onOpenArticle(id, 'article')}
          onFork={() => void handleFork()}
        />
      )}

      {/* Floating Edit History Diff Toggle Pill (visible when reading article, marked data-glass-skip for smooth scroll) */}
      {activeTab === 'article' && threadTarget === null && annotateTarget === null && (
        <div
          data-glass-skip=""
          className="pointer-events-none fixed right-3 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-30 flex justify-end sm:right-[max(1rem,calc(50%-220px))]"
        >
          <button
            type="button"
            data-floating-diff-toggle="true"
            aria-pressed={showDiff}
            aria-label={showDiff ? '关闭编辑历史 Diff 显示' : '开启编辑历史 Diff 显示'}
            onClick={() => {
              if (!hasEditHistory) {
                toast.info('本文目前仅初版（v1），作者编辑或合并 MR 后可在此开关查看 GitHub 风格 Diff')
                return
              }
              if (earlierRevisions.length === 0) {
                toast.info('你正在查看初版 v1，切回更新版本后可对比修改 Diff')
                return
              }
              setShowDiff((prev) => !prev)
            }}
            className={`pointer-events-auto inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold shadow-lg backdrop-blur-xl transition active:scale-95 ${
              showDiff
                ? 'border-emerald-400/60 bg-emerald-600/92 text-white shadow-emerald-600/25'
                : hasEditHistory
                  ? 'border-white/60 bg-white/88 text-neutral-900 ring-1 ring-black/10 hover:bg-white dark:border-white/18 dark:bg-neutral-900/88 dark:text-white dark:ring-white/12'
                  : 'border-white/50 bg-white/75 text-neutral-500 ring-1 ring-black/8 dark:border-white/14 dark:bg-neutral-900/75 dark:text-neutral-400'
            }`}
          >
            <GitCompareArrows className="size-3.5 shrink-0" />
            <span>{showDiff ? 'Diff 开' : '编辑历史'}</span>
            <span
              className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-none ${
                showDiff
                  ? 'bg-white/22 text-white'
                  : 'bg-black/[0.07] text-neutral-700 dark:bg-white/[0.12] dark:text-neutral-200'
              }`}
            >
              v{activeRevisionNumber}
            </span>
          </button>
        </div>
      )}

      {/* Sentence Annotation Bottom Sheet */}
      <AnnotationSheet
        open={annotateTarget !== null}
        articleId={article.article_id}
        revisionSeq={revision.seq}
        sentence={annotateTarget?.sentence ?? null}
        initialStance={annotateTarget?.stance ?? 'agree'}
        currentUser={currentUser}
        onClose={() => setAnnotateTarget(null)}
        onNeedLogin={onNeedLogin}
        onSubmitted={async () => {
          onLedgerChanged()
          await loadAll()
        }}
      />

      {/* Sentence Thread Drawer (supports both current carried-over threads and struck-through historical threads) */}
      <ThreadDrawer
        open={threadTarget !== null}
        sentence={threadTarget?.sentence ?? null}
        aggregate={threadAggregate}
        annotations={annotations}
        resolvedAnnotations={threadResolvedAnnotations}
        historicalNotice={threadTarget?.historical ?? null}
        replies={replies}
        currentUser={currentUser}
        onClose={() => setThreadTarget(null)}
        onNeedLogin={onNeedLogin}
        onStartAnnotate={(sentence, stance) => setAnnotateTarget({ sentence, stance })}
        onMutated={async () => {
          onLedgerChanged()
          await loadAll()
        }}
      />
    </div>
  )
}

export default ArticlePage

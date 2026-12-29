import type {
  ActorSnapshot,
  AnnotationStance,
  ArticleVoteStance,
  IssueState,
  Sentence,
} from '@ireport/core'
import {
  ArrowLeft,
  Download,
  Edit3,
  GitFork,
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

export type ArticleReaderTab = 'article' | 'issues' | 'discussions' | 'history' | 'forks'

export interface ArticlePageProps {
  articleId: string
  initialTab?: ArticleReaderTab
  currentUser: ActorSnapshot | null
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
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [starBusy, setStarBusy] = useState(false)
  const [forkBusy, setForkBusy] = useState(false)
  const [voteBusy, setVoteBusy] = useState(false)
  const [authorAvatarBroken, setAuthorAvatarBroken] = useState(false)
  const [viewerVoteWeight, setViewerVoteWeight] = useState<VoteWeightInfo | null>(null)

  // Sentence annotation composer state
  const [annotateTarget, setAnnotateTarget] = useState<{
    sentence: Sentence
    stance: AnnotationStance
  } | null>(null)

  // Thread drawer state
  const [threadSentence, setThreadSentence] = useState<Sentence | null>(null)

  const currentUserId = currentUser?.github_id ?? null

  // Reset per-article local state when navigating to a different article
  useEffect(() => {
    setSelectedRevisionSeq(parseRevisionFromHash())
    setAnnotateTarget(null)
    setThreadSentence(null)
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
      const [articleRes, issueList] = await Promise.all([
        articleApi.getArticle(articleId, selectedRevisionSeq),
        articleApi.listIssues(articleId),
      ])
      setDetail(articleRes)
      setIssues(issueList)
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
    setActiveTab('article')
    const nextHash =
      nextRev !== undefined
        ? `#/a/${encodeURIComponent(articleId)}?revision=${nextRev}`
        : `#/a/${encodeURIComponent(articleId)}`
    if (typeof window !== 'undefined' && window.location.hash !== nextHash) {
      window.history.replaceState(null, '', nextHash)
    }
  }

  const issueCount = useMemo(
    () => issues.filter((item) => item.kind === 'issue').length,
    [issues],
  )
  const discussionCount = useMemo(
    () => issues.filter((item) => item.kind === 'discussion').length,
    [issues],
  )

  const threadAggregate = useMemo(() => {
    if (!threadSentence || !detail) return undefined
    return detail.sentenceAggregates.find(
      (agg) => agg.sentence_hash === threadSentence.hash,
    )
  }, [threadSentence, detail])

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

  const { article, revision, sentenceAggregates, annotations, replies, forks, source } = detail
  const isAuthor = currentUser !== null && currentUser.github_id === article.author.github_id
  const isStarred =
    currentUser !== null && article.starredBy.includes(currentUser.github_id)
  const isHistoricalRevision = revision.seq !== article.latest_revision_seq
  const rawUrl = getArticleRawUrl(article.article_id, revision.seq)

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
    { value: 'issues', label: `Issues(${issueCount})`, 'aria-label': `Issues (${issueCount})` },
    {
      value: 'discussions',
      label: `讨论(${discussionCount})`,
      'aria-label': `讨论 (${discussionCount})`,
    },
    { value: 'history', label: '历史', 'aria-label': `修订历史 (${article.revisions.length})` },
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
              aria-label="修订文章"
            >
              <Edit3 className="size-3.5" />
              <span>修订</span>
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

          {/* forked-from link */}
          {article.forked_from && (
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

        {/* GitHub-style repo actions: Star / Fork / Download .md */}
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
                  正在查看历史修订 #{revision.seq}（{revision.message || '历史快照'}）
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

          <p className="rounded-xl bg-black/[0.03] px-3 py-1.5 text-[11px] text-neutral-500 dark:bg-white/[0.04] dark:text-neutral-400">
            轻点或划选任意句子即可 👍 赞同 / 👎 反对；点击高亮句或句末数字角标查看完整评议与楼中楼。
          </p>

          <ArticleBody
            markdown={revision.body_md}
            revisionSeq={revision.seq}
            sentenceAggregates={sentenceAggregates}
            annotations={annotations}
            onStartAnnotate={(sentence, stance) => setAnnotateTarget({ sentence, stance })}
            onOpenThread={(sentence) => setThreadSentence(sentence)}
          />
        </div>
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

      {/* Sentence Thread Drawer */}
      <ThreadDrawer
        open={threadSentence !== null}
        sentence={threadSentence}
        aggregate={threadAggregate}
        annotations={annotations}
        replies={replies}
        currentUser={currentUser}
        onClose={() => setThreadSentence(null)}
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

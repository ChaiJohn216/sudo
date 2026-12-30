import {
  ARTICLE_BODY_MAX_LENGTH,
  ISSUE_BODY_MAX_LENGTH,
  diffArticleDocuments,
  type ActorSnapshot,
  type ArticleState,
  type MergeRequestState,
  type MergeRequestStatus,
  type ReactionEmoji,
  type ReactionTargetType,
  type RevisionRecord,
  type SentenceAggregate,
} from '@ireport/core'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  GitFork,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  MessageCircle,
  Plus,
  RotateCcw,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { GlassActionButton } from '@/components/liquid-glass/glass-action-button'
import { GlassButton } from '@/components/liquid-glass/glass-button'
import { GlassCard } from '@/components/liquid-glass/glass-card'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { GlassTabs } from '@/components/liquid-glass/glass-tabs'
import { toast } from '@/components/liquid-glass/glass-toast'
import { SafeMarkdown } from '@/components/SafeMarkdown'
import { CarryoverPicker, carryoverPairKey } from '@/components/reader/CarryoverPicker'
import { DiffStatsBadges, MarkdownDiffView } from '@/components/reader/MarkdownDiffView'
import { ReactionBar } from '@/components/reader/ReactionBar'
import { articleApi, formatRelativeTime } from '@/lib/article-api'

export interface InitialMrProposal {
  sourceForkId?: string
  title?: string
  description?: string
  proposedTitle?: string
  proposedSummary?: string
  proposedBodyMd?: string
}

export interface MergeRequestBoardProps {
  article: ArticleState
  latestRevision: RevisionRecord
  mergeRequests: readonly MergeRequestState[]
  effectiveAggregatesByHash: Readonly<Record<string, SentenceAggregate>>
  currentUser: ActorSnapshot | null
  autoOpenCreate?: boolean
  initialProposal?: InitialMrProposal | null
  onConsumeInitialCreate?: () => void
  onNeedLogin: () => void
  onMutated: () => Promise<void> | void
  onMergedToArticle?: (newRevisionSeq: number) => void
}

type MrFilter = 'all' | MergeRequestStatus
type ComposerTab = 'edit' | 'diff'

const COMPOSER_TABS: Array<{ value: ComposerTab; label: string }> = [
  { value: 'edit', label: '编辑建议正文' },
  { value: 'diff', label: '修改对比 Diff' },
]

function StatusBadge({ status }: { status: MergeRequestStatus }) {
  if (status === 'merged') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-violet-500/18 px-2 py-0.5 text-[10.5px] font-bold text-violet-700 dark:bg-violet-500/24 dark:text-violet-300">
        <GitMerge className="size-3" />
        已合并
      </span>
    )
  }
  if (status === 'closed') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-500/16 px-2 py-0.5 text-[10.5px] font-bold text-rose-700 dark:bg-rose-500/22 dark:text-rose-300">
        <GitPullRequestClosed className="size-3" />
        已关闭
      </span>
    )
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/18 px-2 py-0.5 text-[10.5px] font-bold text-emerald-700 dark:bg-emerald-500/24 dark:text-emerald-300">
      <GitPullRequest className="size-3" />
      Open
    </span>
  )
}

export function MergeRequestBoard({
  article,
  latestRevision,
  mergeRequests,
  effectiveAggregatesByHash,
  currentUser,
  autoOpenCreate = false,
  initialProposal = null,
  onConsumeInitialCreate,
  onNeedLogin,
  onMutated,
  onMergedToArticle,
}: MergeRequestBoardProps) {
  const [filter, setFilter] = useState<MrFilter>('all')
  const [selectedMrId, setSelectedMrId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  // Create MR form state
  const [mrTitle, setMrTitle] = useState('')
  const [mrDesc, setMrDesc] = useState('')
  const [proposedTitle, setProposedTitle] = useState(latestRevision.title || article.title)
  const [proposedSummary, setProposedSummary] = useState(latestRevision.summary || article.summary)
  const [proposedBody, setProposedBody] = useState(latestRevision.body_md)
  const [sourceForkId, setSourceForkId] = useState<string | undefined>(undefined)
  const [composerTab, setComposerTab] = useState<ComposerTab>('edit')
  const [createResetKey, setCreateResetKey] = useState(0)

  // Detail view state
  const [commentBody, setCommentBody] = useState('')
  const [commentResetKey, setCommentResetKey] = useState(0)
  const [mergeMessage, setMergeMessage] = useState('')
  const [mergeCarryoverKeys, setMergeCarryoverKeys] = useState<Set<string>>(() => new Set())
  const [mergeBusy, setMergeBusy] = useState(false)
  const [stateBusy, setStateBusy] = useState(false)

  // Open create form when triggered externally (e.g. "提 MR" button or Fork -> "向上游提 MR")
  useEffect(() => {
    if (!autoOpenCreate && !initialProposal) return
    setSelectedMrId(null)
    setCreating(true)
    setMrTitle(initialProposal?.title ?? '')
    setMrDesc(initialProposal?.description ?? '')
    setProposedTitle(initialProposal?.proposedTitle ?? latestRevision.title ?? article.title)
    setProposedSummary(initialProposal?.proposedSummary ?? latestRevision.summary ?? article.summary)
    setProposedBody(initialProposal?.proposedBodyMd ?? latestRevision.body_md)
    setSourceForkId(initialProposal?.sourceForkId)
    setComposerTab(initialProposal?.proposedBodyMd ? 'diff' : 'edit')
    onConsumeInitialCreate?.()
  }, [autoOpenCreate, initialProposal, latestRevision, article.title, article.summary, onConsumeInitialCreate])

  const selectedMr = useMemo(
    () => (selectedMrId ? mergeRequests.find((m) => m.mr_id === selectedMrId) ?? null : null),
    [mergeRequests, selectedMrId],
  )

  useEffect(() => {
    if (!selectedMr) return
    setMergeMessage(`Merge MR #${selectedMr.seq}: ${selectedMr.title}`.slice(0, 120))
    setMergeCarryoverKeys(new Set())
  }, [selectedMr?.mr_id, selectedMr?.seq, selectedMr?.title])

  const filteredMrs = useMemo(() => {
    return mergeRequests
      .filter((m) => (filter === 'all' ? true : m.status === filter))
      .slice()
      .sort((a, b) => b.seq - a.seq)
  }, [mergeRequests, filter])

  const isArticleAuthor =
    currentUser !== null && currentUser.github_id === article.author.github_id

  const openCreateForm = () => {
    if (!currentUser) {
      onNeedLogin()
      return
    }
    setSelectedMrId(null)
    setMrTitle('')
    setMrDesc('')
    setProposedTitle(latestRevision.title || article.title)
    setProposedSummary(latestRevision.summary || article.summary)
    setProposedBody(latestRevision.body_md)
    setSourceForkId(undefined)
    setComposerTab('edit')
    setCreating(true)
  }

  const handleToggleReaction = async (
    targetType: ReactionTargetType,
    targetId: string,
    emoji: ReactionEmoji,
    active: boolean,
  ) => {
    if (!currentUser) {
      onNeedLogin()
      return
    }
    try {
      await articleApi.toggleReaction({
        target_type: targetType,
        target_id: targetId,
        emoji,
        active,
      })
      await onMutated()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败')
    }
  }

  const handleCreateMr = async () => {
    if (!currentUser) {
      onNeedLogin()
      throw new Error('请先登录后再提交 MR')
    }
    const cleanTitle = mrTitle.trim()
    const cleanDesc = mrDesc.trim()
    const cleanBody = proposedBody.trim()
    const cleanProposedTitle = proposedTitle.trim()
    const cleanProposedSummary = proposedSummary.trim()

    if (cleanTitle.length < 2) {
      toast.error('MR 标题至少需要 2 个字')
      throw new Error('MR 标题过短')
    }
    if (cleanBody.length < 1) {
      toast.error('建议正文不能为空')
      throw new Error('建议正文不能为空')
    }
    if (cleanBody.length > ARTICLE_BODY_MAX_LENGTH) {
      toast.error(`正文最多 ${ARTICLE_BODY_MAX_LENGTH.toLocaleString()} 字`)
      throw new Error('正文超长')
    }
    const titleChanged = cleanProposedTitle !== (latestRevision.title || article.title)
    const summaryChanged = cleanProposedSummary !== (latestRevision.summary || article.summary)
    const bodyChanged = cleanBody !== latestRevision.body_md.trim()
    if (!titleChanged && !summaryChanged && !bodyChanged) {
      toast.error('你还没有修改任何内容，请编辑正文后再提 MR')
      throw new Error('未检测到修改内容')
    }

    const res = await articleApi.openMergeRequest(article.article_id, {
      base_revision_seq: latestRevision.seq,
      ...(sourceForkId ? { source_fork_id: sourceForkId } : {}),
      title: cleanTitle,
      description: cleanDesc,
      ...(titleChanged ? { proposed_title: cleanProposedTitle } : {}),
      ...(summaryChanged ? { proposed_summary: cleanProposedSummary } : {}),
      proposed_body_md: cleanBody,
    })

    toast.success(`MR 已提交上链 · 区块 #${res.seq}`)
    setCreating(false)
    setCreateResetKey((k) => k + 1)
    setSelectedMrId(res.mr.mr_id)
    await onMutated()
  }

  const handleAddComment = async () => {
    if (!selectedMr) return
    if (!currentUser) {
      onNeedLogin()
      throw new Error('请先登录后再评论')
    }
    const body = commentBody.trim()
    if (!body) {
      toast.error('请输入评论内容')
      throw new Error('评论内容不能为空')
    }
    const res = await articleApi.commentMergeRequest(selectedMr.mr_id, { body_md: body })
    toast.success(`评论已上链 · 区块 #${res.seq}`)
    setCommentBody('')
    setCommentResetKey((k) => k + 1)
    await onMutated()
  }

  const handleMerge = async () => {
    if (!selectedMr || !isArticleAuthor) return
    setMergeBusy(true)
    try {
      const carryovers = Array.from(mergeCarryoverKeys).map((k) => {
        const [from_sentence_hash, to_sentence_hash] = k.split('->')
        return { from_sentence_hash, to_sentence_hash }
      })
      const res = await articleApi.mergeMergeRequest(selectedMr.mr_id, {
        merge_message: mergeMessage.trim() || `Merge MR #${selectedMr.seq}: ${selectedMr.title}`.slice(0, 120),
        merged_body_md: selectedMr.proposed_body_md,
        ...(selectedMr.proposed_title !== undefined ? { merged_title: selectedMr.proposed_title } : {}),
        ...(selectedMr.proposed_summary !== undefined ? { merged_summary: selectedMr.proposed_summary } : {}),
        ...(carryovers.length > 0 ? { sentence_carryovers: carryovers } : {}),
      })
      toast.success(`已合并 MR 到正文 · 新修订区块 #${res.seq}`)
      await onMutated()
      onMergedToArticle?.(res.revision.seq)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '合并 MR 失败')
    } finally {
      setMergeBusy(false)
    }
  }

  const handleToggleState = async (nextState: 'open' | 'closed') => {
    if (!selectedMr) return
    if (!currentUser) {
      onNeedLogin()
      return
    }
    setStateBusy(true)
    try {
      const res = await articleApi.changeMergeRequestState(selectedMr.mr_id, { state: nextState })
      toast.success(`${nextState === 'closed' ? '已关闭 MR' : '已重新打开 MR'} · 区块 #${res.seq}`)
      await onMutated()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '变更 MR 状态失败')
    } finally {
      setStateBusy(false)
    }
  }

  // Detail View
  if (selectedMr) {
    const baseRev =
      article.revisions.find((r) => r.seq === selectedMr.base_revision_seq) ?? latestRevision
    const isStaleBase =
      selectedMr.status === 'open' && selectedMr.base_revision_seq !== article.latest_revision_seq
    const canToggleState =
      selectedMr.status !== 'merged' &&
      currentUser !== null &&
      (currentUser.github_id === selectedMr.author.github_id || isArticleAuthor)

    return (
      <div data-mr-detail={selectedMr.mr_id} className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <GlassButton size="sm" onClick={() => setSelectedMrId(null)} aria-label="返回 MR 列表">
            <ArrowLeft className="size-3.5" />
            <span>返回列表</span>
          </GlassButton>

          {canToggleState && (
            <GlassButton
              size="sm"
              disabled={stateBusy}
              onClick={() =>
                void handleToggleState(selectedMr.status === 'open' ? 'closed' : 'open')
              }
              aria-label={selectedMr.status === 'open' ? '关闭 MR' : '重新打开 MR'}
            >
              {selectedMr.status === 'open' ? (
                <>
                  <GitPullRequestClosed className="size-3.5 text-rose-500" />
                  <span>关闭 MR</span>
                </>
              ) : (
                <>
                  <RotateCcw className="size-3.5 text-emerald-600" />
                  <span>重新打开</span>
                </>
              )}
            </GlassButton>
          )}
        </div>

        {/* MR Header & Rationale */}
        <GlassCard surface="frosted" adaptive={false} className="space-y-3 rounded-[24px] p-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={selectedMr.status} />
            <span className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
              MR #{selectedMr.seq} · 基于修订 #{selectedMr.base_revision_seq}
            </span>
            {selectedMr.source_fork_id && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-sky-500/14 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                <GitFork className="size-2.5" />
                {selectedMr.source_fork_id}
              </span>
            )}
          </div>

          <h3 className="text-base leading-snug font-bold break-words text-neutral-950 dark:text-white">
            {selectedMr.title}
          </h3>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-neutral-600 dark:text-neutral-400">
            <span className="font-semibold text-neutral-900 dark:text-neutral-100">
              @{selectedMr.author.github_login}
            </span>
            <span>提议合并到</span>
            <span className="font-mono text-neutral-800 dark:text-neutral-200">
              @{article.author.github_login}/{article.article_id}
            </span>
            <span>·</span>
            <span>{formatRelativeTime(selectedMr.timestamp)}</span>
          </div>

          {selectedMr.status === 'merged' && selectedMr.merged_by && (
            <div className="flex items-center gap-1.5 rounded-xl bg-violet-500/12 px-3 py-2 text-xs text-violet-900 dark:text-violet-200">
              <CheckCircle2 className="size-3.5 shrink-0" />
              <span>
                已由 <strong>@{selectedMr.merged_by.github_login}</strong> 合并至修订区块 #
                {selectedMr.merged_revision_seq}
                {selectedMr.merge_message ? `（${selectedMr.merge_message}）` : ''}
              </span>
            </div>
          )}

          {isStaleBase && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/12 px-3 py-2 text-[11.5px] leading-snug text-amber-900 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span>
                文章在 MR 发起后已有更新（基线 #{selectedMr.base_revision_seq} → 当前最新 #
                {article.latest_revision_seq}）。合并时将与当前最新版本对比。
              </span>
            </div>
          )}

          {selectedMr.description && (
            <SafeMarkdown content={selectedMr.description} className="text-[13.5px]" />
          )}

          <ReactionBar
            reactions={selectedMr.reactions}
            currentUserId={currentUser?.github_id ?? null}
            onToggle={(emoji, active) => handleToggleReaction('mr', selectedMr.mr_id, emoji, active)}
          />
        </GlassCard>

        {/* GitHub-style Diff Card */}
        <div className="space-y-3 rounded-[24px] border border-white/60 bg-white/82 p-4 shadow-[0_14px_34px_rgba(0,0,0,0.06)] backdrop-blur-md dark:border-white/15 dark:bg-neutral-900/78">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/8 pb-2.5 dark:border-white/10">
            <h4 className="text-xs font-bold text-neutral-900 dark:text-white">
              修改对比（GitHub Diff）
            </h4>
            <span className="font-mono text-[10.5px] text-neutral-500 dark:text-neutral-400">
              基线 #{baseRev.seq} → MR #{selectedMr.seq}
            </span>
          </div>

          {selectedMr.proposed_title && selectedMr.proposed_title !== baseRev.title && (
            <div className="space-y-1 rounded-xl bg-black/[0.03] p-2.5 text-xs dark:bg-white/[0.04]">
              <span className="font-semibold text-neutral-500">标题修改：</span>
              <div className="flex flex-wrap items-center gap-1.5">
                <del className="rounded bg-rose-500/18 px-1 text-rose-800 line-through dark:text-rose-200">
                  {baseRev.title}
                </del>
                <span>→</span>
                <ins className="rounded bg-emerald-500/20 px-1 text-emerald-900 no-underline dark:text-emerald-200">
                  {selectedMr.proposed_title}
                </ins>
              </div>
            </div>
          )}

          <MarkdownDiffView
            baseMarkdown={baseRev.body_md}
            targetMarkdown={selectedMr.proposed_body_md}
          />
        </div>

        {/* Author Merge Control Box */}
        {isArticleAuthor && selectedMr.status === 'open' && article.status !== 'redacted' && (
          <div className="space-y-3 rounded-[24px] border border-emerald-500/35 bg-emerald-500/[0.08] p-4 dark:border-emerald-400/30 dark:bg-emerald-500/[0.1]">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-950 dark:text-emerald-100">
              <GitMerge className="size-4 text-emerald-600 dark:text-emerald-400" />
              <span>作者审核与合并</span>
            </div>

            <CarryoverPicker
              baseMarkdown={latestRevision.body_md}
              nextMarkdown={selectedMr.proposed_body_md}
              aggregatesByHash={effectiveAggregatesByHash}
              selectedKeys={mergeCarryoverKeys}
              onToggle={(fromHash, toHash, checked) => {
                const key = carryoverPairKey(fromHash, toHash)
                setMergeCarryoverKeys((prev) => {
                  const next = new Set(prev)
                  if (checked) next.add(key)
                  else next.delete(key)
                  return next
                })
              }}
              title="合并前确认：是否保留被修改句子的读者原评论？"
            />

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-200">
                合并说明（Merge Commit Message）
              </label>
              <GlassInput
                size="sm"
                value={mergeMessage}
                onValueChange={setMergeMessage}
                maxLength={120}
                aria-label="合并说明"
                clearLabel="清空合并说明"
                className="w-full"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <GlassButton
                size="sm"
                material="tinted"
                disabled={mergeBusy}
                onClick={() => void handleMerge()}
                aria-label="合并 MR 到正文"
                className="bg-emerald-600 text-white"
              >
                <GitMerge className="size-3.5" />
                <span>{mergeBusy ? '合并上链中…' : '合并 MR 到正文'}</span>
              </GlassButton>
              <GlassButton
                size="sm"
                disabled={stateBusy}
                onClick={() => void handleToggleState('closed')}
                aria-label="拒绝并关闭 MR"
              >
                <GitPullRequestClosed className="size-3.5 text-rose-500" />
                <span>关闭 MR</span>
              </GlassButton>
            </div>
          </div>
        )}

        {/* Comments thread */}
        <div className="space-y-2">
          <h4 className="px-1 text-xs font-semibold text-neutral-600 dark:text-neutral-400">
            审阅讨论 ({selectedMr.comments.length})
          </h4>
          {selectedMr.comments.map((comment) => (
            <GlassCard
              key={comment.comment_id}
              surface="frosted"
              adaptive={false}
              className="space-y-2 rounded-[20px] p-3.5"
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="truncate font-semibold text-neutral-900 dark:text-white">
                  @{comment.author.github_login}
                </span>
                <span className="shrink-0 text-neutral-500">
                  {formatRelativeTime(comment.timestamp)}
                </span>
              </div>
              <SafeMarkdown content={comment.body_md} className="text-[13.5px]" />
              <ReactionBar
                reactions={comment.reactions}
                currentUserId={currentUser?.github_id ?? null}
                onToggle={(emoji, active) =>
                  handleToggleReaction('mr_comment', comment.comment_id, emoji, active)
                }
              />
            </GlassCard>
          ))}
        </div>

        {/* Add comment */}
        <GlassCard surface="frosted" adaptive={false} className="space-y-2.5 rounded-[22px] p-4">
          <label
            htmlFor="sudo-mr-comment-input"
            className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200"
          >
            添加 MR 审阅评论（支持 Markdown）
          </label>
          <textarea
            id="sudo-mr-comment-input"
            value={commentBody}
            onChange={(e) => setCommentBody(e.target.value)}
            maxLength={ISSUE_BODY_MAX_LENGTH}
            rows={3}
            placeholder="给出你的修改建议、问题或 LGTM…"
            className="w-full resize-none rounded-2xl border border-black/12 bg-black/[0.03] px-3.5 py-2.5 text-[16px] leading-relaxed text-neutral-900 outline-none focus:border-sky-500 sm:text-sm dark:border-white/15 dark:bg-white/[0.06] dark:text-white"
          />
          <div className="flex justify-end">
            <GlassActionButton
              resetKey={commentResetKey}
              material="tinted"
              size="sm"
              className="bg-sky-600 text-white"
              pendingLabel="提交中…"
              successLabel="已评论"
              errorLabel="重试"
              onAction={handleAddComment}
              onActionError={(err) => {
                if (
                  err instanceof Error &&
                  !['请先登录后再评论', '评论内容不能为空'].includes(err.message)
                ) {
                  toast.error(err.message)
                }
              }}
            >
              发表评论
            </GlassActionButton>
          </div>
        </GlassCard>
      </div>
    )
  }

  // List & Create View
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1" role="group" aria-label="按状态筛选 MR">
          {(
            [
              { value: 'all', label: '全部' },
              { value: 'open', label: 'Open' },
              { value: 'merged', label: '已合并' },
              { value: 'closed', label: '已关闭' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setFilter(opt.value)}
              aria-pressed={filter === opt.value}
              className={`h-7 cursor-pointer rounded-full px-2.5 text-xs font-semibold transition ${
                filter === opt.value
                  ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                  : 'bg-black/[0.06] text-neutral-700 hover:bg-black/[0.1] dark:bg-white/[0.08] dark:text-neutral-300'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <GlassButton
          size="sm"
          material={creating ? 'clear' : 'tinted'}
          className={creating ? '' : 'bg-emerald-600 text-white'}
          onClick={() => {
            if (creating) {
              setCreating(false)
            } else {
              openCreateForm()
            }
          }}
          aria-label={creating ? '取消提交 MR' : '提交新 MR'}
        >
          {creating ? (
            <span>取消</span>
          ) : (
            <>
              <Plus className="size-3.5" />
              <span>提 MR</span>
            </>
          )}
        </GlassButton>
      </div>

      {/* Create MR Composer */}
      {creating && (
        <div
          data-mr-composer="true"
          className="space-y-3 rounded-[24px] border border-white/60 bg-white/86 p-4 shadow-[0_14px_34px_rgba(0,0,0,0.06)] backdrop-blur-md dark:border-white/15 dark:bg-neutral-900/82"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-neutral-950 dark:text-white">
              <GitPullRequest className="size-4 text-emerald-500" />
              向 @{article.author.github_login} 提交合并请求（MR）
            </h3>
            <span className="font-mono text-[10.5px] text-neutral-500">
              基线 #{latestRevision.seq}
            </span>
          </div>

          {sourceForkId && (
            <div className="inline-flex items-center gap-1 rounded-full bg-sky-500/14 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-sky-700 dark:text-sky-300">
              <GitFork className="size-3" />
              <span>基于你的 Fork ({sourceForkId}) 预填修改</span>
            </div>
          )}

          <GlassInput
            value={mrTitle}
            onValueChange={setMrTitle}
            placeholder="MR 标题：简述你修改了什么（例如：修正第 2 节代码并补充边界说明）"
            aria-label="MR 标题"
            clearLabel="清空 MR 标题"
            maxLength={120}
            className="w-full"
          />

          <textarea
            value={mrDesc}
            onChange={(e) => setMrDesc(e.target.value)}
            maxLength={5000}
            rows={2}
            aria-label="MR 说明"
            placeholder="补充修改原因、背景或验证过程（可选，支持 Markdown）…"
            className="w-full resize-none rounded-2xl border border-black/12 bg-black/[0.03] px-3.5 py-2 text-[14px] leading-relaxed text-neutral-900 outline-none focus:border-sky-500 sm:text-xs dark:border-white/15 dark:bg-white/[0.06] dark:text-white"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <GlassTabs<ComposerTab>
              aria-label="MR 正文编辑与 Diff 对比切换"
              size="sm"
              value={composerTab}
              onValueChange={setComposerTab}
              options={COMPOSER_TABS}
            />
            <span className="font-mono text-[10.5px] text-neutral-500">
              {proposedBody.trim().length.toLocaleString()}/{ARTICLE_BODY_MAX_LENGTH.toLocaleString()} 字
            </span>
          </div>

          {composerTab === 'edit' ? (
            <textarea
              value={proposedBody}
              onChange={(e) => setProposedBody(e.target.value)}
              rows={10}
              aria-label="MR 建议修改后的 Markdown 正文"
              placeholder="在此直接编辑文章 Markdown 正文…"
              className="min-h-[220px] w-full resize-y rounded-2xl border border-black/12 bg-white/80 p-3 font-mono text-[13px] leading-relaxed text-neutral-900 outline-none focus:border-sky-500 dark:border-white/15 dark:bg-white/[0.06] dark:text-white"
            />
          ) : (
            <div className="min-h-[180px] rounded-2xl border border-black/8 bg-white/65 p-3.5 dark:border-white/10 dark:bg-white/[0.04]">
              <MarkdownDiffView
                baseMarkdown={latestRevision.body_md}
                targetMarkdown={proposedBody}
                emptyLabel="当前内容与原文完全一致，请切回「编辑建议正文」做出修改。"
              />
            </div>
          )}

          <div className="flex justify-end pt-1">
            <GlassActionButton
              resetKey={createResetKey}
              material="tinted"
              size="sm"
              className="bg-emerald-600 text-white"
              pendingLabel="提交上链…"
              successLabel="已提交 MR"
              errorLabel="重试"
              onAction={handleCreateMr}
              onActionError={(err) => {
                if (
                  err instanceof Error &&
                  ![
                    '请先登录后再提交 MR',
                    'MR 标题过短',
                    '建议正文不能为空',
                    '正文超长',
                    '未检测到修改内容',
                  ].includes(err.message)
                ) {
                  toast.error(err.message)
                }
              }}
            >
              提交 Merge Request
            </GlassActionButton>
          </div>
        </div>
      )}

      {/* MR List */}
      {filteredMrs.length === 0 ? (
        <GlassCard
          surface="frosted"
          adaptive={false}
          className="space-y-2 rounded-[24px] p-6 text-center text-xs text-neutral-500 dark:text-neutral-400"
        >
          <p>暂无符合条件的 Merge Request。</p>
          <p className="text-[11px] opacity-85">
            发现错别字、数据勘误或想补充章节？点击「提 MR」直接向作者提交可审阅的 Diff 修改建议！
          </p>
        </GlassCard>
      ) : (
        <div className="space-y-2.5">
          {filteredMrs.map((mr) => {
            const baseRev =
              article.revisions.find((r) => r.seq === mr.base_revision_seq) ?? latestRevision
            const quickDiff = diffArticleDocuments(baseRev.body_md, mr.proposed_body_md)

            return (
              <GlassCard
                key={mr.mr_id}
                surface="frosted"
                adaptive={false}
                className="rounded-[22px] p-0"
              >
                <button
                  type="button"
                  onClick={() => setSelectedMrId(mr.mr_id)}
                  aria-label={`查看 MR #${mr.seq}: ${mr.title}`}
                  className="flex w-full cursor-pointer flex-col gap-2 p-4 text-left"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <StatusBadge status={mr.status} />
                      <span className="line-clamp-2 text-sm font-bold text-neutral-950 dark:text-white">
                        {mr.title}
                      </span>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] text-neutral-500">
                      <MessageCircle className="size-3.5" />
                      {mr.comments.length}
                    </span>
                  </div>

                  <DiffStatsBadges diff={quickDiff} />

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                    <span className="font-mono">MR #{mr.seq}</span>
                    <span>·</span>
                    <span>@{mr.author.github_login}</span>
                    <span>·</span>
                    <span>{formatRelativeTime(mr.updated_at)}</span>
                  </div>
                </button>
              </GlassCard>
            )
          })}
        </div>
      )}
    </div>
  )
}

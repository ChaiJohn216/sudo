import {
  ISSUE_BODY_MAX_LENGTH,
  type ActorSnapshot,
  type IssueKind,
  type IssueOpenState,
  type IssueState,
  type ReactionEmoji,
  type ReactionTargetType,
} from '@ireport/core'
import {
  ArrowLeft,
  CheckCircle2,
  CircleDot,
  MessageCircle,
  MessagesSquare,
  Plus,
  RotateCcw,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { GlassActionButton, GlassButton, GlassCard } from '@/components/liquid-glass'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { toast } from '@/components/liquid-glass/glass-toast'
import { SafeMarkdown } from '@/components/SafeMarkdown'
import { ReactionBar } from '@/components/reader/ReactionBar'
import { articleApi, formatRelativeTime } from '@/lib/article-api'

export interface IssueBoardProps {
  articleId: string
  articleAuthorId: number
  kind: IssueKind
  issues: readonly IssueState[]
  currentUser: ActorSnapshot | null
  onNeedLogin: () => void
  onMutated: () => Promise<void> | void
}

/**
 * GitHub-style Issues & Discussions board.
 * - `kind === 'issue'`: supports open/closed state badges, state filter, and open/close toggle (author or opener).
 * - `kind === 'discussion'`: no open/closed state tags per SPEC §7.
 * - Reactions on issues & issue comments display pills only (no background stickers per SPEC §7).
 */
export function IssueBoard({
  articleId,
  articleAuthorId,
  kind,
  issues,
  currentUser,
  onNeedLogin,
  onMutated,
}: IssueBoardProps) {
  const isIssue = kind === 'issue'
  const noun = isIssue ? 'Issue' : '讨论'

  const [stateFilter, setStateFilter] = useState<'all' | IssueOpenState>('all')
  const [creating, setCreating] = useState(false)
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null)
  const [detailIssue, setDetailIssue] = useState<IssueState | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)

  const [newTitle, setNewTitle] = useState('')
  const [newBody, setNewBody] = useState('')
  const [createResetKey, setCreateResetKey] = useState(0)

  const [commentBody, setCommentBody] = useState('')
  const [commentResetKey, setCommentResetKey] = useState(0)
  const [stateBusy, setStateBusy] = useState(false)

  const filteredIssues = useMemo(() => {
    const byKind = issues
      .filter((item) => item.kind === kind)
      .slice()
      .sort((a, b) => b.seq - a.seq)
    if (!isIssue || stateFilter === 'all') return byKind
    return byKind.filter((item) => item.state === stateFilter)
  }, [issues, kind, isIssue, stateFilter])

  // Reset detail view if switching kind or article
  useEffect(() => {
    setSelectedIssueId(null)
    setDetailIssue(null)
    setCreating(false)
  }, [articleId, kind])

  // Keep detailIssue synced with latest list snapshot or fresh GET /api/issues/:id
  const refreshDetail = async (issueId: string) => {
    setDetailLoading(true)
    try {
      const fresh = await articleApi.getIssue(issueId)
      setDetailIssue(fresh)
    } catch {
      const fallback = issues.find((x) => x.issue_id === issueId) ?? null
      setDetailIssue(fallback)
    } finally {
      setDetailLoading(false)
    }
  }

  useEffect(() => {
    if (!selectedIssueId) return
    const fromList = issues.find((x) => x.issue_id === selectedIssueId)
    if (fromList) {
      setDetailIssue(fromList)
    }
  }, [issues, selectedIssueId])

  const openDetail = (issue: IssueState) => {
    setCreating(false)
    setSelectedIssueId(issue.issue_id)
    setDetailIssue(issue)
    void refreshDetail(issue.issue_id)
  }

  const handleCreate = async () => {
    if (!currentUser) {
      onNeedLogin()
      throw new Error('请先登录后再提交')
    }
    const title = newTitle.trim()
    const body = newBody.trim()
    if (title.length < 2) {
      toast.error('标题至少需要 2 个字符')
      throw new Error('标题过短')
    }
    if (body.length < 1) {
      toast.error('请输入正文内容')
      throw new Error('正文不能为空')
    }
    const res = await articleApi.openIssue(articleId, {
      kind,
      title,
      body_md: body,
    })
    toast.success(`${noun}已发布 · 区块 #${res.seq}`)
    setNewTitle('')
    setNewBody('')
    setCreating(false)
    setCreateResetKey((k) => k + 1)
    await onMutated()
    if (res.issue) {
      setSelectedIssueId(res.issue.issue_id)
      setDetailIssue(res.issue)
    }
  }

  const handleAddComment = async () => {
    if (!currentUser) {
      onNeedLogin()
      throw new Error('请先登录后再评论')
    }
    if (!detailIssue) throw new Error('未选择主题')
    const body = commentBody.trim()
    if (!body) {
      toast.error('请输入评论内容')
      throw new Error('评论内容不能为空')
    }
    const res = await articleApi.commentIssue(detailIssue.issue_id, { body_md: body })
    toast.success(`评论已上链 · 区块 #${res.seq}`)
    setCommentBody('')
    setCommentResetKey((k) => k + 1)
    await onMutated()
    await refreshDetail(detailIssue.issue_id)
  }

  const handleToggleState = async () => {
    if (!detailIssue || !isIssue) return
    if (!currentUser) {
      onNeedLogin()
      return
    }
    const nextState: IssueOpenState = detailIssue.state === 'open' ? 'closed' : 'open'
    setStateBusy(true)
    try {
      const res = await articleApi.changeIssueState(detailIssue.issue_id, nextState)
      toast.success(
        `${nextState === 'closed' ? '已关闭 Issue' : '已重新开启 Issue'} · 区块 #${res.seq}`,
      )
      await onMutated()
      await refreshDetail(detailIssue.issue_id)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '更新状态失败')
    } finally {
      setStateBusy(false)
    }
  }

  const handleToggleReaction = async (
    targetType: ReactionTargetType,
    targetId: string,
    emoji: ReactionEmoji,
    nextActive: boolean,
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
        active: nextActive,
      })
      await onMutated()
      if (selectedIssueId) {
        await refreshDetail(selectedIssueId)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '回应失败')
    }
  }

  // Detail View
  if (selectedIssueId && detailIssue) {
    const canChangeState =
      isIssue &&
      currentUser !== null &&
      (currentUser.github_id === articleAuthorId ||
        currentUser.github_id === detailIssue.author.github_id)

    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <GlassButton
            size="sm"
            onClick={() => {
              setSelectedIssueId(null)
              setDetailIssue(null)
            }}
            aria-label={`返回${noun}列表`}
          >
            <ArrowLeft className="size-3.5" />
            <span>返回列表</span>
          </GlassButton>

          {canChangeState && (
            <GlassButton
              size="sm"
              disabled={stateBusy}
              onClick={() => void handleToggleState()}
              aria-label={detailIssue.state === 'open' ? '关闭该 Issue' : '重新打开该 Issue'}
              className={
                detailIssue.state === 'open'
                  ? 'text-purple-700 dark:text-purple-300'
                  : 'text-emerald-700 dark:text-emerald-300'
              }
            >
              {detailIssue.state === 'open' ? (
                <>
                  <CheckCircle2 className="size-3.5" />
                  <span>关闭 Issue</span>
                </>
              ) : (
                <>
                  <RotateCcw className="size-3.5" />
                  <span>重新开启</span>
                </>
              )}
            </GlassButton>
          )}
        </div>

        <GlassCard className="space-y-3 rounded-[24px] p-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {isIssue && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    detailIssue.state === 'open'
                      ? 'bg-emerald-500/18 text-emerald-700 dark:text-emerald-300'
                      : 'bg-purple-500/18 text-purple-700 dark:text-purple-300'
                  }`}
                >
                  {detailIssue.state === 'open' ? (
                    <CircleDot className="size-3" />
                  ) : (
                    <CheckCircle2 className="size-3" />
                  )}
                  <span>{detailIssue.state === 'open' ? '进行中' : '已关闭'}</span>
                </span>
              )}
              <span className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                #{detailIssue.issue_id}
              </span>
            </div>

            <h3 className="text-base leading-snug font-bold break-words text-neutral-950 dark:text-white">
              {detailIssue.title}
            </h3>

            <div className="flex flex-wrap items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
              <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                @{detailIssue.author.github_login}
              </span>
              <span>·</span>
              <span>{formatRelativeTime(detailIssue.timestamp)}</span>
              <span>·</span>
              <span>{detailIssue.comments.length} 条回复</span>
            </div>
          </div>

          <div className="border-t border-black/8 pt-3 dark:border-white/10">
            <SafeMarkdown content={detailIssue.body_md} />
          </div>

          {/* Issue reactions: pills only */}
          <div className="pt-1">
            <ReactionBar
              reactions={detailIssue.reactions}
              currentUserId={currentUser?.github_id ?? null}
              onToggle={(emoji, active) =>
                handleToggleReaction('issue', detailIssue.issue_id, emoji, active)
              }
            />
          </div>
        </GlassCard>

        {/* Comments list */}
        <div className="space-y-2.5">
          {detailLoading && detailIssue.comments.length === 0 && (
            <p className="text-center text-xs text-neutral-500">加载评论中…</p>
          )}
          {detailIssue.comments.map((comment) => (
            <GlassCard key={comment.comment_id} className="space-y-2 rounded-[20px] p-3.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-semibold text-neutral-900 dark:text-white">
                  @{comment.author.github_login}
                </span>
                <span className="shrink-0 text-[11px] text-neutral-500 dark:text-neutral-400">
                  {formatRelativeTime(comment.timestamp)}
                </span>
              </div>
              <SafeMarkdown content={comment.body_md} className="text-[13.5px]" />
              {/* Issue comment reactions: pills only */}
              <ReactionBar
                reactions={comment.reactions}
                currentUserId={currentUser?.github_id ?? null}
                onToggle={(emoji, active) =>
                  handleToggleReaction('issue_comment', comment.comment_id, emoji, active)
                }
              />
            </GlassCard>
          ))}
        </div>

        {/* Add comment composer */}
        <GlassCard className="space-y-2.5 rounded-[22px] p-4">
          <label
            htmlFor="sudo-issue-comment-input"
            className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200"
          >
            添加回复（支持 Markdown）
          </label>
          <textarea
            id="sudo-issue-comment-input"
            value={commentBody}
            onChange={(e) => setCommentBody(e.target.value)}
            maxLength={ISSUE_BODY_MAX_LENGTH}
            rows={3}
            placeholder="写下你的补充意见、复现步骤或反驳论据…"
            className="w-full resize-none rounded-2xl border border-black/12 bg-black/[0.03] px-3.5 py-2.5 text-[16px] leading-relaxed text-neutral-900 outline-none focus:border-sky-500 sm:text-sm dark:border-white/15 dark:bg-white/[0.06] dark:text-white"
          />
          <div className="flex justify-end">
            <GlassActionButton
              resetKey={commentResetKey}
              material="tinted"
              size="sm"
              className="bg-sky-600 text-white"
              pendingLabel="提交中…"
              successLabel="已回复"
              errorLabel="重试"
              onAction={handleAddComment}
              onActionError={(err) => {
                if (err instanceof Error && !['请先登录后再评论', '评论内容不能为空'].includes(err.message)) {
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
        {isIssue ? (
          <div className="flex items-center gap-1" role="group" aria-label="按状态筛选 Issue">
            {(
              [
                { value: 'all', label: '全部' },
                { value: 'open', label: '进行中' },
                { value: 'closed', label: '已关闭' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setStateFilter(opt.value)}
                aria-pressed={stateFilter === opt.value}
                className={`h-7 cursor-pointer rounded-full px-2.5 text-xs font-semibold transition ${
                  stateFilter === opt.value
                    ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-950'
                    : 'bg-black/[0.06] text-neutral-700 hover:bg-black/[0.1] dark:bg-white/[0.08] dark:text-neutral-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-200">
            <MessagesSquare className="size-4 text-sky-500" />
            <span>开放式讨论 ({filteredIssues.length})</span>
          </div>
        )}

        <GlassButton
          size="sm"
          material={creating ? 'clear' : 'tinted'}
          className={creating ? '' : 'bg-sky-600 text-white'}
          onClick={() => {
            if (!creating && !currentUser) {
              onNeedLogin()
              return
            }
            setCreating((v) => !v)
          }}
          aria-label={creating ? `取消新建${noun}` : `新建${noun}`}
        >
          <Plus className="size-3.5" />
          <span>{creating ? '取消' : isIssue ? '新建 Issue' : '发起讨论'}</span>
        </GlassButton>
      </div>

      {/* Create form */}
      {creating && (
        <GlassCard className="space-y-3 rounded-[24px] p-4">
          <h3 className="text-sm font-bold text-neutral-950 dark:text-white">
            {isIssue ? '提交新 Issue' : '发起新讨论'}
          </h3>
          <GlassInput
            value={newTitle}
            onValueChange={setNewTitle}
            placeholder={isIssue ? '简述问题、勘误或争议点（2–120 字）' : '讨论主题（2–120 字）'}
            aria-label={`${noun}标题`}
            clearLabel="清空标题"
            maxLength={120}
            className="w-full"
          />
          <textarea
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
            maxLength={ISSUE_BODY_MAX_LENGTH}
            rows={4}
            aria-label={`${noun}正文`}
            placeholder="使用 Markdown 详细说明你的观点或证据…"
            className="w-full resize-none rounded-2xl border border-black/12 bg-black/[0.03] px-3.5 py-2.5 text-[16px] leading-relaxed text-neutral-900 outline-none focus:border-sky-500 sm:text-sm dark:border-white/15 dark:bg-white/[0.06] dark:text-white"
          />
          <div className="flex justify-end">
            <GlassActionButton
              resetKey={createResetKey}
              material="tinted"
              size="sm"
              className="bg-sky-600 text-white"
              pendingLabel="发布中…"
              successLabel="已发布"
              errorLabel="重试"
              onAction={handleCreate}
              onActionError={(err) => {
                if (err instanceof Error && !['请先登录后再提交', '标题过短', '正文不能为空'].includes(err.message)) {
                  toast.error(err.message)
                }
              }}
            >
              {isIssue ? '提交 Issue' : '发布讨论'}
            </GlassActionButton>
          </div>
        </GlassCard>
      )}

      {/* List */}
      {filteredIssues.length === 0 ? (
        <GlassCard className="rounded-[24px] p-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
          {isIssue ? '暂无符合条件的 Issue。' : '暂无讨论主题，欢迎发起第一条开放讨论。'}
        </GlassCard>
      ) : (
        <div className="space-y-2.5">
          {filteredIssues.map((item) => (
            <GlassCard key={item.issue_id} className="rounded-[22px] p-0">
              <button
                type="button"
                onClick={() => openDetail(item)}
                aria-label={`查看${noun}：${item.title}`}
                className="flex w-full cursor-pointer items-start justify-between gap-3 p-4 text-left transition hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isIssue && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          item.state === 'open'
                            ? 'bg-emerald-500/18 text-emerald-700 dark:text-emerald-300'
                            : 'bg-purple-500/18 text-purple-700 dark:text-purple-300'
                        }`}
                      >
                        {item.state === 'open' ? (
                          <CircleDot className="size-2.5" />
                        ) : (
                          <CheckCircle2 className="size-2.5" />
                        )}
                        <span>{item.state === 'open' ? 'Open' : 'Closed'}</span>
                      </span>
                    )}
                    <span className="line-clamp-2 text-sm font-bold break-words text-neutral-950 dark:text-white">
                      {item.title}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                    <span className="font-medium text-neutral-700 dark:text-neutral-300">
                      @{item.author.github_login}
                    </span>
                    <span>·</span>
                    <span>{formatRelativeTime(item.timestamp)}</span>
                  </div>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-black/[0.05] px-2 py-0.5 font-mono text-[11px] font-semibold text-neutral-600 dark:bg-white/[0.08] dark:text-neutral-300">
                  <MessageCircle className="size-3" />
                  <span>{item.comments.length}</span>
                </span>
              </button>
            </GlassCard>
          ))}
        </div>
      )}
    </div>
  )
}

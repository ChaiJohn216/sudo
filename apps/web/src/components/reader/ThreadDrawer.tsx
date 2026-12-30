import type {
  ActorSnapshot,
  AnnotationStance,
  AnnotationState,
  ReactionEmoji,
  ReactionTargetType,
  ReplyState,
  ResolvedSentenceAnnotation,
  Sentence,
  SentenceAggregate,
} from '@ireport/core'
import { CornerDownRight, History, Link2, MessageSquare, ThumbsDown, ThumbsUp, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { GlassActionButton } from '@/components/liquid-glass'
import { toast } from '@/components/liquid-glass/glass-toast'
import { SafeMarkdown } from '@/components/SafeMarkdown'
import { CardStickerLayer } from '@/components/reader/CardStickerLayer'
import { ReactionBar } from '@/components/reader/ReactionBar'
import {
  MAX_CARD_STICKERS,
  articleApi,
  collectStickerSeeds,
  formatPreciseWeight,
  formatRelativeTime,
} from '@/lib/article-api'

export interface ThreadDrawerProps {
  open: boolean
  sentence: Sentence | null
  aggregate: SentenceAggregate | undefined
  annotations: readonly AnnotationState[]
  /** Pre-resolved revision-scoped annotations (with carriedOver provenance); falls back to filtering `annotations` by sentence.hash */
  resolvedAnnotations?: readonly ResolvedSentenceAnnotation[]
  /** Non-null when inspecting a deleted/replaced sentence from Diff view */
  historicalNotice?: { revisionSeq: number; revisionLabel?: string } | null
  replies: readonly ReplyState[]
  currentUser: ActorSnapshot | null
  onClose: () => void
  onNeedLogin: () => void
  onStartAnnotate: (sentence: Sentence, stance: AnnotationStance) => void
  onMutated: () => Promise<void> | void
}

interface ReplyTarget {
  annotationId: string
  annotationAuthor: string
  replyToId?: string
  replyToAuthor?: string
}

/**
 * Slide-up Thread Drawer showing all annotations on a sentence, their flat
 * threaded replies (楼中楼), emoji reaction pills, translucent background
 * stickers on commented parent cards, and a reply composer.
 */
export function ThreadDrawer({
  open,
  sentence,
  aggregate,
  annotations,
  resolvedAnnotations,
  historicalNotice = null,
  replies,
  currentUser,
  onClose,
  onNeedLogin,
  onStartAnnotate,
  onMutated,
}: ThreadDrawerProps) {
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null)
  const [replyBody, setReplyBody] = useState('')
  const [composerResetKey, setComposerResetKey] = useState(0)

  const sentenceAnnotations = useMemo<ResolvedSentenceAnnotation[]>(() => {
    if (!sentence) return []
    if (resolvedAnnotations) {
      return resolvedAnnotations.slice().sort((a, b) => a.seq - b.seq)
    }
    return annotations
      .filter((a) => a.sentence_hash === sentence.hash)
      .slice()
      .sort((a, b) => a.seq - b.seq)
      .map((a) => ({ ...a, carriedOver: false }))
  }, [annotations, resolvedAnnotations, sentence])

  const repliesByAnnotationId = useMemo(() => {
    const map = new Map<string, ReplyState[]>()
    for (const r of replies) {
      const list = map.get(r.annotation_id)
      if (list) list.push(r)
      else map.set(r.annotation_id, [r])
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.seq - b.seq)
    }
    return map
  }, [replies])

  const replyById = useMemo(() => {
    const map = new Map<string, ReplyState>()
    for (const r of replies) map.set(r.reply_id, r)
    return map
  }, [replies])

  // Stickers from replies targeting a given annotation (direct replies without reply_to_id)
  const stickersByAnnotationCard = useMemo(() => {
    const map = new Map<string, ReturnType<typeof collectStickerSeeds>>()
    for (const ann of sentenceAnnotations) {
      const directReplies = (repliesByAnnotationId.get(ann.annotation_id) ?? []).filter(
        (r) => !r.reply_to_id,
      )
      const seeds = collectStickerSeeds(
        directReplies.map((r) => r.reactions),
        MAX_CARD_STICKERS,
      )
      if (seeds.length > 0) map.set(ann.annotation_id, seeds)
    }
    return map
  }, [sentenceAnnotations, repliesByAnnotationId])

  // Stickers from nested replies targeting a given parent reply (reply_to_id === parent.reply_id)
  const stickersByReplyCard = useMemo(() => {
    const grouped = new Map<string, ReplyState[]>()
    for (const r of replies) {
      if (!r.reply_to_id) continue
      const list = grouped.get(r.reply_to_id)
      if (list) list.push(r)
      else grouped.set(r.reply_to_id, [r])
    }
    const map = new Map<string, ReturnType<typeof collectStickerSeeds>>()
    for (const [parentId, childReplies] of grouped) {
      const seeds = collectStickerSeeds(
        childReplies.map((r) => r.reactions),
        MAX_CARD_STICKERS,
      )
      if (seeds.length > 0) map.set(parentId, seeds)
    }
    return map
  }, [replies])

  useEffect(() => {
    if (!open) return
    if (sentenceAnnotations.length > 0) {
      const first = sentenceAnnotations[0]
      setReplyTarget((prev) => {
        if (prev && sentenceAnnotations.some((a) => a.annotation_id === prev.annotationId)) {
          return prev
        }
        return {
          annotationId: first.annotation_id,
          annotationAuthor: first.author.github_login,
        }
      })
    } else {
      setReplyTarget(null)
    }
  }, [open, sentenceAnnotations])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open || !sentence) return null

  const agreeCount = aggregate?.agree ?? 0
  const argueCount = aggregate?.argue ?? 0
  const agreeWeight = aggregate?.agreeWeight ?? agreeCount
  const argueWeight = aggregate?.argueWeight ?? argueCount
  const totalWeight = agreeWeight + argueWeight
  const agreePct =
    aggregate?.agreeRatio !== null && aggregate?.agreeRatio !== undefined
      ? Math.round(aggregate.agreeRatio * 100)
      : totalWeight > 0
        ? Math.round((agreeWeight / totalWeight) * 100)
        : null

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
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '操作失败')
    }
  }

  const handleSubmitReply = async () => {
    if (!currentUser) {
      onNeedLogin()
      throw new Error('请先登录后再回复')
    }
    if (!replyTarget) {
      toast.error('请先选择要回复的批注')
      throw new Error('未选择回复目标')
    }
    const body = replyBody.trim()
    if (!body) {
      toast.error('请输入回复内容')
      throw new Error('回复内容不能为空')
    }

    const res = await articleApi.createReply(replyTarget.annotationId, {
      body_md: body,
      reply_to_id: replyTarget.replyToId,
    })
    toast.success(`回复已上链 · 区块 #${res.seq}`)
    setReplyBody('')
    setComposerResetKey((k) => k + 1)
    await onMutated()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="句子评议线程"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[86dvh] w-full max-w-[444px] flex-col overflow-hidden rounded-[28px] border border-white/50 bg-white/95 shadow-2xl ring-1 ring-black/10 backdrop-blur-2xl dark:border-white/15 dark:bg-neutral-900/96 dark:ring-white/15"
      >
        {/* Header */}
        <div className="shrink-0 space-y-2.5 border-b border-black/8 px-4 pt-4 pb-3 dark:border-white/10">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-neutral-950 dark:text-white">
                <MessageSquare className="size-3.5 text-sky-500" />
                <span>逐句评议 ({aggregate?.comment_count ?? sentenceAnnotations.length})</span>
                <span className="font-mono text-[10.5px] font-medium text-neutral-500">
                  #{sentence.index + 1}
                </span>
              </div>
              <p className="mt-1 line-clamp-2 border-l-2 border-sky-500/60 pl-2 text-xs leading-relaxed text-neutral-700 dark:text-neutral-300">
                “{sentence.text}”
              </p>
              {historicalNotice && (
                <div
                  data-historical-thread-banner="true"
                  className="mt-1.5 flex items-start gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] leading-snug text-rose-800 dark:text-rose-200"
                >
                  <History className="mt-0.5 size-3.5 shrink-0" />
                  <span>
                    历史原句（{historicalNotice.revisionLabel ?? `区块 #${historicalNotice.revisionSeq}`}）：该句已被后续修订改写或删除，以下评议仅针对此原句，不代表对新版本的立场。
                  </span>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭线程面板"
              className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-black/[0.06] text-neutral-600 transition hover:bg-black/[0.12] dark:bg-white/[0.1] dark:text-neutral-300"
            >
              <X className="size-4" />
            </button>
          </div>

          {/* Stance bar + quick stance buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
              <span className="text-emerald-600 dark:text-emerald-400">
                👍 {agreeCount} 赞同
                {agreeCount > 0 && (
                  <span className="ml-0.5 font-mono text-[10px] opacity-80">
                    ({formatPreciseWeight(agreeWeight)})
                  </span>
                )}
              </span>
              <span className="text-neutral-400">·</span>
              <span className="text-rose-600 dark:text-rose-400">
                👎 {argueCount} 反对
                {argueCount > 0 && (
                  <span className="ml-0.5 font-mono text-[10px] opacity-80">
                    ({formatPreciseWeight(argueWeight)})
                  </span>
                )}
              </span>
              {agreePct !== null && (
                <span className="rounded-full bg-black/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-neutral-600 dark:bg-white/[0.09] dark:text-neutral-300">
                  加权 {agreePct}%
                </span>
              )}
            </div>
            {!historicalNotice && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onClose()
                    onStartAnnotate(sentence, 'agree')
                  }}
                  aria-label="赞同该句"
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-500/25 dark:bg-emerald-500/20 dark:text-emerald-300"
                >
                  <ThumbsUp className="size-3" />
                  <span>赞同</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose()
                    onStartAnnotate(sentence, 'argue')
                  }}
                  aria-label="反对该句"
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full bg-rose-500/15 px-2.5 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-500/25 dark:bg-rose-500/20 dark:text-rose-300"
                >
                  <ThumbsDown className="size-3" />
                  <span>反对</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Annotations & threaded replies list */}
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {sentenceAnnotations.length === 0 ? (
            <div className="rounded-2xl bg-black/[0.04] p-5 text-center text-xs text-neutral-500 dark:bg-white/[0.06] dark:text-neutral-400">
              这句话还没有评议，点击上方「赞同」或「反对」发表第一条表态。
            </div>
          ) : (
            sentenceAnnotations.map((ann) => {
              const annReplies = repliesByAnnotationId.get(ann.annotation_id) ?? []
              const annCardStickers = stickersByAnnotationCard.get(ann.annotation_id) ?? []
              const isSelectedForReply =
                replyTarget?.annotationId === ann.annotation_id && !replyTarget.replyToId

              return (
                <div key={ann.annotation_id} className="space-y-2">
                  {/* Annotation card (parent card for direct replies -> hosts direct reply reaction stickers at z-0) */}
                  <article
                    data-annotation-card={ann.annotation_id}
                    className={`relative overflow-hidden rounded-2xl border p-3.5 transition ${
                      isSelectedForReply
                        ? 'border-sky-500/50 bg-sky-500/[0.06] dark:border-sky-400/45 dark:bg-sky-400/[0.08]'
                        : 'border-black/8 bg-black/[0.025] dark:border-white/10 dark:bg-white/[0.04]'
                    }`}
                  >
                    <CardStickerLayer stickers={annCardStickers} />

                    <div className="relative z-10 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                              ann.stance === 'agree'
                                ? 'bg-emerald-500/18 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-500/18 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {ann.stance === 'agree' ? '👍 赞同' : '👎 反对'}
                          </span>
                          <span
                            data-annotation-weight={ann.weight ?? 1}
                            className="inline-flex shrink-0 items-center rounded-full bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800 dark:bg-amber-400/18 dark:text-amber-200"
                          >
                            票权 ×{formatPreciseWeight(ann.weight ?? 1)}
                          </span>
                          <span className="truncate text-xs font-semibold text-neutral-900 dark:text-white">
                            @{ann.author.github_login}
                          </span>
                        </div>
                        <span className="shrink-0 text-[10.5px] text-neutral-500 dark:text-neutral-400">
                          {formatRelativeTime(ann.timestamp)}
                        </span>
                      </div>

                      {ann.carriedOver && ann.originalSentenceText && (
                        <div
                          data-carried-over-notice="true"
                          className="flex items-start gap-1.5 rounded-xl border border-sky-500/25 bg-sky-500/[0.08] px-2.5 py-1.5 text-[11px] leading-snug text-sky-900 dark:text-sky-200"
                        >
                          <Link2 className="mt-0.5 size-3 shrink-0" />
                          <span className="min-w-0 break-words">
                            作者保留自修订 #{ann.revision_seq} 原句：“{ann.originalSentenceText}”
                          </span>
                        </div>
                      )}

                      {ann.reason ? (
                        <SafeMarkdown content={ann.reason} className="text-[13.5px] leading-relaxed" />
                      ) : (
                        <p className="text-xs italic text-neutral-500 dark:text-neutral-400">
                          仅表态，未附理由
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <ReactionBar
                          reactions={ann.reactions}
                          currentUserId={currentUser?.github_id ?? null}
                          onToggle={(emoji, active) =>
                            handleToggleReaction('annotation', ann.annotation_id, emoji, active)
                          }
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setReplyTarget({
                              annotationId: ann.annotation_id,
                              annotationAuthor: ann.author.github_login,
                            })
                          }
                          aria-label={`回复 @${ann.author.github_login} 的批注`}
                          className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2 text-[11px] font-semibold text-sky-700 transition hover:bg-sky-500/12 dark:text-sky-300"
                        >
                          <CornerDownRight className="size-3" />
                          <span>回复</span>
                        </button>
                      </div>
                    </div>
                  </article>

                  {/* Flat threaded replies (楼中楼) */}
                  {annReplies.length > 0 && (
                    <div className="space-y-1.5 border-l-2 border-black/10 pl-3 dark:border-white/12">
                      {annReplies.map((rep) => {
                        const parentRep = rep.reply_to_id
                          ? replyById.get(rep.reply_to_id)
                          : undefined
                        const repCardStickers = stickersByReplyCard.get(rep.reply_id) ?? []
                        const isTargetingThisReply = replyTarget?.replyToId === rep.reply_id

                        return (
                          <div
                            key={rep.reply_id}
                            data-reply-card={rep.reply_id}
                            className={`relative overflow-hidden rounded-xl border p-2.5 transition ${
                              isTargetingThisReply
                                ? 'border-sky-500/50 bg-sky-500/[0.06] dark:border-sky-400/45 dark:bg-sky-400/[0.08]'
                                : 'border-black/8 bg-white/70 dark:border-white/10 dark:bg-white/[0.03]'
                            }`}
                          >
                            <CardStickerLayer stickers={repCardStickers} />

                            <div className="relative z-10 space-y-1.5">
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <span className="truncate font-semibold text-neutral-900 dark:text-white">
                                    @{rep.author.github_login}
                                  </span>
                                  {parentRep && (
                                    <span className="truncate rounded-md bg-black/[0.05] px-1.5 py-0.5 text-[10px] text-neutral-600 dark:bg-white/[0.08] dark:text-neutral-300">
                                      回复 @{parentRep.author.github_login}
                                    </span>
                                  )}
                                </div>
                                <span className="shrink-0 text-[10px] text-neutral-500">
                                  {formatRelativeTime(rep.timestamp)}
                                </span>
                              </div>

                              {parentRep && (
                                <p className="line-clamp-1 border-l-2 border-black/15 pl-2 text-[11px] text-neutral-500 dark:border-white/20 dark:text-neutral-400">
                                  {parentRep.body_md}
                                </p>
                              )}

                              <SafeMarkdown content={rep.body_md} className="text-[13px] leading-relaxed" />

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                                <ReactionBar
                                  reactions={rep.reactions}
                                  currentUserId={currentUser?.github_id ?? null}
                                  onToggle={(emoji, active) =>
                                    handleToggleReaction('reply', rep.reply_id, emoji, active)
                                  }
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReplyTarget({
                                      annotationId: ann.annotation_id,
                                      annotationAuthor: ann.author.github_login,
                                      replyToId: rep.reply_id,
                                      replyToAuthor: rep.author.github_login,
                                    })
                                  }
                                  aria-label={`回复 @${rep.author.github_login}`}
                                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full px-2 text-[11px] font-semibold text-sky-700 transition hover:bg-sky-500/12 dark:text-sky-300"
                                >
                                  <CornerDownRight className="size-3" />
                                  <span>回复</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>

        {/* Reply composer */}
        {sentenceAnnotations.length > 0 && replyTarget && (
          <div className="shrink-0 space-y-2 border-t border-black/8 bg-white/80 px-4 py-3 dark:border-white/10 dark:bg-neutral-950/70">
            <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-600 dark:text-neutral-400">
              <span className="truncate">
                {replyTarget.replyToAuthor
                  ? `回复 @${replyTarget.replyToAuthor}（楼中楼）`
                  : `回复 @${replyTarget.annotationAuthor} 的批注`}
              </span>
              {replyTarget.replyToId && (
                <button
                  type="button"
                  onClick={() =>
                    setReplyTarget({
                      annotationId: replyTarget.annotationId,
                      annotationAuthor: replyTarget.annotationAuthor,
                    })
                  }
                  aria-label="取消指定楼中楼对象"
                  className="shrink-0 cursor-pointer text-[10.5px] font-semibold text-sky-600 hover:underline dark:text-sky-400"
                >
                  改为回复批注
                </button>
              )}
            </div>
            <div className="flex items-end gap-2">
              <textarea
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                maxLength={1000}
                rows={2}
                aria-label="回复内容输入框"
                placeholder={
                  replyTarget.replyToAuthor
                    ? `回复 @${replyTarget.replyToAuthor}…`
                    : `回复 @${replyTarget.annotationAuthor}…`
                }
                className="min-w-0 flex-1 resize-none rounded-2xl border border-black/12 bg-black/[0.03] px-3 py-2 text-[16px] leading-snug text-neutral-900 outline-none focus:border-sky-500 sm:text-xs dark:border-white/15 dark:bg-white/[0.06] dark:text-white"
              />
              <GlassActionButton
                resetKey={composerResetKey}
                material="tinted"
                size="sm"
                className="shrink-0 bg-sky-600 text-white"
                pendingLabel="发送中"
                successLabel="已发"
                errorLabel="重试"
                onAction={handleSubmitReply}
                onActionError={(err) => {
                  if (err instanceof Error && !['请先登录后再回复', '回复内容不能为空', '未选择回复目标'].includes(err.message)) {
                    toast.error(err.message)
                  }
                }}
              >
                发送
              </GlassActionButton>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

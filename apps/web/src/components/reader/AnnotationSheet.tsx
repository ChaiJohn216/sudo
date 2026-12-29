import type { ActorSnapshot, AnnotationStance, Sentence } from '@ireport/core'
import { ThumbsDown, ThumbsUp, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { GlassActionButton } from '@/components/liquid-glass'
import { toast } from '@/components/liquid-glass/glass-toast'
import { articleApi } from '@/lib/article-api'

export interface AnnotationSheetProps {
  open: boolean
  articleId: string
  revisionSeq: number
  sentence: Sentence | null
  initialStance: AnnotationStance
  currentUser: ActorSnapshot | null
  onClose: () => void
  onNeedLogin: () => void
  onSubmitted: () => Promise<void> | void
}

/**
 * Bottom sheet for submitting a sentence annotation (stance + optional reason).
 */
export function AnnotationSheet({
  open,
  articleId,
  revisionSeq,
  sentence,
  initialStance,
  currentUser,
  onClose,
  onNeedLogin,
  onSubmitted,
}: AnnotationSheetProps) {
  const [stance, setStance] = useState<AnnotationStance>(initialStance)
  const [reason, setReason] = useState('')
  const [resetKey, setResetKey] = useState(0)

  useEffect(() => {
    if (open) {
      setStance(initialStance)
      setReason('')
      setResetKey((k) => k + 1)
    }
  }, [open, initialStance, sentence?.index, sentence?.hash])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open || !sentence) return null

  const handleSubmit = async () => {
    if (!currentUser) {
      onNeedLogin()
      throw new Error('请先登录后再发表评议')
    }
    const trimmed = reason.trim()
    const res = await articleApi.createAnnotation(articleId, {
      revision_seq: revisionSeq,
      sentence_index: sentence.index,
      sentence_hash: sentence.hash,
      stance,
      reason: trimmed.length > 0 ? trimmed : undefined,
    })
    toast.success(`${stance === 'agree' ? '👍 赞同' : '👎 反对'}已上链 · 区块 #${res.seq}`, {
      description: `哈希 ${res.event_hash.slice(0, 12)}…`,
    })
    await onSubmitted()
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="逐句评议表态"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[444px] space-y-4 rounded-[28px] border border-white/50 bg-white/95 p-5 shadow-2xl ring-1 ring-black/10 backdrop-blur-2xl dark:border-white/15 dark:bg-neutral-900/96 dark:ring-white/15"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-bold text-neutral-950 dark:text-white">
              逐句评议
            </h3>
            <span className="rounded-full bg-black/[0.06] px-2 py-0.5 font-mono text-[11px] font-semibold text-neutral-600 dark:bg-white/[0.1] dark:text-neutral-300">
              句 #{sentence.index + 1}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭逐句评议面板"
            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full bg-black/[0.06] text-neutral-600 transition hover:bg-black/[0.12] dark:bg-white/[0.1] dark:text-neutral-300"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Quoted sentence */}
        <blockquote
          className={`rounded-2xl border-l-4 px-3.5 py-2.5 text-xs leading-relaxed break-words ${
            stance === 'agree'
              ? 'border-emerald-500 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100'
              : 'border-rose-500 bg-rose-500/10 text-rose-950 dark:text-rose-100'
          }`}
        >
          “{sentence.text}”
        </blockquote>

        {/* Stance selector */}
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="选择评议立场">
          <button
            type="button"
            onClick={() => setStance('agree')}
            aria-label="选择赞同立场"
            aria-pressed={stance === 'agree'}
            className={`inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-2xl text-sm font-semibold transition ${
              stance === 'agree'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-black/[0.05] text-neutral-700 hover:bg-black/[0.09] dark:bg-white/[0.08] dark:text-neutral-200'
            }`}
          >
            <ThumbsUp className="size-4" />
            <span>赞同</span>
          </button>
          <button
            type="button"
            onClick={() => setStance('argue')}
            aria-label="选择反对立场"
            aria-pressed={stance === 'argue'}
            className={`inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-2xl text-sm font-semibold transition ${
              stance === 'argue'
                ? 'bg-rose-600 text-white shadow-sm'
                : 'bg-black/[0.05] text-neutral-700 hover:bg-black/[0.09] dark:bg-white/[0.08] dark:text-neutral-200'
            }`}
          >
            <ThumbsDown className="size-4" />
            <span>反对</span>
          </button>
        </div>

        {/* Optional reason */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-neutral-600 dark:text-neutral-400">
            <label htmlFor="sudo-annotation-reason" className="font-medium">
              补充理由（可选）
            </label>
            <span className="font-mono text-[11px]">{reason.length}/500</span>
          </div>
          <textarea
            id="sudo-annotation-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            rows={3}
            placeholder={
              stance === 'agree'
                ? '为什么赞同这句话？可以补充案例、数据或经验…'
                : '哪里存在疏漏或反例？给出你的论据…'
            }
            className="w-full resize-none rounded-2xl border border-black/12 bg-black/[0.03] px-3.5 py-2.5 text-[16px] leading-relaxed text-neutral-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 sm:text-sm dark:border-white/15 dark:bg-white/[0.06] dark:text-white"
          />
        </div>

        <div className="flex items-center justify-end gap-2">
          <GlassActionButton
            resetKey={resetKey}
            material="tinted"
            size="md"
            className={`w-full font-semibold text-white ${
              stance === 'agree' ? 'bg-emerald-600' : 'bg-rose-600'
            }`}
            pendingLabel="正在上链…"
            successLabel="已提交"
            errorLabel="重试提交"
            onAction={handleSubmit}
            onActionError={(err) => {
              if (err instanceof Error && err.message !== '请先登录后再发表评议') {
                toast.error(err.message)
              }
            }}
          >
            {stance === 'agree' ? '提交赞同' : '提交反对'}
          </GlassActionButton>
        </div>
      </div>
    </div>
  )
}

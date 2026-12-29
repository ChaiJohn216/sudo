import type { ActorSnapshot, DisputeReasonCode, DisputeState } from '@ireport/core'
import { Scale, ShieldAlert, ThumbsDown, ThumbsUp } from 'lucide-react'
import { useEffect, useState } from 'react'
import { GlassSlideToConfirm } from '@/components/liquid-glass'
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { toast } from '@/components/liquid-glass/glass-toast'
import { DISPUTE_REASON_LABELS, api } from '@/lib/api'

const REASON_OPTIONS = (Object.keys(DISPUTE_REASON_LABELS) as DisputeReasonCode[]).map((code) => ({
  value: code,
  label: DISPUTE_REASON_LABELS[code],
}))

export function DisputeDialog({
  open,
  onOpenChange,
  reportId,
  reportAuthorId,
  disputes,
  currentUser,
  onNeedLogin,
  onMutated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  reportId: string
  reportAuthorId: number
  disputes: DisputeState[]
  currentUser: ActorSnapshot | null
  onNeedLogin: () => void
  onMutated: () => Promise<void>
}) {
  const [mode, setMode] = useState<'list' | 'new'>(disputes.length > 0 ? 'list' : 'new')
  const [reasonCode, setReasonCode] = useState<DisputeReasonCode>('fabricated_evidence')
  const [detail, setDetail] = useState('')
  const [voteReason, setVoteReason] = useState('')
  const [votingDisputeId, setVotingDisputeId] = useState<string | null>(null)
  const [selectedDecision, setSelectedDecision] = useState<'sustain' | 'reject'>('reject')

  useEffect(() => {
    if (open) {
      setMode(disputes.length > 0 ? 'list' : 'new')
      setVotingDisputeId(null)
    }
  }, [open, reportId, disputes.length])

  const handleOpenDispute = async () => {
    if (!currentUser) {
      onNeedLogin()
      throw new Error('请先登录')
    }
    if (detail.trim().length < 15) {
      toast.error('合议理由至少需要 15 个字，避免随意恶意举报')
      throw new Error('理由不足 15 字')
    }
    const res = await api.openDispute(reportId, {
      reason_code: reasonCode,
      detail: detail.trim(),
    })
    toast.success(`已发起公开合议 · 区块 #${res.seq}`)
    setDetail('')
    setMode('list')
    await onMutated()
  }

  const handleVoteDispute = async (disputeId: string) => {
    if (!currentUser) {
      onNeedLogin()
      throw new Error('请先登录')
    }
    const res = await api.voteDispute(disputeId, {
      decision: selectedDecision,
      reason: voteReason.trim() || undefined,
    })
    toast.success(
      `${selectedDecision === 'sustain' ? '已投支持折叠' : '已投驳回举报'} · 区块 #${res.seq}`,
    )
    setVoteReason('')
    setVotingDisputeId(null)
    await onMutated()
  }

  return (
    <GlassDialog open={open} onOpenChange={onOpenChange}>
      <GlassDialogContent
        dim={0.65}
        tint={0.94}
        className="max-h-[85dvh] w-[min(94vw,420px)] overflow-y-auto bg-white/95 p-5 shadow-2xl ring-1 ring-black/10 backdrop-blur-2xl dark:bg-neutral-900/95 dark:ring-white/15"
      >
        <GlassDialogTitle className="flex items-center gap-2 text-base font-bold">
          <Scale className="size-4 text-amber-500" />
          社区争议合议（防恶意举报）
        </GlassDialogTitle>
        <GlassDialogDescription className="mt-1 text-xs leading-relaxed">
          单次举报永不会删帖。支持折叠权重 ≥ 5.0 且占比 ≥ 75% 才折叠；若后续驳回票增加或权重更新跌破阈值，帖子自动平反恢复。
        </GlassDialogDescription>

        {/* Mode toggle */}
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => setMode('list')}
            className={`flex-1 rounded-full py-1.5 text-xs font-semibold transition ${
              mode === 'list'
                ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                : 'bg-black/[0.06] text-neutral-700 dark:bg-white/[0.09] dark:text-neutral-200'
            }`}
          >
            现有合议 ({disputes.length})
          </button>
          <button
            type="button"
            onClick={() => setMode('new')}
            className={`flex-1 rounded-full py-1.5 text-xs font-semibold transition ${
              mode === 'new'
                ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900'
                : 'bg-black/[0.06] text-neutral-700 dark:bg-white/[0.09] dark:text-neutral-200'
            }`}
          >
            发起新合议
          </button>
        </div>

        {mode === 'list' ? (
          <div className="mt-4 space-y-3">
            {disputes.length === 0 ? (
              <div className="rounded-2xl bg-black/[0.04] p-4 text-center text-xs text-neutral-500 dark:bg-white/[0.06]">
                当前报告暂无争议合议记录。
              </div>
            ) : (
              disputes.map((d) => {
                const statusText =
                  d.status === 'sustained'
                    ? '已达阈值 · 折叠中'
                    : d.status === 'rejected'
                      ? '已被多数驳回（30天冷却）'
                      : '合议表决中'
                const statusColor =
                  d.status === 'sustained'
                    ? 'text-orange-600 dark:text-orange-400'
                    : d.status === 'rejected'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                const myVote = currentUser ? d.votesByUser[currentUser.github_id] : undefined

                return (
                  <div
                    key={d.dispute_id}
                    className="space-y-2.5 rounded-2xl border border-black/[0.08] bg-white/55 p-3.5 dark:border-white/[0.1] dark:bg-white/[0.05]"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-neutral-900 dark:text-white">
                        {DISPUTE_REASON_LABELS[d.reason_code]}
                      </span>
                      <span className={`font-semibold ${statusColor}`}>{statusText}</span>
                    </div>

                    <p className="text-xs leading-relaxed text-neutral-700 dark:text-neutral-300">
                      {d.detail}
                    </p>

                    <div className="flex items-center justify-between text-[11px] text-neutral-500">
                      <span>
                        发起人：@{d.openedBy.github_login}
                        {d.openedBy.github_id === reportAuthorId && '（报告作者）'}
                      </span>
                      <span>
                        支持 {d.sustainWeight.toFixed(1)} · 驳回 {d.rejectWeight.toFixed(1)}
                      </span>
                    </div>

                    {myVote && (
                      <div className="rounded-xl bg-sky-500/10 px-2.5 py-1 text-[11px] text-sky-700 dark:text-sky-300">
                        你的当前表决：{myVote.decision === 'sustain' ? '支持折叠' : '驳回举报'}（可随时改票）
                      </div>
                    )}

                    {votingDisputeId === d.dispute_id ? (
                      <div className="space-y-2.5 border-t border-black/[0.06] pt-2.5 dark:border-white/[0.08]">
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedDecision('reject')}
                            className={`inline-flex flex-1 items-center justify-center gap-1 rounded-xl py-2 text-xs font-semibold transition ${
                              selectedDecision === 'reject'
                                ? 'bg-emerald-600 text-white'
                                : 'bg-black/[0.06] text-neutral-700 dark:bg-white/[0.09] dark:text-neutral-200'
                            }`}
                          >
                            <ThumbsDown className="size-3.5" />
                            驳回举报
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedDecision('sustain')}
                            className={`inline-flex flex-1 items-center justify-center gap-1 rounded-xl py-2 text-xs font-semibold transition ${
                              selectedDecision === 'sustain'
                                ? 'bg-orange-600 text-white'
                                : 'bg-black/[0.06] text-neutral-700 dark:bg-white/[0.09] dark:text-neutral-200'
                            }`}
                          >
                            <ThumbsUp className="size-3.5" />
                            支持折叠
                          </button>
                        </div>
                        <GlassInput
                          size="sm"
                          value={voteReason}
                          onValueChange={setVoteReason}
                          placeholder="可选：说明表决依据（公开上链）"
                          clearLabel="清空"
                        />
                        <GlassSlideToConfirm
                          size="sm"
                          hint
                          resetAfter={1200}
                          className="bg-black/[0.08] text-neutral-900 dark:bg-white/[0.12] dark:text-white"
                          fillClassName={
                            selectedDecision === 'reject'
                              ? 'bg-emerald-600 text-white'
                              : 'bg-orange-600 text-white'
                          }
                          pendingLabel="写入链上..."
                          successLabel="表决已上链"
                          errorLabel="提交失败，请重试"
                          onConfirm={() => handleVoteDispute(d.dispute_id)}
                          onConfirmError={(err) =>
                            toast.error(err instanceof Error ? err.message : '表决提交失败')
                          }
                        >
                          {selectedDecision === 'reject' ? '滑动确认驳回举报' : '滑动确认支持折叠'}
                        </GlassSlideToConfirm>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (!currentUser) {
                            onNeedLogin()
                            return
                          }
                          setVotingDisputeId(d.dispute_id)
                        }}
                        className="w-full rounded-xl bg-black/[0.06] py-2 text-xs font-semibold text-neutral-800 transition hover:bg-black/[0.1] dark:bg-white/[0.09] dark:text-neutral-100"
                      >
                        参与此合议表决
                      </button>
                    )}
                  </div>
                )
              })
            )}
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <div className="flex items-start gap-2 rounded-2xl bg-amber-500/12 p-3 text-[11.5px] leading-relaxed text-amber-900 dark:text-amber-200">
              <ShieldAlert className="mt-0.5 size-4 shrink-0" />
              <span>
                发起合议会永久记录你的 GitHub ID；若被社区多数驳回，恶意举报记录将永久公示并进入 30 天冷却。
              </span>
            </div>

            <GlassSelect
              label="合议类别"
              value={reasonCode}
              onValueChange={(v) => {
                if (v) setReasonCode(v as DisputeReasonCode)
              }}
              options={REASON_OPTIONS}
            />

            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                公开举证与合议理由（至少 15 字）
              </label>
              <textarea
                rows={3}
                value={detail}
                onChange={(e) => setDetail(e.target.value)}
                placeholder="请说明为何认为该报告涉嫌造假、重复或违规，供全社区公开评议..."
                className="w-full rounded-2xl border border-black/10 bg-white/75 p-3 text-xs text-neutral-900 outline-none focus:ring-2 focus:ring-sky-500 dark:border-white/15 dark:bg-neutral-900/75 dark:text-white"
              />
            </div>

            <GlassSlideToConfirm
              size="sm"
              hint
              resetAfter={1200}
              className="bg-black/[0.08] text-neutral-900 dark:bg-white/[0.12] dark:text-white"
              fillClassName="bg-amber-600 text-white"
              pendingLabel="提交合议至链..."
              successLabel="合议已公开"
              errorLabel="发起失败，请重试"
              onConfirm={handleOpenDispute}
              onConfirmError={(err) =>
                toast.error(err instanceof Error ? err.message : '发起合议失败')
              }
            >
              滑动发起公开社区合议
            </GlassSlideToConfirm>
          </div>
        )}

        <GlassDialogFooter className="mt-4">
          <GlassDialogClose className="w-full">关闭</GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  )
}

import { AlertTriangle, ChevronRight, Eye, Hash, MessageSquarePlus, ShieldOff } from 'lucide-react'
import { useState } from 'react'
import { GlassCard } from '@/components/liquid-glass'
import {
  CATEGORY_LABELS,
  DISPUTE_REASON_LABELS,
  STATUS_META,
  formatRelativeTime,
  type ReportWithDisputes,
} from '@/lib/api'
import { ConfidenceMeter } from './ConfidenceMeter'

export function ReportCard({
  report,
  onSelect,
}: {
  report: ReportWithDisputes
  onSelect: (reportId: string) => void
}) {
  const [expandedCollapsed, setExpandedCollapsed] = useState(false)
  const meta = STATUS_META[report.status]
  const collapsedDispute = report.collapsedByDisputeId
    ? report.disputes.find((d) => d.dispute_id === report.collapsedByDisputeId)
    : undefined

  if (report.status === 'redacted') {
    return (
      <GlassCard className="rounded-[24px] p-4">
        <div className="flex items-start gap-3">
          <ShieldOff className="mt-0.5 size-5 shrink-0 text-neutral-500" />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs text-neutral-500">
              <span>区块 #{report.seq} · 合规脱敏存根</span>
              <span className="font-mono">{report.event_hash.slice(0, 8)}</span>
            </div>
            <p className="text-sm font-medium text-neutral-700 dark:text-neutral-300">
              该报告因触及 GitHub 强制合规条款已由公示维护者离线签名脱敏，原始哈希链完整保留。
            </p>
            {report.tombstone?.public_note && (
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                公开说明：{report.tombstone.public_note}
              </p>
            )}
          </div>
        </div>
      </GlassCard>
    )
  }

  if (report.status === 'collapsed' && !expandedCollapsed) {
    return (
      <GlassCard className="rounded-[24px] p-4">
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-500/18 px-2.5 py-0.5 text-[11px] font-semibold text-orange-800 ring-1 ring-orange-500/35 dark:text-orange-300">
              <AlertTriangle className="size-3" />
              社区合议已折叠（可逆）
            </span>
            <span className="font-mono text-[11px] text-neutral-500">
              #{report.seq} · {report.event_hash.slice(0, 8)}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
            原因：
            {collapsedDispute
              ? `${DISPUTE_REASON_LABELS[collapsedDispute.reason_code]}（支持 ${collapsedDispute.sustainWeight.toFixed(1)} / 驳回 ${collapsedDispute.rejectWeight.toFixed(1)}）`
              : '达到社区折叠阈值'}
            。原文与哈希均未删除，可随时展开查验或投驳回票平反。
          </p>
          <div className="flex items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => setExpandedCollapsed(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-black/[0.07] px-3 text-xs font-medium text-neutral-800 transition hover:bg-black/[0.12] dark:bg-white/[0.1] dark:text-neutral-100"
            >
              <Eye className="size-3.5" />
              展开原文预览
            </button>
            <button
              type="button"
              onClick={() => onSelect(report.report_id)}
              className="inline-flex h-8 items-center gap-1 rounded-full bg-sky-500/15 px-3 text-xs font-medium text-sky-700 transition hover:bg-sky-500/22 dark:text-sky-300"
            >
              进入合议 / 投票
              <ChevronRight className="size-3.5" />
            </button>
          </div>
        </div>
      </GlassCard>
    )
  }

  return (
    <GlassCard
      className="cursor-pointer rounded-[26px] p-4 transition-transform active:scale-[0.99]"
      onClick={() => onSelect(report.report_id)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect(report.report_id)
        }
      }}
    >
      <div className="space-y-3">
        {/* Top metadata row */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${meta.badgeClass}`}
            >
              {meta.label}
            </span>
            <span className="inline-flex items-center rounded-full bg-black/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-neutral-700 dark:bg-white/[0.09] dark:text-neutral-200">
              {CATEGORY_LABELS[report.category]}
            </span>
            <span className="max-w-[130px] truncate rounded-full bg-indigo-500/12 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
              {report.subject}
            </span>
          </div>

          <span className="inline-flex items-center gap-0.5 font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
            <Hash className="size-3 opacity-70" />
            {String(report.seq).padStart(3, '0')}·{report.event_hash.slice(0, 6)}
          </span>
        </div>

        {/* Title & summary */}
        <div className="space-y-1">
          <h3 className="text-[16px] leading-snug font-semibold text-neutral-950 dark:text-white">
            {report.title}
          </h3>
          <p className="line-clamp-2 text-[13px] leading-relaxed text-neutral-600 dark:text-neutral-300">
            {report.summary}
          </p>
        </div>

        {/* Confidence bar */}
        <ConfidenceMeter confidence={report.confidence} status={report.status} compact />

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-black/[0.06] pt-2.5 text-[11.5px] text-neutral-500 dark:border-white/[0.08] dark:text-neutral-400">
          <div className="flex min-w-0 items-center gap-2">
            <img
              src={report.author.avatar_url}
              alt={report.author.github_login}
              className="size-5 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/20"
              loading="lazy"
            />
            <span className="truncate font-medium text-neutral-700 dark:text-neutral-200">
              @{report.author.github_login}
            </span>
            <span>·</span>
            <span className="shrink-0">{formatRelativeTime(report.timestamp)}</span>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {report.addenda.length > 0 && (
              <span className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-300">
                <MessageSquarePlus className="size-3.5" />
                {report.addenda.length} 补充
              </span>
            )}
            {report.activeDisputeCount > 0 && (
              <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-300">
                <AlertTriangle className="size-3.5" />
                合议中
              </span>
            )}
            <ChevronRight className="size-4 opacity-50" />
          </div>
        </div>
      </div>
    </GlassCard>
  )
}

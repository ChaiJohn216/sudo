import type { ConfidenceSummary, ReportStatus } from '@ireport/core'
import { Info } from 'lucide-react'
import { GlassCounter } from '@/components/liquid-glass'
import {
  GlassPopover,
  GlassPopoverClose,
  GlassPopoverContent,
  GlassPopoverTitle,
  GlassPopoverTrigger,
} from '@/components/liquid-glass/glass-popover'
import { STATUS_META } from '@/lib/api'

export function ConfidenceMeter({
  confidence,
  status,
  weightPolicyLabel,
  compact = false,
}: {
  confidence: ConfidenceSummary
  status: ReportStatus
  weightPolicyLabel?: string
  compact?: boolean
}) {
  const pct = Math.round(confidence.score * 100)
  const meta = STATUS_META[status]
  const total = confidence.totalWeight

  const credPct = total > 0 ? (confidence.credibleWeight / total) * 100 : 0
  const uncPct = total > 0 ? (confidence.uncertainWeight / total) * 100 : 0
  const dispPct = total > 0 ? (confidence.disputedWeight / total) * 100 : 0

  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-1.5">
          <span className="inline-flex items-baseline text-lg font-bold tracking-tight text-neutral-950 dark:text-white">
            <GlassCounter value={pct} />
            <span className="ml-0.5 text-xs font-semibold opacity-75">%</span>
          </span>
          <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
            社区置信度
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-xs text-neutral-500 dark:text-neutral-400">
            权重票 <strong className="font-semibold text-neutral-800 dark:text-neutral-100">{total.toFixed(1)}</strong>
          </span>

          {!compact && (
            <GlassPopover from="top">
              <GlassPopoverTrigger
                aria-label="查看置信度公式"
                className="inline-flex size-7 items-center justify-center rounded-full text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"
              >
                <Info className="size-3.5" />
              </GlassPopoverTrigger>
              <GlassPopoverContent over="edge" side="bottom" className="w-72 p-4 text-left">
                <GlassPopoverTitle className="text-sm font-semibold">
                  开源透明置信度公式
                </GlassPopoverTitle>
                <p className="mt-1.5 text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
                  采用贝叶斯中性先验平滑（先验强度 m = {confidence.priorStrength}），避免单人刷票立即虚高至 100%：
                </p>
                <div className="mt-2 rounded-xl bg-black/[0.06] px-2.5 py-2 font-mono text-[11px] text-neutral-800 dark:bg-white/[0.08] dark:text-neutral-200">
                  score = (可信 + 0.5×存疑 + 0.5×m) / (总权重 + m)
                </div>
                <p className="mt-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                  当前策略：{weightPolicyLabel ?? 'v1 社区均权 (1.0x)'} · 未来将接入 Codex / Gemini / Claude Code 抗水军加权。
                </p>
                <div className="mt-3 flex justify-end">
                  <GlassPopoverClose variant="quiet" className="px-3 py-1 text-xs">
                    知道了
                  </GlassPopoverClose>
                </div>
              </GlassPopoverContent>
            </GlassPopover>
          )}
        </div>
      </div>

      {/* Main damped confidence bar */}
      <div className="relative h-2 w-full overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.1]">
        <div
          className={`h-full rounded-full transition-all duration-500 ${meta.barClass}`}
          style={{ width: `${Math.max(4, pct)}%` }}
        />
      </div>

      {/* Tri-state vote weight breakdown */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-neutral-600 dark:text-neutral-400">
        <span className="inline-flex items-center gap-1">
          <span className="size-1.5 rounded-full bg-emerald-500" />
          可信 {confidence.credibleWeight.toFixed(1)}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-1.5 rounded-full bg-amber-500" />
          存疑 {confidence.uncertainWeight.toFixed(1)}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-1.5 rounded-full bg-rose-500" />
          不实 {confidence.disputedWeight.toFixed(1)}
        </span>
        {!compact && total > 0 && (
          <div className="mt-1 flex h-1.5 w-full overflow-hidden rounded-full bg-black/5 dark:bg-white/10">
            {credPct > 0 && <div className="bg-emerald-500" style={{ width: `${credPct}%` }} />}
            {uncPct > 0 && <div className="bg-amber-400" style={{ width: `${uncPct}%` }} />}
            {dispPct > 0 && <div className="bg-rose-500" style={{ width: `${dispPct}%` }} />}
          </div>
        )}
      </div>
    </div>
  )
}

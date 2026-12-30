import {
  diffArticleDocuments,
  type SentenceAggregate,
} from '@ireport/core'
import { Check, Link2, MessageSquareWarning } from 'lucide-react'
import { useMemo } from 'react'
import { InlineDiffSpans } from './MarkdownDiffView'

export interface CarryoverPickerProps {
  baseMarkdown: string
  nextMarkdown: string
  /** Direct (or effective) aggregates keyed by old sentence hash */
  aggregatesByHash: Readonly<Record<string, SentenceAggregate>>
  /** Set of `${fromHash}->${toHash}` keys the author opted in to keep */
  selectedKeys: ReadonlySet<string>
  onToggle: (fromHash: string, toHash: string, nextChecked: boolean) => void
  title?: string
}

export function carryoverPairKey(fromHash: string, toHash: string): string {
  return `${fromHash}->${toHash}`
}

/**
 * Surfaces every modified sentence that has existing reader comments and lets the author
 * explicitly opt-in (default OFF) to carry old comments forward to the edited sentence.
 */
export function CarryoverPicker({
  baseMarkdown,
  nextMarkdown,
  aggregatesByHash,
  selectedKeys,
  onToggle,
  title,
}: CarryoverPickerProps) {
  const { commentedPairs, commentedDeletedCount } = useMemo(() => {
    const diff = diffArticleDocuments(baseMarkdown, nextMarkdown)
    const pairs = diff.modifiedPairs
      .map((pair) => ({
        pair,
        agg: aggregatesByHash[pair.oldSentence.hash],
      }))
      .filter((entry): entry is { pair: typeof entry.pair; agg: SentenceAggregate } =>
        Boolean(entry.agg && entry.agg.comment_count > 0),
      )

    let deletedWithComments = 0
    for (const delS of diff.deletedSentences) {
      const agg = aggregatesByHash[delS.hash]
      if (agg && agg.comment_count > 0) deletedWithComments++
    }
    return { commentedPairs: pairs, commentedDeletedCount: deletedWithComments }
  }, [baseMarkdown, nextMarkdown, aggregatesByHash])

  if (commentedPairs.length === 0 && commentedDeletedCount === 0) {
    return null
  }

  return (
    <div
      data-carryover-picker="true"
      className="space-y-3 rounded-[24px] border border-amber-500/35 bg-amber-500/[0.08] p-4 dark:border-amber-400/30 dark:bg-amber-500/[0.1]"
    >
      <div className="flex items-start gap-2">
        <MessageSquareWarning className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-300" />
        <div className="min-w-0 space-y-1">
          <h3 className="text-xs font-bold text-amber-950 dark:text-amber-100">
            {title ?? `检测到 ${commentedPairs.length} 处带读者评论的句子被修改`}
          </h3>
          <p className="text-[11px] leading-relaxed text-amber-900/85 dark:text-amber-200/85">
            为防止语义修改误导读者，旧评论默认保留在原句历史中（可在「编辑历史 Diff」查看）。如仅为修错别字或润色且原意未变，可勾选将评论同步指向新句（评议内仍会透明注明原句）。
          </p>
        </div>
      </div>

      {commentedPairs.length > 0 && (
        <div className="space-y-2">
          {commentedPairs.map(({ pair, agg }) => {
            const key = carryoverPairKey(pair.oldSentence.hash, pair.newSentence.hash)
            const checked = selectedKeys.has(key)
            return (
              <div
                key={key}
                data-carryover-item={key}
                className={`space-y-2 rounded-2xl border p-3 transition ${
                  checked
                    ? 'border-sky-500/50 bg-white/90 dark:border-sky-400/45 dark:bg-neutral-900/85'
                    : 'border-black/8 bg-white/75 dark:border-white/10 dark:bg-neutral-900/65'
                }`}
              >
                <div className="text-xs leading-relaxed break-words text-neutral-800 dark:text-neutral-100">
                  <InlineDiffSpans segments={pair.inlineDiff} />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <span className="font-mono text-[10.5px] text-neutral-600 dark:text-neutral-300">
                    原句已有 {agg.comment_count} 条评议（👍 {agg.agree} · 👎 {agg.argue}）
                  </span>

                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    data-carryover-toggle={key}
                    onClick={() => onToggle(pair.oldSentence.hash, pair.newSentence.hash, !checked)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      checked
                        ? 'bg-sky-600 text-white shadow-xs hover:bg-sky-500'
                        : 'bg-black/[0.06] text-neutral-700 hover:bg-black/[0.11] dark:bg-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.16]'
                    }`}
                  >
                    {checked ? <Check className="size-3" /> : <Link2 className="size-3" />}
                    <span>{checked ? '已选：保留原评论' : '保留原评论到新句'}</span>
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {commentedDeletedCount > 0 && (
        <p className="text-[11px] text-amber-900/80 dark:text-amber-200/80">
          另有 {commentedDeletedCount} 处被整句删除的带评论句子，其评论将保留在「编辑历史 Diff」的划线原句中供溯源。
        </p>
      )}
    </div>
  )
}

import {
  diffArticleDocuments,
  parseArticleBlocks,
  type AnnotationStance,
  type AnnotationState,
  type ArticleBlock,
  type CodeLineDiff,
  type DiffBlock,
  type Sentence,
  type SentenceAggregate,
  type SentenceCarryover,
  type SentenceDiffOp,
  type StickerSeed,
} from '@ireport/core'
import { Link2, MessageSquare, ThumbsDown, ThumbsUp, X } from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { parseInlineMarkdown, renderInlineTokens } from '@/components/SafeMarkdown'
import { InlineDiffSpans } from '@/components/reader/MarkdownDiffView'
import { SentenceStickerOverlay } from '@/components/reader/SentenceStickerOverlay'
import { useIsDark } from '@/components/reader/useIsDark'
import { MAX_SENTENCE_STICKERS, collectStickerSeeds } from '@/lib/article-api'
import { getSentenceHighlightStyle } from '@/lib/highlight'
import {
  isSelectionInsideContainer,
  measureSelectionRanges,
  pickSentence,
  snapSelectionToElement,
} from '@/lib/selection'

export interface ArticleBodyProps {
  markdown: string
  revisionSeq: number
  sentenceAggregates: readonly SentenceAggregate[]
  annotations: readonly AnnotationState[]
  /** When true + compareBaseMarkdown is provided, renders GitHub-style inline diff with red strike-through & green highlight */
  showDiff?: boolean
  compareBaseMarkdown?: string
  compareBaseRevisionSeq?: number
  /** Direct (non-carried-over) aggregates by sentence_hash so deleted/replaced old sentences keep their exact historical comment badges */
  directAggregatesByHash?: Readonly<Record<string, SentenceAggregate>>
  /** Resolved annotations per effective sentence hash (so carried-over emoji stickers also render on new sentences) */
  annotationsByEffectiveHash?: Readonly<Record<string, readonly AnnotationState[]>>
  /** Author-approved carryovers targeting sentences in this revision */
  carriedOverTargets?: Readonly<Record<string, ReadonlyArray<SentenceCarryover & { revision_seq: number }>>>
  onStartAnnotate: (sentence: Sentence, stance: AnnotationStance) => void
  onOpenThread: (sentence: Sentence) => void
  onOpenHistoricalThread?: (sentence: Sentence, originRevisionSeq: number) => void
}

interface FloatingBarPosition {
  top: number
  left: number
}

function needsSpaceBetween(prev: Sentence, next: Sentence): boolean {
  return (
    /[A-Za-z0-9.!?;:"')\]`]$/.test(prev.raw) ||
    /^[A-Za-z0-9"'(\[`]/.test(next.raw)
  )
}

export function ArticleBody({
  markdown,
  revisionSeq,
  sentenceAggregates,
  annotations,
  showDiff = false,
  compareBaseMarkdown,
  compareBaseRevisionSeq,
  directAggregatesByHash,
  annotationsByEffectiveHash,
  carriedOverTargets,
  onStartAnnotate,
  onOpenThread,
  onOpenHistoricalThread,
}: ArticleBodyProps) {
  const isDark = useIsDark()
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const isSnappingRef = useRef(false)
  const lastDragSnapAtRef = useRef(0)

  const [selectedSentence, setSelectedSentence] = useState<Sentence | null>(null)
  const [floatPos, setFloatPos] = useState<FloatingBarPosition | null>(null)

  const diffActive = Boolean(showDiff && compareBaseMarkdown !== undefined)
  const blocks = useMemo<ArticleBlock[]>(() => parseArticleBlocks(markdown), [markdown])
  const diffResult = useMemo(
    () => (diffActive && compareBaseMarkdown !== undefined ? diffArticleDocuments(compareBaseMarkdown, markdown) : null),
    [diffActive, compareBaseMarkdown, markdown],
  )

  const sentenceByIndex = useMemo(() => {
    const map = new Map<number, Sentence>()
    for (const block of blocks) {
      if (block.type === 'heading' || block.type === 'paragraph') {
        for (const s of block.sentences) map.set(s.index, s)
      } else if (block.type === 'list') {
        for (const item of block.items) {
          for (const s of item.sentences) map.set(s.index, s)
        }
      }
    }
    return map
  }, [blocks])

  const aggregateByHash = useMemo(() => {
    const map = new Map<string, SentenceAggregate>()
    for (const agg of sentenceAggregates) {
      map.set(agg.sentence_hash, agg)
    }
    return map
  }, [sentenceAggregates])

  const stickersBySentenceHash = useMemo(() => {
    const result = new Map<string, StickerSeed[]>()
    if (annotationsByEffectiveHash) {
      for (const [hash, anns] of Object.entries(annotationsByEffectiveHash)) {
        const seeds = collectStickerSeeds(
          anns.map((a) => a.reactions),
          MAX_SENTENCE_STICKERS,
        )
        if (seeds.length > 0) {
          result.set(hash, seeds)
        }
      }
      return result
    }
    const grouped = new Map<string, AnnotationState[]>()
    for (const ann of annotations) {
      const list = grouped.get(ann.sentence_hash)
      if (list) list.push(ann)
      else grouped.set(ann.sentence_hash, [ann])
    }
    for (const [hash, anns] of grouped) {
      const seeds = collectStickerSeeds(
        anns.map((a) => a.reactions),
        MAX_SENTENCE_STICKERS,
      )
      if (seeds.length > 0) {
        result.set(hash, seeds)
      }
    }
    return result
  }, [annotations, annotationsByEffectiveHash])

  // Clear selection when switching revision or article content
  useEffect(() => {
    setSelectedSentence(null)
    setFloatPos(null)
  }, [revisionSeq, markdown])

  const computeFloatPos = useCallback((span: HTMLElement): FloatingBarPosition | null => {
    const container = bodyRef.current
    if (!container) return null
    const containerRect = container.getBoundingClientRect()
    const rects = span.getClientRects()
    const targetRect = rects.length > 0 ? rects[0] : span.getBoundingClientRect()
    const rawTop = targetRect.top - containerRect.top - 48
    const top = rawTop < 4 ? targetRect.bottom - containerRect.top + 8 : rawTop
    const center = targetRect.left - containerRect.left + targetRect.width / 2
    const minLeft = Math.min(110, containerRect.width / 2)
    const maxLeft = Math.max(minLeft, containerRect.width - minLeft)
    const left = Math.min(maxLeft, Math.max(minLeft, center))
    return { top, left }
  }, [])

  const clearSelection = useCallback(() => {
    setSelectedSentence(null)
    setFloatPos(null)
  }, [])

  const trySnapActiveSelection = useCallback(() => {
    if (isSnappingRef.current) return
    const container = bodyRef.current
    if (!container || typeof window === 'undefined') return
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return
    if (!isSelectionInsideContainer(sel, container)) return

    const ranges = measureSelectionRanges(sel, container)
    const picked = pickSentence(ranges)
    if (!picked) return

    const sentence = sentenceByIndex.get(picked.index)
    if (!sentence) return

    const span = container.querySelector<HTMLElement>(
      `[data-sidx="${picked.index}"][data-shash="${picked.hash}"]`,
    )
    if (!span) return

    isSnappingRef.current = true
    try {
      snapSelectionToElement(sel, span)
    } finally {
      window.setTimeout(() => {
        isSnappingRef.current = false
      }, 60)
    }

    lastDragSnapAtRef.current = Date.now()
    setSelectedSentence(sentence)
    setFloatPos(computeFloatPos(span))
  }, [computeFloatPos, sentenceByIndex])

  // Listen to document selectionchange (250ms debounce) & pointerup on article body
  useEffect(() => {
    const container = bodyRef.current
    if (!container) return

    let timer: number | undefined

    const onSelectionChange = () => {
      if (isSnappingRef.current) return
      if (timer !== undefined) window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        trySnapActiveSelection()
      }, 250)
    }

    const onPointerUp = () => {
      if (timer !== undefined) {
        window.clearTimeout(timer)
        timer = undefined
      }
      window.requestAnimationFrame(() => {
        trySnapActiveSelection()
      })
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        clearSelection()
      }
    }

    document.addEventListener('selectionchange', onSelectionChange)
    container.addEventListener('pointerup', onPointerUp)
    window.addEventListener('keydown', onKeyDown)

    return () => {
      if (timer !== undefined) window.clearTimeout(timer)
      document.removeEventListener('selectionchange', onSelectionChange)
      container.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [clearSelection, trySnapActiveSelection])

  const handleSentenceClick = (
    e: React.MouseEvent<HTMLSpanElement>,
    sentence: Sentence,
  ) => {
    // Ignore synthetic click immediately following a drag selection snap
    if (Date.now() - lastDragSnapAtRef.current < 320) {
      return
    }
    const sel = window.getSelection()
    if (sel && !sel.isCollapsed && bodyRef.current && isSelectionInsideContainer(sel, bodyRef.current)) {
      return
    }

    const agg = aggregateByHash.get(sentence.hash)
    if (agg && agg.annotation_count > 0) {
      clearSelection()
      onOpenThread(sentence)
      return
    }

    if (
      selectedSentence &&
      selectedSentence.index === sentence.index &&
      selectedSentence.hash === sentence.hash
    ) {
      clearSelection()
      return
    }

    setSelectedSentence(sentence)
    setFloatPos(computeFloatPos(e.currentTarget))
  }

  const handleChooseStance = (stance: AnnotationStance) => {
    if (!selectedSentence) return
    const target = selectedSentence
    clearSelection()
    window.getSelection()?.removeAllRanges()
    onStartAnnotate(target, stance)
  }

  const renderInteractiveSentence = (
    s: Sentence,
    extraClass = '',
    customInner?: React.ReactNode,
  ) => {
    const agg = aggregateByHash.get(s.hash)
    const hlStyle = getSentenceHighlightStyle(
      agg?.agreeRatio,
      agg?.annotation_count ?? 0,
      isDark,
    )
    const isSelected =
      selectedSentence?.index === s.index && selectedSentence?.hash === s.hash
    const carriedSources = carriedOverTargets?.[s.hash]

    return (
      <>
        <span
          data-sidx={s.index}
          data-shash={s.hash}
          style={hlStyle}
          onClick={(e) => handleSentenceClick(e, s)}
          className={`cursor-pointer rounded-[4px] px-[2px] transition-colors duration-150 hover:bg-sky-500/10 dark:hover:bg-sky-400/15 ${extraClass} ${
            isSelected
              ? 'bg-sky-500/18 ring-2 ring-sky-500/70 dark:bg-sky-400/22 dark:ring-sky-400/70'
              : ''
          }`}
        >
          {customInner ??
            renderInlineTokens(parseInlineMarkdown(s.raw), {
              stopLinkPropagation: true,
              inlineImageCard: true,
            })}
        </span>
        {agg && agg.comment_count > 0 && (
          <button
            type="button"
            data-sentence-badge="true"
            aria-label={`${agg.comment_count} 条评论`}
            onClick={(e) => {
              e.stopPropagation()
              clearSelection()
              onOpenThread(s)
            }}
            className="relative z-20 ml-0.5 inline-flex -translate-y-1.5 cursor-pointer items-center justify-center rounded-full border border-black/12 bg-white/90 px-1.5 py-[1px] align-top font-mono text-[10px] leading-tight font-bold text-neutral-800 shadow-xs backdrop-blur-sm transition hover:scale-105 hover:border-sky-500/50 dark:border-white/20 dark:bg-neutral-800/95 dark:text-neutral-100"
          >
            {agg.comment_count}
          </button>
        )}
        {diffActive && carriedSources && carriedSources.length > 0 && (
          <span
            data-carryover-badge="true"
            title="作者在编辑时选择保留了原句评论，点开评论可查看原句对照"
            className="ml-1 inline-flex -translate-y-0.5 items-center gap-0.5 rounded-full bg-sky-500/15 px-1.5 py-[1px] align-middle font-mono text-[9.5px] font-semibold text-sky-700 dark:bg-sky-400/20 dark:text-sky-300"
          >
            <Link2 className="size-2.5" />
            <span>保留原评论</span>
          </span>
        )}
      </>
    )
  }

  const renderHistoricalDeletedSentence = (oldS: Sentence, keyPrefix: string) => {
    const histAgg = directAggregatesByHash?.[oldS.hash]
    const originSeq = compareBaseRevisionSeq ?? revisionSeq
    const openHist = () => {
      clearSelection()
      if (onOpenHistoricalThread) {
        onOpenHistoricalThread(oldS, originSeq)
      } else {
        onOpenThread(oldS)
      }
    }

    return (
      <Fragment key={keyPrefix}>
        <del
          data-diff-op="delete"
          data-historical-shash={oldS.hash}
          onClick={histAgg && histAgg.comment_count > 0 ? openHist : undefined}
          className={`rounded-[4px] bg-rose-500/16 px-1 text-rose-800 line-through decoration-rose-500/85 decoration-[1.5px] dark:bg-rose-500/22 dark:text-rose-200 ${
            histAgg && histAgg.comment_count > 0 ? 'cursor-pointer hover:bg-rose-500/24' : ''
          }`}
        >
          {oldS.text}
        </del>
        {histAgg && histAgg.comment_count > 0 && (
          <button
            type="button"
            data-historical-badge="true"
            aria-label={`查看原句的 ${histAgg.comment_count} 条历史评论`}
            onClick={(e) => {
              e.stopPropagation()
              openHist()
            }}
            className="relative z-20 ml-0.5 inline-flex -translate-y-1 cursor-pointer items-center gap-0.5 rounded-full border border-rose-500/40 bg-rose-50/95 px-1.5 py-[1px] align-top font-mono text-[9.5px] leading-tight font-bold text-rose-700 shadow-xs transition hover:scale-105 dark:border-rose-400/45 dark:bg-rose-950/90 dark:text-rose-200"
          >
            <span>原句</span>
            <span>{histAgg.comment_count}</span>
          </button>
        )}
      </Fragment>
    )
  }

  const renderDiffOps = (ops: readonly SentenceDiffOp[]) => {
    return ops.map((op, idx) => {
      const spacer = idx > 0 ? ' ' : null
      if (op.kind === 'equal') {
        return (
          <Fragment key={`eq-${op.sentence.index}-${op.sentence.hash}`}>
            {spacer}
            {renderInteractiveSentence(op.sentence)}
          </Fragment>
        )
      }
      if (op.kind === 'delete') {
        return (
          <Fragment key={`del-${idx}-${op.oldSentence.hash}`}>
            {spacer}
            {renderHistoricalDeletedSentence(op.oldSentence, `del-el-${idx}`)}
          </Fragment>
        )
      }
      if (op.kind === 'insert') {
        return (
          <Fragment key={`ins-${op.newSentence.index}-${op.newSentence.hash}`}>
            {spacer}
            {renderInteractiveSentence(
              op.newSentence,
              'bg-emerald-500/18 text-emerald-950 ring-1 ring-emerald-500/35 dark:bg-emerald-500/22 dark:text-emerald-100',
            )}
          </Fragment>
        )
      }
      // Modified (replace) sentence pair:
      // Show deleted old sentence with strike-through + its exact historical comment badge (if commented),
      // followed by the updated sentence highlighted with GitHub inline additions & full interactive anchoring!
      const oldHistAgg = directAggregatesByHash?.[op.oldSentence.hash]
      const hasOldComments = Boolean(oldHistAgg && oldHistAgg.comment_count > 0)
      const isCarriedToNew = Boolean(
        carriedOverTargets?.[op.newSentence.hash]?.some(
          (c) => c.from_sentence_hash === op.oldSentence.hash,
        ),
      )

      if (hasOldComments) {
        return (
          <Fragment key={`rep-${idx}-${op.newSentence.hash}`}>
            {spacer}
            <span data-diff-op="replace" className="inline">
              {renderHistoricalDeletedSentence(op.oldSentence, `rep-old-${idx}`)}
              <span className="mx-1 inline-block text-[11px] font-bold text-neutral-400 select-none">
                →
              </span>
              {renderInteractiveSentence(
                op.newSentence,
                `bg-emerald-500/18 text-emerald-950 ring-1 ring-emerald-500/35 dark:bg-emerald-500/22 dark:text-emerald-100${
                  isCarriedToNew ? ' ring-sky-500/45' : ''
                }`,
              )}
            </span>
          </Fragment>
        )
      }

      // When old sentence had no historical comments, render sleek GitHub inline token diff (deleted tokens struck-through, inserted tokens highlighted)
      // while keeping the new sentence clickable for fresh annotations!
      const deletedAndEqualOld = op.inlineDiff.filter((seg) => seg.op !== 'insert')
      const hasInlineDeletions = deletedAndEqualOld.some((seg) => seg.op === 'delete')
      return (
        <Fragment key={`rep-${idx}-${op.newSentence.hash}`}>
          {spacer}
          <span data-diff-op="replace" className="inline">
            {renderInteractiveSentence(
              op.newSentence,
              hasInlineDeletions ? '' : 'bg-emerald-500/18 ring-1 ring-emerald-500/35 dark:bg-emerald-500/22',
              <InlineDiffSpans segments={op.inlineDiff} />,
            )}
          </span>
        </Fragment>
      )
    })
  }

  const renderDiffCodeBlock = (
    lang: string,
    status: DiffBlock['status'],
    lines: readonly CodeLineDiff[],
  ) => (
    <div
      className={`max-w-full overflow-hidden rounded-2xl ring-1 ${
        status === 'added'
          ? 'ring-emerald-500/50'
          : status === 'removed'
            ? 'ring-rose-500/50'
            : status === 'modified'
              ? 'ring-amber-500/45'
              : 'ring-white/10'
      }`}
    >
      <div className="flex items-center justify-between border-b border-white/10 bg-neutral-900 px-3.5 py-1.5 font-mono text-[10.5px] text-neutral-400">
        <span>{lang || 'code'}</span>
        {status !== 'equal' && (
          <span
            className={
              status === 'added'
                ? 'text-emerald-400'
                : status === 'removed'
                  ? 'text-rose-400'
                  : 'text-amber-300'
            }
          >
            {status === 'added' ? '+ 新增代码块' : status === 'removed' ? '- 删除代码块' : '~ 代码变更'}
          </span>
        )}
      </div>
      <pre className="max-w-full overflow-x-auto bg-neutral-950/92 py-2.5 font-mono text-xs leading-relaxed text-sky-100">
        <code>
          {lines.map((l, lIdx) => (
            <div
              key={lIdx}
              className={`px-3.5 ${
                l.op === 'delete'
                  ? 'bg-rose-500/22 text-rose-200 line-through decoration-rose-400/80'
                  : l.op === 'insert'
                    ? 'bg-emerald-500/22 text-emerald-200'
                    : ''
              }`}
            >
              <span className="mr-2 inline-block w-3 select-none opacity-65">
                {l.op === 'delete' ? '-' : l.op === 'insert' ? '+' : ' '}
              </span>
              {l.line || ' '}
            </div>
          ))}
        </code>
      </pre>
    </div>
  )

  const renderSentences = (sentences: readonly Sentence[]) => {
    return sentences.map((s, idx) => {
      const prev = idx > 0 ? sentences[idx - 1] : null
      const addLeadingSpace = prev ? needsSpaceBetween(prev, s) : false

      return (
        <Fragment key={`${s.index}-${s.hash}`}>
          {addLeadingSpace && ' '}
          {renderInteractiveSentence(s)}
        </Fragment>
      )
    })
  }

  const selectedAggregate = selectedSentence
    ? aggregateByHash.get(selectedSentence.hash)
    : undefined

  const totalSentenceStickers = useMemo(() => {
    let total = 0
    for (const seeds of stickersBySentenceHash.values()) {
      total += seeds.length
    }
    return total
  }, [stickersBySentenceHash])

  const stickerLayoutKey = `${revisionSeq}:${diffActive ? 'diff' : 'clean'}:${compareBaseRevisionSeq ?? 0}:${annotations.length}:${stickersBySentenceHash.size}:${totalSentenceStickers}:${isDark ? 'd' : 'l'}`

  return (
    <div className="relative">
      <div
        ref={bodyRef}
        data-article-body="true"
        className="relative isolate min-w-0 break-words"
      >
        {/* Translucent randomly placed & rotated emoji stickers behind sentence text */}
        <SentenceStickerOverlay
          containerRef={bodyRef}
          stickersBySentenceHash={stickersBySentenceHash}
          layoutKey={stickerLayoutKey}
        />

        {/* Floating glass thumb bar near selected sentence */}
        {selectedSentence && floatPos && (
          <div
            role="toolbar"
            aria-label="选中句子快捷评议"
            style={{
              top: `${floatPos.top}px`,
              left: `${floatPos.left}px`,
              transform: 'translateX(-50%)',
            }}
            className="absolute z-30 flex max-w-[calc(100%-8px)] items-center gap-1 rounded-full border border-white/55 bg-white/90 px-1.5 py-1 shadow-xl backdrop-blur-2xl dark:border-white/18 dark:bg-neutral-900/92"
          >
            <button
              type="button"
              onClick={() => handleChooseStance('agree')}
              aria-label="赞同该句"
              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 text-xs font-semibold whitespace-nowrap text-emerald-700 transition hover:bg-emerald-500/25 active:scale-95 dark:bg-emerald-500/20 dark:text-emerald-300"
            >
              <ThumbsUp className="size-3.5" />
              <span>赞同</span>
            </button>
            <button
              type="button"
              onClick={() => handleChooseStance('argue')}
              aria-label="反对该句"
              className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-rose-500/15 px-2.5 text-xs font-semibold whitespace-nowrap text-rose-700 transition hover:bg-rose-500/25 active:scale-95 dark:bg-rose-500/20 dark:text-rose-300"
            >
              <ThumbsDown className="size-3.5" />
              <span>反对</span>
            </button>
            {selectedAggregate && selectedAggregate.comment_count > 0 && (
              <button
                type="button"
                onClick={() => {
                  const target = selectedSentence
                  clearSelection()
                  onOpenThread(target)
                }}
                aria-label={`查看 ${selectedAggregate.comment_count} 条评论`}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-black/[0.06] px-2.5 text-xs font-semibold whitespace-nowrap text-neutral-700 transition hover:bg-black/[0.1] dark:bg-white/[0.1] dark:text-neutral-200"
              >
                <MessageSquare className="size-3.5" />
                <span>{selectedAggregate.comment_count}</span>
              </button>
            )}
            <button
              type="button"
              onClick={clearSelection}
              aria-label="取消选句"
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full text-neutral-500 transition hover:bg-black/[0.06] hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-white/[0.1] dark:hover:text-white"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}

        {/* Article blocks (clean reading mode OR inline GitHub-style Diff mode) */}
        <div
          data-diff-mode={diffActive ? 'on' : 'off'}
          className="relative z-10 space-y-3.5 text-[15px] leading-[1.85] text-neutral-800 dark:text-neutral-200"
        >
          {diffResult
            ? diffResult.blocks.map((block, bIdx) => {
                const blockBorder =
                  block.status === 'added'
                    ? 'rounded-r-xl border-l-3 border-emerald-500 bg-emerald-500/[0.06] py-1 pr-2.5 pl-3'
                    : block.status === 'removed'
                      ? 'rounded-r-xl border-l-3 border-rose-500 bg-rose-500/[0.06] py-1 pr-2.5 pl-3'
                      : block.status === 'modified'
                        ? 'rounded-r-xl border-l-3 border-amber-500/75 bg-amber-500/[0.03] py-1 pr-2.5 pl-3'
                        : ''

                switch (block.type) {
                  case 'heading': {
                    const content = renderDiffOps(block.ops)
                    if (block.level === 1) {
                      return (
                        <h2
                          key={bIdx}
                          className={`pt-2 text-lg leading-snug font-bold text-neutral-950 dark:text-white ${blockBorder}`}
                        >
                          {content}
                        </h2>
                      )
                    }
                    if (block.level === 2) {
                      return (
                        <h3
                          key={bIdx}
                          className={`pt-1.5 text-base leading-snug font-bold text-neutral-950 dark:text-white ${blockBorder}`}
                        >
                          {content}
                        </h3>
                      )
                    }
                    return (
                      <h4
                        key={bIdx}
                        className={`pt-1 text-[15px] leading-snug font-semibold text-neutral-900 dark:text-neutral-100 ${blockBorder}`}
                      >
                        {content}
                      </h4>
                    )
                  }
                  case 'codeblock':
                    return <div key={bIdx}>{renderDiffCodeBlock(block.lang, block.status, block.lines)}</div>
                  case 'list': {
                    const ListTag = block.ordered ? 'ol' : 'ul'
                    const listClass = block.ordered
                      ? 'list-decimal space-y-1.5 pl-5'
                      : 'list-disc space-y-1.5 pl-5'
                    return (
                      <ListTag key={bIdx} className={`${listClass} ${blockBorder}`}>
                        {block.items.map((item, iIdx) => (
                          <li key={iIdx}>{renderDiffOps(item.ops)}</li>
                        ))}
                      </ListTag>
                    )
                  }
                  case 'paragraph':
                    if (block.blockquote) {
                      return (
                        <blockquote
                          key={bIdx}
                          className={`rounded-r-xl border-l-3 border-sky-500/60 bg-black/[0.03] py-2 pr-3 pl-3.5 text-neutral-700 dark:bg-white/[0.04] dark:text-neutral-300 ${blockBorder}`}
                        >
                          {renderDiffOps(block.ops)}
                        </blockquote>
                      )
                    }
                    return (
                      <p key={bIdx} className={blockBorder}>
                        {renderDiffOps(block.ops)}
                      </p>
                    )
                }
              })
            : blocks.map((block, bIdx) => {
            switch (block.type) {
              case 'heading': {
                const content = renderSentences(block.sentences)
                if (block.level === 1) {
                  return (
                    <h2
                      key={bIdx}
                      className="pt-2 text-lg leading-snug font-bold text-neutral-950 dark:text-white"
                    >
                      {content}
                    </h2>
                  )
                }
                if (block.level === 2) {
                  return (
                    <h3
                      key={bIdx}
                      className="pt-1.5 text-base leading-snug font-bold text-neutral-950 dark:text-white"
                    >
                      {content}
                    </h3>
                  )
                }
                return (
                  <h4
                    key={bIdx}
                    className="pt-1 text-[15px] leading-snug font-semibold text-neutral-900 dark:text-neutral-100"
                  >
                    {content}
                  </h4>
                )
              }

              case 'codeblock':
                return (
                  <div key={bIdx} className="max-w-full overflow-hidden rounded-2xl">
                    {block.lang && (
                      <div className="flex items-center justify-between border-b border-white/10 bg-neutral-900 px-3.5 py-1.5 font-mono text-[10.5px] text-neutral-400">
                        <span>{block.lang}</span>
                      </div>
                    )}
                    <pre className="max-w-full overflow-x-auto bg-neutral-950/92 p-3.5 font-mono text-xs leading-relaxed text-sky-100 ring-1 ring-white/10">
                      <code>{block.code}</code>
                    </pre>
                  </div>
                )

              case 'list': {
                const ListTag = block.ordered ? 'ol' : 'ul'
                const listClass = block.ordered
                  ? 'list-decimal space-y-1.5 pl-5'
                  : 'list-disc space-y-1.5 pl-5'
                return (
                  <ListTag key={bIdx} className={listClass}>
                    {block.items.map((item, iIdx) => (
                      <li key={iIdx}>{renderSentences(item.sentences)}</li>
                    ))}
                  </ListTag>
                )
              }

              case 'paragraph':
                if (block.blockquote) {
                  return (
                    <blockquote
                      key={bIdx}
                      className="rounded-r-xl border-l-3 border-sky-500/60 bg-black/[0.03] py-2 pr-3 pl-3.5 text-neutral-700 dark:bg-white/[0.04] dark:text-neutral-300"
                    >
                      {renderSentences(block.sentences)}
                    </blockquote>
                  )
                }
                return <p key={bIdx}>{renderSentences(block.sentences)}</p>
            }
          })}
        </div>
      </div>

      {/* Mobile bottom action bar fixed above safe-area */}
      {selectedSentence && (
        <div
          role="region"
          aria-label="移动端逐句表态操作条"
          className="fixed inset-x-0 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-40 mx-auto w-full max-w-[444px] px-3"
        >
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-white/55 bg-white/92 px-3 py-2.5 shadow-2xl ring-1 ring-black/10 backdrop-blur-2xl dark:border-white/18 dark:bg-neutral-900/94 dark:ring-white/12">
            <div className="min-w-0 flex-1">
              <p className="text-[10.5px] font-semibold text-neutral-500 dark:text-neutral-400">
                已选第 {selectedSentence.index + 1} 句
              </p>
              <p className="truncate text-xs font-medium text-neutral-900 dark:text-neutral-100">
                “{selectedSentence.text}”
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleChooseStance('agree')}
                aria-label="赞同所选句子"
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-emerald-600 px-3 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-500 active:scale-95"
              >
                <ThumbsUp className="size-3.5" />
                <span>赞同</span>
              </button>
              <button
                type="button"
                onClick={() => handleChooseStance('argue')}
                aria-label="反对所选句子"
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-rose-600 px-3 text-xs font-semibold text-white shadow-xs transition hover:bg-rose-500 active:scale-95"
              >
                <ThumbsDown className="size-3.5" />
                <span>反对</span>
              </button>
              <button
                type="button"
                onClick={clearSelection}
                aria-label="关闭选句操作条"
                className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full bg-black/[0.06] text-neutral-600 transition hover:bg-black/[0.12] dark:bg-white/[0.1] dark:text-neutral-300"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

import {
  parseArticleBlocks,
  type AnnotationStance,
  type AnnotationState,
  type ArticleBlock,
  type Sentence,
  type SentenceAggregate,
  type StickerSeed,
} from '@ireport/core'
import { MessageSquare, ThumbsDown, ThumbsUp, X } from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { parseInlineMarkdown, renderInlineTokens } from '@/components/SafeMarkdown'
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
  onStartAnnotate: (sentence: Sentence, stance: AnnotationStance) => void
  onOpenThread: (sentence: Sentence) => void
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
  onStartAnnotate,
  onOpenThread,
}: ArticleBodyProps) {
  const isDark = useIsDark()
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const isSnappingRef = useRef(false)
  const lastDragSnapAtRef = useRef(0)

  const [selectedSentence, setSelectedSentence] = useState<Sentence | null>(null)
  const [floatPos, setFloatPos] = useState<FloatingBarPosition | null>(null)

  const blocks = useMemo<ArticleBlock[]>(() => parseArticleBlocks(markdown), [markdown])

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
    const grouped = new Map<string, AnnotationState[]>()
    for (const ann of annotations) {
      const list = grouped.get(ann.sentence_hash)
      if (list) list.push(ann)
      else grouped.set(ann.sentence_hash, [ann])
    }
    const result = new Map<string, StickerSeed[]>()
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
  }, [annotations])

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

  const renderSentences = (sentences: readonly Sentence[]) => {
    return sentences.map((s, idx) => {
      const agg = aggregateByHash.get(s.hash)
      const hlStyle = getSentenceHighlightStyle(
        agg?.agreeRatio,
        agg?.annotation_count ?? 0,
        isDark,
      )
      const isSelected =
        selectedSentence?.index === s.index && selectedSentence?.hash === s.hash
      const prev = idx > 0 ? sentences[idx - 1] : null
      const addLeadingSpace = prev ? needsSpaceBetween(prev, s) : false

      return (
        <Fragment key={`${s.index}-${s.hash}`}>
          {addLeadingSpace && ' '}
          <span
            data-sidx={s.index}
            data-shash={s.hash}
            style={hlStyle}
            onClick={(e) => handleSentenceClick(e, s)}
            className={`cursor-pointer rounded-[3px] px-[1px] transition-colors duration-150 hover:bg-sky-500/10 dark:hover:bg-sky-400/15 ${
              isSelected
                ? 'bg-sky-500/18 ring-2 ring-sky-500/70 dark:bg-sky-400/22 dark:ring-sky-400/70'
                : ''
            }`}
          >
            {renderInlineTokens(parseInlineMarkdown(s.raw), {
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

  const stickerLayoutKey = `${revisionSeq}:${annotations.length}:${stickersBySentenceHash.size}:${totalSentenceStickers}:${isDark ? 'd' : 'l'}`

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

        {/* Article blocks */}
        <div className="relative z-10 space-y-3.5 text-[15px] leading-[1.85] text-neutral-800 dark:text-neutral-200">
          {blocks.map((block, bIdx) => {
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

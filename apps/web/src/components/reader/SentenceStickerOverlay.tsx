import { REACTION_EMOJI_GLYPHS, stickerLayout, type StickerSeed } from '@ireport/core'
import { useCallback, useEffect, useState, type RefObject } from 'react'
import { MAX_SENTENCE_STICKERS } from '@/lib/article-api'
import { resolveStickerOpacity, useStickerOpacity } from '@/lib/sticker-opacity'

interface PositionedSticker {
  key: string
  emoji: StickerSeed['emoji']
  glyph: string
  left: number
  top: number
  rotate: number
  scale: number
  jitterOpacity: number
}

export interface SentenceStickerOverlayProps {
  containerRef: RefObject<HTMLElement | null>
  /** Map of sentence_hash -> StickerSeed[] (from reactions on annotations of that sentence) */
  stickersBySentenceHash: ReadonlyMap<string, readonly StickerSeed[]>
  /** Triggers re-measurement when article revision or content changes */
  layoutKey: string
}

/**
 * Measures every highlighted sentence `<span data-sidx data-shash>` via
 * `span.getClientRects()` and overlays translucent randomly placed & rotated
 * emoji stickers directly on the sentence's highlighter rects (`pointer-events: none`,
 * max 12 per sentence, recomputed on ResizeObserver, window resize, and `document.fonts.ready`).
 */
export function SentenceStickerOverlay({
  containerRef,
  stickersBySentenceHash,
  layoutKey,
}: SentenceStickerOverlayProps) {
  const [baseOpacity] = useStickerOpacity()
  const [items, setItems] = useState<PositionedSticker[]>([])

  const recompute = useCallback(() => {
    const container = containerRef.current
    if (!container || stickersBySentenceHash.size === 0) {
      setItems([])
      return
    }

    const containerRect = container.getBoundingClientRect()
    if (containerRect.width <= 0 || containerRect.height <= 0) {
      return
    }

    const spans = container.querySelectorAll<HTMLElement>('[data-sidx][data-shash]')
    const next: PositionedSticker[] = []

    for (const span of spans) {
      const hash = span.dataset.shash
      const sidx = span.dataset.sidx ?? '0'
      if (!hash) continue

      const seeds = stickersBySentenceHash.get(hash)
      if (!seeds || seeds.length === 0) continue

      const rects = Array.from(span.getClientRects()).filter(
        (r) => r.width > 2 && r.height > 2,
      )
      if (rects.length === 0) continue

      const capped = seeds.slice(0, MAX_SENTENCE_STICKERS)
      for (let i = 0; i < capped.length; i++) {
        const seed = capped[i]
        const layout = stickerLayout(seed.seedHex, i)
        const rect = rects[i % rects.length]
        const left = rect.left - containerRect.left + layout.x * rect.width
        const top = rect.top - containerRect.top + layout.y * rect.height

        next.push({
          key: `${sidx}:${hash}:${seed.seedHex}:${seed.emoji}:${i}`,
          emoji: seed.emoji,
          glyph: REACTION_EMOJI_GLYPHS[seed.emoji],
          left,
          top,
          rotate: layout.rotate,
          scale: layout.scale,
          jitterOpacity: layout.opacity,
        })
      }
    }

    setItems(next)
  }, [containerRef, stickersBySentenceHash])

  useEffect(() => {
    let rafId = window.requestAnimationFrame(recompute)

    const onResize = () => {
      window.cancelAnimationFrame(rafId)
      rafId = window.requestAnimationFrame(recompute)
    }

    window.addEventListener('resize', onResize)

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      ro = new ResizeObserver(onResize)
      ro.observe(containerRef.current)
    }

    let cancelled = false
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) onResize()
      })
    }

    return () => {
      cancelled = true
      window.cancelAnimationFrame(rafId)
      window.removeEventListener('resize', onResize)
      ro?.disconnect()
    }
  }, [recompute, containerRef, layoutKey])

  if (items.length === 0) return null

  return (
    <div
      aria-hidden="true"
      data-sentence-sticker-overlay="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden select-none"
    >
      {items.map((item) => (
        <span
          key={item.key}
          data-sticker-emoji={item.emoji}
          style={{
            position: 'absolute',
            left: `${item.left.toFixed(1)}px`,
            top: `${item.top.toFixed(1)}px`,
            transform: `translate(-50%, -50%) rotate(${item.rotate}deg) scale(${item.scale})`,
            opacity: resolveStickerOpacity(baseOpacity, item.jitterOpacity),
            fontSize: '18px',
            lineHeight: 1,
          }}
        >
          {item.glyph}
        </span>
      ))}
    </div>
  )
}

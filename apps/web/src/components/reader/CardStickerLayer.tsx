import { REACTION_EMOJI_GLYPHS, stickerLayout, type StickerSeed } from '@ireport/core'
import { MAX_CARD_STICKERS } from '@/lib/article-api'
import { resolveStickerOpacity, useStickerOpacity } from '@/lib/sticker-opacity'

export interface CardStickerLayerProps {
  stickers: readonly StickerSeed[]
}

/**
 * Translucent, randomly placed & rotated background emoji stickers rendered
 * behind a commented parent card (`position: relative`, sticker layer `z-0`,
 * content `z-10`, max 8 per card per SPEC §7).
 */
export function CardStickerLayer({ stickers }: CardStickerLayerProps) {
  const [baseOpacity] = useStickerOpacity()
  if (stickers.length === 0) return null
  const capped = stickers.slice(0, MAX_CARD_STICKERS)

  return (
    <div
      aria-hidden="true"
      data-card-sticker-layer="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden select-none"
    >
      {capped.map((seed, i) => {
        const layout = stickerLayout(seed.seedHex, i)
        const opacity = resolveStickerOpacity(baseOpacity, layout.opacity)
        return (
          <span
            key={`${seed.seedHex}-${seed.emoji}-${seed.user_id}-${i}`}
            data-sticker-emoji={seed.emoji}
            style={{
              position: 'absolute',
              left: `${(layout.x * 100).toFixed(2)}%`,
              top: `${(layout.y * 100).toFixed(2)}%`,
              transform: `translate(-50%, -50%) rotate(${layout.rotate}deg) scale(${layout.scale})`,
              opacity,
              fontSize: '20px',
              lineHeight: 1,
            }}
          >
            {REACTION_EMOJI_GLYPHS[seed.emoji]}
          </span>
        )
      })}
    </div>
  )
}

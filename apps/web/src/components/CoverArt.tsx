import type { ArticleCover, CoverLayout, CoverPalette } from '@ireport/core'
import { memo } from 'react'
import { getCoverAspectRatio, hashSeed32, type CoverAspectRatio } from '@/lib/masonry'

export type { ArticleCover, CoverLayout, CoverPalette }
export type CoverConfig = ArticleCover

export const COVER_PALETTES: readonly {
  id: CoverPalette
  label: string
  bg: string
  orbGlow: string
  accent: string
  chipBg: string
  swatch: string
}[] = [
  {
    id: 'aurora',
    label: '极光',
    bg: 'from-slate-950 via-indigo-900 to-teal-700',
    orbGlow:
      'radial-gradient(62% 52% at 92% 6%, rgba(34,211,238,0.36), transparent 72%), radial-gradient(62% 52% at 8% 96%, rgba(52,211,153,0.32), transparent 72%)',
    accent: 'text-emerald-300',
    chipBg: 'bg-emerald-400/22 text-emerald-100 ring-emerald-300/35',
    swatch: 'linear-gradient(135deg, #0f172a, #3730a3, #0f766e)',
  },
  {
    id: 'sunset',
    label: '暮色',
    bg: 'from-rose-950 via-fuchsia-900 to-amber-600',
    orbGlow:
      'radial-gradient(62% 52% at 92% 6%, rgba(252,211,77,0.36), transparent 72%), radial-gradient(62% 52% at 8% 96%, rgba(251,113,133,0.36), transparent 72%)',
    accent: 'text-amber-200',
    chipBg: 'bg-amber-300/22 text-amber-50 ring-amber-200/35',
    swatch: 'linear-gradient(135deg, #4c0519, #701a75, #d97706)',
  },
  {
    id: 'mint',
    label: '薄荷',
    bg: 'from-emerald-950 via-teal-800 to-cyan-600',
    orbGlow:
      'radial-gradient(62% 52% at 92% 6%, rgba(94,234,212,0.36), transparent 72%), radial-gradient(62% 52% at 8% 96%, rgba(190,242,100,0.28), transparent 72%)',
    accent: 'text-teal-200',
    chipBg: 'bg-teal-300/22 text-teal-50 ring-teal-200/35',
    swatch: 'linear-gradient(135deg, #022c22, #115e59, #0891b2)',
  },
  {
    id: 'grape',
    label: '暗紫',
    bg: 'from-violet-950 via-purple-800 to-fuchsia-600',
    orbGlow:
      'radial-gradient(62% 52% at 92% 6%, rgba(232,121,249,0.36), transparent 72%), radial-gradient(62% 52% at 8% 96%, rgba(56,189,248,0.28), transparent 72%)',
    accent: 'text-fuchsia-200',
    chipBg: 'bg-fuchsia-300/22 text-fuchsia-50 ring-fuchsia-200/35',
    swatch: 'linear-gradient(135deg, #2e1065, #6b21a8, #c026d3)',
  },
  {
    id: 'ocean',
    label: '深海',
    bg: 'from-slate-950 via-blue-900 to-sky-600',
    orbGlow:
      'radial-gradient(62% 52% at 92% 6%, rgba(125,211,252,0.36), transparent 72%), radial-gradient(62% 52% at 8% 96%, rgba(129,140,248,0.32), transparent 72%)',
    accent: 'text-sky-200',
    chipBg: 'bg-sky-300/22 text-sky-50 ring-sky-200/35',
    swatch: 'linear-gradient(135deg, #020617, #1e3a8a, #0284c7)',
  },
  {
    id: 'peach',
    label: '暖橘',
    bg: 'from-orange-950 via-rose-800 to-amber-500',
    orbGlow:
      'radial-gradient(62% 52% at 92% 6%, rgba(253,186,116,0.36), transparent 72%), radial-gradient(62% 52% at 8% 96%, rgba(244,114,182,0.32), transparent 72%)',
    accent: 'text-orange-100',
    chipBg: 'bg-orange-200/22 text-orange-50 ring-orange-200/35',
    swatch: 'linear-gradient(135deg, #431407, #9f1239, #f59e0b)',
  },
  {
    id: 'mono',
    label: '终端',
    bg: 'from-zinc-950 via-neutral-900 to-zinc-700',
    orbGlow:
      'radial-gradient(62% 52% at 92% 6%, rgba(255,255,255,0.16), transparent 72%), radial-gradient(62% 52% at 8% 96%, rgba(52,211,153,0.22), transparent 72%)',
    accent: 'text-emerald-300',
    chipBg: 'bg-white/14 text-zinc-100 ring-white/25',
    swatch: 'linear-gradient(135deg, #09090b, #171717, #3f3f46)',
  },
  {
    id: 'neon',
    label: '赛博',
    bg: 'from-slate-950 via-indigo-950 to-emerald-800',
    orbGlow:
      'radial-gradient(62% 52% at 92% 6%, rgba(163,230,53,0.32), transparent 72%), radial-gradient(62% 52% at 8% 96%, rgba(34,211,238,0.36), transparent 72%)',
    accent: 'text-lime-300',
    chipBg: 'bg-lime-400/22 text-lime-100 ring-lime-300/40',
    swatch: 'linear-gradient(135deg, #020617, #1e1b4b, #065f46)',
  },
] as const

export const COVER_LAYOUTS: readonly { id: CoverLayout; label: string; hint: string }[] = [
  { id: 'title', label: '大字卡', hint: '高对比标题卡片' },
  { id: 'quote', label: '引语卡', hint: '左竖线社论引用' },
  { id: 'code', label: '终端卡', hint: '代码窗口提示符' },
] as const

export const COVER_EMOJI_PRESETS = [
  '',
  '⚡',
  '🔥',
  '🧠',
  '🛠️',
  '🚀',
  '🔐',
  '📌',
  '💡',
  '🧩',
  '📡',
  '🎯',
] as const

const CODE_MOTIFS = ['{}', '#', '>_'] as const

const PALETTE_MAP = new Map(COVER_PALETTES.map((p) => [p.id, p]))

const ASPECT_CLASS: Record<CoverAspectRatio | '16/9', string> = {
  '3/4': 'aspect-[3/4]',
  '1/1': 'aspect-square',
  '4/5': 'aspect-[4/5]',
  '16/9': 'aspect-[16/9]',
}

export function resolveCoverConfig(
  seed: string,
  cover?: Partial<CoverConfig> | null,
): CoverConfig {
  const h = hashSeed32(seed || 'sudo')
  const fallbackPalette = COVER_PALETTES[h % COVER_PALETTES.length].id
  const fallbackLayout = COVER_LAYOUTS[(h >>> 4) % COVER_LAYOUTS.length].id
  return {
    palette:
      cover?.palette && PALETTE_MAP.has(cover.palette) ? cover.palette : fallbackPalette,
    layout:
      cover?.layout && (cover.layout === 'title' || cover.layout === 'quote' || cover.layout === 'code')
        ? cover.layout
        : fallbackLayout,
    emoji: cover?.emoji?.trim() ? cover.emoji.trim() : undefined,
  }
}

export const CoverArt = memo(function CoverArt({
  seed,
  title,
  tag,
  cover,
  aspectRatio,
  compact = false,
  className = '',
}: {
  seed: string
  title: string
  tag?: string
  cover?: Partial<CoverConfig> | null
  aspectRatio?: CoverAspectRatio | '16/9'
  compact?: boolean
  className?: string
}) {
  const resolved = resolveCoverConfig(seed, cover)
  const palette = PALETTE_MAP.get(resolved.palette) ?? COVER_PALETTES[0]
  const ratio = aspectRatio ?? getCoverAspectRatio(seed)
  const h = hashSeed32(`${seed}:${resolved.layout}`)
  const motif = CODE_MOTIFS[h % CODE_MOTIFS.length]
  const displayTitle = title.trim() || '未命名技术文章'
  const slugHint = tag ? `#${tag}` : '#Sudo'

  return (
    <div
      className={`relative w-full overflow-hidden bg-gradient-to-br ${palette.bg} ${ASPECT_CLASS[ratio]} select-none ${className}`}
    >
      {/* Pure CSS radial glow (zero GPU blur-filter compositing layers) */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{ backgroundImage: palette.orbGlow }}
      />

      {/* Subtle programmer dot grid texture */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.14]"
        style={{
          backgroundImage: 'radial-gradient(rgba(255,255,255,0.85) 1px, transparent 1px)',
          backgroundSize: '14px 14px',
        }}
      />

      {/* Large deterministic code motif watermark */}
      <span
        aria-hidden
        className="pointer-events-none absolute right-2 bottom-1 font-mono text-[54px] leading-none font-black tracking-tighter text-white/[0.11]"
      >
        {motif}
      </span>

      {/* Readability contrast scrim */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/50 via-black/15 to-black/20"
      />

      {/* Layout-specific foreground */}
      {resolved.layout === 'code' ? (
        <div
          className={`relative z-10 flex h-full flex-col justify-between ${
            compact ? 'p-3' : 'p-4'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              <span className="size-2 rounded-full bg-rose-400/90" />
              <span className="size-2 rounded-full bg-amber-300/90" />
              <span className="size-2 rounded-full bg-emerald-400/90" />
              <span className="ml-1 max-w-[92px] truncate font-mono text-[9.5px] text-white/70">
                ~/sudo.md
              </span>
            </div>
            {resolved.emoji ? (
              <span
                aria-hidden
                className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-black/28 text-xs ring-1 ring-white/20"
              >
                {resolved.emoji}
              </span>
            ) : (
              <span className={`font-mono text-[10px] font-bold ${palette.accent}`}>{motif}</span>
            )}
          </div>

          <div className="space-y-1.5">
            <div className={`font-mono text-[10px] font-semibold ${palette.accent}`}>
              <span className="opacity-75">$</span> sudo cat article.md
            </div>
            <p
              className={`line-clamp-4 break-words font-mono font-bold tracking-tight text-white drop-shadow-sm ${
                compact ? 'text-[13px] leading-[1.35]' : 'text-[15px] leading-[1.35]'
              }`}
            >
              <span className={`${palette.accent} mr-1`}>#</span>
              {displayTitle}
            </p>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-white/15 pt-1.5 font-mono text-[9.5px] text-white/75">
            <span className="truncate">{slugHint}</span>
            <span className="shrink-0 opacity-75">UTF-8 · MD</span>
          </div>
        </div>
      ) : resolved.layout === 'quote' ? (
        <div
          className={`relative z-10 flex h-full flex-col justify-between ${
            compact ? 'p-3' : 'p-4'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="font-serif text-2xl leading-none font-black text-white/65">“</span>
            {resolved.emoji ? (
              <span
                aria-hidden
                className="flex size-7 shrink-0 items-center justify-center rounded-full bg-black/28 text-sm ring-1 ring-white/25"
              >
                {resolved.emoji}
              </span>
            ) : (
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[9.5px] font-semibold ring-1 ${palette.chipBg}`}
              >
                {motif}
              </span>
            )}
          </div>

          <div className="border-l-2 border-white/70 pl-2.5">
            <p
              className={`line-clamp-4 break-words font-bold tracking-tight text-white drop-shadow-sm ${
                compact ? 'text-[13.5px] leading-[1.38]' : 'text-[16px] leading-[1.38]'
              }`}
            >
              {displayTitle}
            </p>
          </div>

          <div className="flex items-center justify-between gap-2 text-[10px] font-medium text-white/80">
            <span className="truncate font-mono">{slugHint}</span>
            <span className="shrink-0 font-mono opacity-70">{'//'} sudo</span>
          </div>
        </div>
      ) : (
        /* Default 'title' bold typographic card */
        <div
          className={`relative z-10 flex h-full flex-col justify-between ${
            compact ? 'p-3' : 'p-4'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span
              className={`inline-flex max-w-[115px] items-center gap-1 truncate rounded-full px-2 py-0.5 font-mono text-[9.5px] font-semibold ring-1 ${palette.chipBg}`}
            >
              <span>{motif}</span>
              <span className="truncate">{slugHint}</span>
            </span>
            {resolved.emoji && (
              <span
                aria-hidden
                className="flex size-7 shrink-0 items-center justify-center rounded-xl bg-black/28 text-sm ring-1 ring-white/25"
              >
                {resolved.emoji}
              </span>
            )}
          </div>

          <div className="my-auto py-1">
            <p
              className={`line-clamp-4 break-words font-extrabold tracking-tight text-white drop-shadow-sm ${
                compact ? 'text-[14.5px] leading-[1.32]' : 'text-[17px] leading-[1.3]'
              }`}
            >
              {displayTitle}
            </p>
          </div>

          <div className="flex items-center justify-between gap-2 font-mono text-[9.5px] text-white/75">
            <span>#Sudo</span>
            <span className={`font-bold ${palette.accent}`}>▍</span>
          </div>
        </div>
      )}
    </div>
  )
})

import type { CSSProperties } from 'react'

export interface HighlightColorResult {
  /** Hue in [0, 120]: 0 = crimson red (argue), 60 = amber yellow (mixed), 120 = emerald green (agree) */
  hue: number
  /** Saturation percentage (fixed 85 per SPEC) */
  saturation: number
  /** Lightness percentage: 45 in dark mode, 55 in light mode */
  lightness: number
  /** Alpha clamped to [0.28, 0.62] via 0.28 + 0.1 * log2(1 + n) */
  alpha: number
  /** HSLA color string */
  hsla: string
  /** Bottom highlighter linear-gradient covering lower 42% of text line */
  background: string
  /** Clones decoration across wrapped lines */
  boxDecorationBreak: 'clone'
  WebkitBoxDecorationBreak: 'clone'
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

/**
 * Computes highlighter styling for an annotated sentence per SPEC §7:
 * - h = agreeRatio * 120 (0 red -> 60 yellow -> 120 green)
 * - s = 85%
 * - L = isDark ? 45 : 55
 * - a = clamp(0.28 + 0.1 * Math.log2(1 + n), 0.28, 0.62)
 * - background: linear-gradient(to top, hsla(h, 85%, L%, a) 0 42%, transparent 42%)
 * - box-decoration-break: clone
 */
export function highlightColor(
  agreeRatio: number,
  count: number,
  isDark: boolean,
): HighlightColorResult {
  const ratio = clamp(agreeRatio, 0, 1)
  const n = Math.max(0, Number.isFinite(count) ? count : 0)
  const hue = Math.round(ratio * 120 * 100) / 100
  const saturation = 85
  const lightness = isDark ? 45 : 55
  const alpha = Number(clamp(0.28 + 0.1 * Math.log2(1 + n), 0.28, 0.62).toFixed(4))
  const hsla = `hsla(${hue}, ${saturation}%, ${lightness}%, ${alpha})`
  const background = `linear-gradient(to top, ${hsla} 0 42%, transparent 42%)`

  return {
    hue,
    saturation,
    lightness,
    alpha,
    hsla,
    background,
    boxDecorationBreak: 'clone',
    WebkitBoxDecorationBreak: 'clone',
  }
}

/**
 * Returns React CSSProperties for a sentence span if it has annotations, else undefined.
 */
export function getSentenceHighlightStyle(
  agreeRatio: number | null | undefined,
  annotationCount: number,
  isDark: boolean,
): CSSProperties | undefined {
  if (agreeRatio === null || agreeRatio === undefined || annotationCount <= 0) {
    return undefined
  }
  const hl = highlightColor(agreeRatio, annotationCount, isDark)
  return {
    background: hl.background,
    boxDecorationBreak: hl.boxDecorationBreak,
    WebkitBoxDecorationBreak: hl.WebkitBoxDecorationBreak,
  }
}

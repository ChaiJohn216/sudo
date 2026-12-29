import type { CSSProperties } from 'react'

export type ConfidenceLevel = 'neutral' | 'negative' | 'mixed' | 'positive' | 'terminal_green'

export interface ConfidenceVisual {
  /** Weighted approval ratio in [0, 1], or null when there are no votes */
  ratio: number | null
  /** Mapped hue in degrees (0..360): 350/359 (warning crimson) -> 32 (amber) -> 150 (terminal green), or null when neutral */
  hue: number | null
  /** Color intensity scaled by total vote weight in [0, 1] */
  strength: number
  /** Semantic bucket for accessibility and testing */
  level: ConfidenceLevel
  /** Inline CSS variables consumed by `.sudo-confidence-backdrop` (zero JS theme observer needed) */
  style: CSSProperties
  /** Subtle tint colour matching confidence hue */
  accentColor: string
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min
  return Math.min(max, Math.max(min, v))
}

function round3(v: number): number {
  return Number(v.toFixed(3))
}

/**
 * Maps weighted approval ratio [0..1] to HSL hue (0..360):
 * - 0.00 -> 350° (clean warning crimson — avoids orange/peach cast through frosted glass)
 * - 0.32 -> ~359° (pure warning red)
 * - 0.45 -> 4°   (red boundary)
 * - 0.50 -> 32°  (warm amber contested midpoint)
 * - 0.55 -> 60°  (amber-green transition)
 * - 1.00 -> 150° (classic CRT / terminal green #00e676)
 */
export function confidenceRatioToHue(ratio: number): number {
  const r = clamp(ratio, 0, 1)
  if (r <= 0.45) {
    const raw = 350 + (r / 0.45) * 14
    return Number((raw % 360).toFixed(1))
  }
  if (r < 0.55) {
    return Number((4 + ((r - 0.45) / 0.1) * 56).toFixed(1))
  }
  return Number((60 + ((r - 0.55) / 0.45) * 90).toFixed(1))
}

/**
 * Computes a refined ambient confidence backlight placed *behind* a frosted Liquid Glass card.
 *
 * Design calibration:
 * - Liquid Glass `FROSTED.light` lifts luminance (~+46%) and boosts saturation (~1.2x), so light mode
 *   uses restrained saturation and low alpha concentrated as a soft bottom/rim aura — yielding translucent
 *   jade/rose crystal glass instead of flat neon-green paint.
 * - Dark mode uses deeper CRT phosphor crimson -> terminal green (#00e676) emerging softly from the
 *   bottom edge with a refined outer rim glow, preserving crisp white text readability.
 */
export function getConfidenceBackdrop(upWeight: number, downWeight: number): ConfidenceVisual {
  const up = Math.max(0, Number.isFinite(upWeight) ? upWeight : 0)
  const down = Math.max(0, Number.isFinite(downWeight) ? downWeight : 0)
  const total = up + down

  if (total <= 0) {
    return {
      ratio: null,
      hue: null,
      strength: 0,
      level: 'neutral',
      accentColor: 'hsl(215, 20%, 58%)',
      style: {
        '--conf-bg-light':
          'linear-gradient(180deg, hsla(215, 20%, 88%, 0.14) 0%, hsla(215, 20%, 78%, 0.18) 100%)',
        '--conf-bg-dark':
          'linear-gradient(180deg, hsla(220, 24%, 18%, 0.22) 0%, hsla(220, 24%, 14%, 0.28) 100%)',
        '--conf-ring-light': '0 0 0 1px hsla(215, 22%, 62%, 0.18), 0 10px 26px -14px hsla(215, 30%, 25%, 0.14)',
        '--conf-ring-dark': '0 0 0 1px hsla(215, 26%, 62%, 0.14), 0 12px 28px -12px hsla(220, 40%, 4%, 0.45)',
      } as CSSProperties,
    }
  }

  const ratio = clamp(up / total, 0, 1)
  const hue = confidenceRatioToHue(ratio)
  // Smooth strength curve from 0.55 (1 vote) up to 1.0 (heavy community consensus)
  const strength = round3(Math.min(1, 0.55 + 0.45 * (1 - Math.exp(-total / 6))))

  const level: ConfidenceLevel =
    ratio < 0.42
      ? 'negative'
      : ratio < 0.58
        ? 'mixed'
        : ratio < 0.85
          ? 'positive'
          : 'terminal_green'

  // Light mode: subtle crystal-glass rim & lower-edge ambient aura (no flat neon fill!)
  const lSat = ratio >= 0.55 ? 64 : 74
  const lLight = ratio >= 0.55 ? 40 : 48
  const lGlow = round3(0.24 * strength)
  const lMid = round3(0.05 * strength)
  const lBottom = round3(0.16 * strength)
  const lBorder = round3(0.32 * strength)
  const lShadow = round3(0.26 * strength)

  // Dark mode: restrained CRT phosphor backlight along lower half & rim over obsidian glass
  const dSat = ratio >= 0.55 ? 88 : 86
  const dLight = ratio >= 0.55 ? 36 : 40
  const dGlow = round3(0.42 * strength)
  const dMid = round3(0.08 * strength)
  const dBottom = round3(0.24 * strength)
  const dBorder = round3(0.42 * strength)
  const dShadow = round3(0.34 * strength)

  return {
    ratio: Number(ratio.toFixed(4)),
    hue,
    strength,
    level,
    accentColor: `hsl(${hue}, ${lSat}%, ${lLight}%)`,
    style: {
      '--conf-bg-light': `radial-gradient(95% 58% at 50% 102%, hsla(${hue}, ${lSat}%, ${lLight}%, ${lGlow}), transparent 76%), linear-gradient(180deg, hsla(${hue}, ${lSat}%, ${lLight + 10}%, ${lMid}) 0%, hsla(${hue}, ${lSat}%, ${lLight + 6}%, ${lMid}) 58%, hsla(${hue}, ${lSat}%, ${lLight}%, ${lBottom}) 100%)`,
      '--conf-bg-dark': `radial-gradient(95% 60% at 50% 102%, hsla(${hue}, ${dSat}%, ${dLight}%, ${dGlow}), transparent 76%), linear-gradient(180deg, hsla(${hue}, ${dSat}%, ${dLight - 12}%, ${dMid}) 0%, hsla(${hue}, ${dSat}%, ${dLight - 10}%, ${dMid}) 55%, hsla(${hue}, ${dSat}%, ${dLight - 6}%, ${dBottom}) 100%)`,
      '--conf-ring-light': `0 0 0 1px hsla(${hue}, ${lSat + 6}%, ${lLight}%, ${lBorder}), 0 10px 28px -12px hsla(${hue}, ${lSat + 8}%, ${lLight}%, ${lShadow})`,
      '--conf-ring-dark': `0 0 0 1px hsla(${hue}, ${dSat + 6}%, ${dLight + 12}%, ${dBorder}), 0 12px 30px -10px hsla(${hue}, ${dSat + 8}%, ${dLight}%, ${dShadow})`,
    } as CSSProperties,
  }
}

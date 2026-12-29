import { describe, expect, it } from 'vitest'
import { confidenceRatioToHue, getConfidenceBackdrop } from '../lib/confidence-color'

describe('confidence-color — Liquid Glass backside red to terminal-green scale', () => {
  it('maps approval ratio from warning crimson (350°..4°) through amber to terminal green (150°)', () => {
    expect(confidenceRatioToHue(0)).toBe(350)
    // art_97 (~0.32) stays cleanly in crimson/red range (~359°, avoiding orange)
    const negHue = confidenceRatioToHue(0.32)
    expect(negHue >= 350 || negHue <= 5).toBe(true)
    expect(confidenceRatioToHue(0.5)).toBeCloseTo(32, 0)
    expect(confidenceRatioToHue(0.75)).toBeGreaterThan(95)
    expect(confidenceRatioToHue(0.92)).toBeGreaterThan(130)
    expect(confidenceRatioToHue(1)).toBe(150)

    // Clamps out-of-range and NaN inputs safely
    expect(confidenceRatioToHue(-0.5)).toBe(350)
    expect(confidenceRatioToHue(1.8)).toBe(150)
    expect(confidenceRatioToHue(Number.NaN)).toBe(350)
  })

  it('returns neutral styling when an article has zero vote weight', () => {
    const neutral = getConfidenceBackdrop(0, 0)
    expect(neutral.ratio).toBeNull()
    expect(neutral.hue).toBeNull()
    expect(neutral.strength).toBe(0)
    expect(neutral.level).toBe('neutral')
    const vars = neutral.style as Record<string, string>
    expect(vars['--conf-bg-light']).toContain('linear-gradient')
    expect(vars['--conf-bg-dark']).toContain('linear-gradient')
  })

  it('classifies negative, mixed, positive, and terminal_green confidence buckets accurately', () => {
    const neg = getConfidenceBackdrop(7.24, 15.24)
    expect(neg.level).toBe('negative')
    expect(neg.hue !== null && (neg.hue >= 350 || neg.hue <= 5)).toBe(true)

    const mixed = getConfidenceBackdrop(5, 5)
    expect(mixed.level).toBe('mixed')
    expect(mixed.hue).toBeCloseTo(32, 0)

    const pos = getConfidenceBackdrop(7.5, 2.5)
    expect(pos.level).toBe('positive')
    expect(pos.hue).toBeGreaterThan(95)

    const term = getConfidenceBackdrop(14.4, 1.2)
    expect(term.level).toBe('terminal_green')
    expect(term.hue).toBeGreaterThan(130)
    const vars = term.style as Record<string, string>
    expect(vars['--conf-bg-dark']).toContain(`hsla(${term.hue},`)
    expect(vars['--conf-bg-light']).toContain(`hsla(${term.hue},`)
  })

  it('scales visual strength monotonically with total vote weight', () => {
    const low = getConfidenceBackdrop(1.2, 0)
    const mid = getConfidenceBackdrop(6, 0)
    const high = getConfidenceBackdrop(25, 0)
    expect(low.strength).toBeGreaterThanOrEqual(0.55)
    expect(mid.strength).toBeGreaterThan(low.strength)
    expect(high.strength).toBeGreaterThan(mid.strength)
    expect(high.strength).toBeLessThanOrEqual(1)
  })
})

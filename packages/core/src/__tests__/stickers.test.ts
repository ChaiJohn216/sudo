import { describe, expect, it } from 'vitest'
import { REACTION_EMOJIS, REACTION_EMOJI_GLYPHS, stickerLayout } from '../index.js'

describe('@ireport/core — stickers.ts', () => {
  it('exports all 8 GitHub-style reaction emojis and glyphs', () => {
    expect(REACTION_EMOJIS).toEqual([
      '+1',
      '-1',
      'laugh',
      'hooray',
      'confused',
      'heart',
      'rocket',
      'eyes',
    ])
    for (const emoji of REACTION_EMOJIS) {
      expect(REACTION_EMOJI_GLYPHS[emoji]).toBeTruthy()
    }
  })

  it('produces identical layouts for identical (seedHex, i) pairs', () => {
    const seed = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90'
    expect(stickerLayout(seed, 0)).toEqual(stickerLayout(seed, 0))
    expect(stickerLayout(seed, 7)).toEqual(stickerLayout(seed, 7))
    // Case-insensitive hex normalization
    expect(stickerLayout(seed.toUpperCase(), 3)).toEqual(stickerLayout(seed, 3))
  })

  it('always stays within SPEC §5 bounds and varies across seeds and indices', () => {
    const seenCoords = new Set<string>()
    for (let s = 0; s < 40; s++) {
      const seed = s.toString(16).padStart(64, 'a')
      for (let i = 0; i < 12; i++) {
        const l = stickerLayout(seed, i)
        expect(l.x).toBeGreaterThanOrEqual(0.05)
        expect(l.x).toBeLessThanOrEqual(0.95)
        expect(l.y).toBeGreaterThanOrEqual(0.1)
        expect(l.y).toBeLessThanOrEqual(0.9)
        expect(l.rotate).toBeGreaterThanOrEqual(-35)
        expect(l.rotate).toBeLessThanOrEqual(35)
        expect(l.scale).toBeGreaterThanOrEqual(0.85)
        expect(l.scale).toBeLessThanOrEqual(1.35)
        expect(l.opacity).toBeGreaterThanOrEqual(0.18)
        expect(l.opacity).toBeLessThanOrEqual(0.3)
        seenCoords.add(`${l.x},${l.y},${l.rotate}`)
      }
    }
    // 480 samples should have near-zero collisions
    expect(seenCoords.size).toBeGreaterThan(470)
  })
})

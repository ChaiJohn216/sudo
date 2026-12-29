import type { ReactionEmoji } from './types.js'

export const REACTION_EMOJIS = [
  '+1',
  '-1',
  'laugh',
  'hooray',
  'confused',
  'heart',
  'rocket',
  'eyes',
] as const satisfies readonly ReactionEmoji[]

export const REACTION_EMOJI_GLYPHS: Record<ReactionEmoji, string> = {
  '+1': '👍',
  '-1': '👎',
  laugh: '😄',
  hooray: '🎉',
  confused: '😕',
  heart: '❤️',
  rocket: '🚀',
  eyes: '👀',
}

export interface StickerLayout {
  /** Normalized horizontal position in [0.05, 0.95] */
  x: number
  /** Normalized vertical position in [0.1, 0.9] */
  y: number
  /** Rotation in degrees in [-35, 35] */
  rotate: number
  /** Scale multiplier in [0.85, 1.35] */
  scale: number
  /** Opacity in [0.18, 0.3] */
  opacity: number
}

function hashSeedToUint32(seedHex: string, index: number): number {
  let h = 0x811c9dc5
  const input = `${seedHex.trim().toLowerCase()}:${index}`
  for (let k = 0; k < input.length; k++) {
    h ^= input.charCodeAt(k)
    h = Math.imul(h, 0x01000193)
  }
  // Extra avalanche mixing with index
  h ^= Math.imul((index + 1) >>> 0, 0x9e3779b1)
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function stickerLayout(seedHex: string, i: number): StickerLayout {
  const rand = mulberry32(hashSeedToUint32(seedHex, i))
  const u0 = rand()
  const u1 = rand()
  const u2 = rand()
  const u3 = rand()
  const u4 = rand()

  return {
    x: Number((0.05 + u0 * 0.9).toFixed(4)),
    y: Number((0.1 + u1 * 0.8).toFixed(4)),
    rotate: Number((-35 + u2 * 70).toFixed(2)),
    scale: Number((0.85 + u3 * 0.5).toFixed(4)),
    opacity: Number((0.18 + u4 * 0.12).toFixed(4)),
  }
}

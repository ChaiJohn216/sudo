import {
  REACTION_EMOJI_GLYPHS,
  parseArticleBlocks,
  stickerLayout,
  type ReactionSummary,
} from '@ireport/core'
import { describe, expect, it } from 'vitest'
import { parseInlineMarkdown } from '../components/SafeMarkdown'
import {
  MAX_CARD_STICKERS,
  MAX_SENTENCE_STICKERS,
  collectStickerSeeds,
  formatPreciseWeight,
  getArticleRawUrl,
} from '../lib/article-api'
import { getSentenceHighlightStyle, highlightColor } from '../lib/highlight'
import { computeIntervalOverlap, pickSentence } from '../lib/selection'
import { DEFAULT_STICKER_OPACITY, resolveStickerOpacity } from '../lib/sticker-opacity'

describe('highlightColor — SPEC §7 highlighter gradient & theme lightness', () => {
  it('maps agreeRatio 0 / 0.5 / 1 to red (0), yellow (60), and green (120) hues', () => {
    const red = highlightColor(0, 1, false)
    const yellow = highlightColor(0.5, 1, false)
    const green = highlightColor(1, 1, false)

    expect(red.hue).toBe(0)
    expect(yellow.hue).toBe(60)
    expect(green.hue).toBe(120)

    expect(red.saturation).toBe(85)
    expect(red.lightness).toBe(55)
    expect(red.boxDecorationBreak).toBe('clone')
    expect(red.background).toBe(
      `linear-gradient(to top, hsla(0, 85%, 55%, ${red.alpha}) 0 42%, transparent 42%)`,
    )
  })

  it('uses L=45 in dark theme and L=55 in light theme, clamping alpha to [0.28, 0.62]', () => {
    const lightLow = highlightColor(1, 0, false)
    const darkMid = highlightColor(0.75, 3, true)
    const darkHigh = highlightColor(1, 500, true)

    expect(lightLow.lightness).toBe(55)
    expect(lightLow.alpha).toBeCloseTo(0.28, 4)

    expect(darkMid.lightness).toBe(45)
    // 0.28 + 0.1 * log2(1 + 3) = 0.48
    expect(darkMid.alpha).toBeCloseTo(0.48, 4)
    expect(darkMid.background).toBe(
      'linear-gradient(to top, hsla(90, 85%, 45%, 0.48) 0 42%, transparent 42%)',
    )

    expect(darkHigh.alpha).toBe(0.62)
  })

  it('returns undefined highlight style when unannotated or agreeRatio is null', () => {
    expect(getSentenceHighlightStyle(null, 0, false)).toBeUndefined()
    expect(getSentenceHighlightStyle(1, 0, true)).toBeUndefined()
    const style = getSentenceHighlightStyle(0.5, 2, true)
    expect(style?.background).toContain('linear-gradient(to top, hsla(60, 85%, 45%,')
    expect(style?.boxDecorationBreak).toBe('clone')
  })
})

describe('pickSentence — pure smart sentence snapping', () => {
  it('returns null when no positive overlaps exist', () => {
    expect(pickSentence([])).toBeNull()
    expect(
      pickSentence([
        { index: 0, hash: 'a', overlap: 0 },
        { index: 1, hash: 'b', overlap: -3 },
      ]),
    ).toBeNull()
  })

  it('picks the sentence with greatest overlap across a multi-sentence selection', () => {
    const picked = pickSentence([
      { index: 2, hash: 'h2', overlap: 4, totalLength: 20 },
      { index: 3, hash: 'h3', overlap: 18, totalLength: 22 },
      { index: 4, hash: 'h4', overlap: 6, totalLength: 15 },
    ])
    expect(picked).toEqual({ index: 3, hash: 'h3', overlap: 18, totalLength: 22 })
  })

  it('breaks equal-overlap ties deterministically by tighter sentence coverage then earlier index', () => {
    const tighter = pickSentence([
      { index: 0, hash: 'long', overlap: 10, totalLength: 40 },
      { index: 1, hash: 'short', overlap: 10, totalLength: 12 },
    ])
    expect(tighter?.index).toBe(1)

    const earlier = pickSentence([
      { index: 5, hash: 's5', overlap: 10, totalLength: 20 },
      { index: 2, hash: 's2', overlap: 10, totalLength: 20 },
    ])
    expect(earlier?.index).toBe(2)
  })

  it('works cleanly with computeIntervalOverlap', () => {
    const sentences = [
      { index: 0, hash: 's0', start: 0, end: 15 },
      { index: 1, hash: 's1', start: 16, end: 40 },
    ]
    const selStart = 12
    const selEnd = 28
    const picked = pickSentence(
      sentences.map((s) => ({
        index: s.index,
        hash: s.hash,
        overlap: computeIntervalOverlap(selStart, selEnd, s.start, s.end),
        totalLength: s.end - s.start,
      })),
    )
    expect(picked?.index).toBe(1)
    expect(picked?.overlap).toBe(12)
  })
})

describe('stickerLayout & collectStickerSeeds integration', () => {
  it('collects deterministic reaction seeds, respects caps (12 sentence / 8 card), and computes bounded layouts', () => {
    const makeSummary = (startSeq: number, count: number): ReactionSummary => ({
      '+1': {
        count,
        users: Array.from({ length: count }, (_, idx) => 100 + startSeq + idx),
        stickers: Array.from({ length: count }, (_, idx) => ({
          emoji: '+1' as const,
          seedHex: `${(startSeq + idx).toString(16).padStart(16, 'a')}`,
          seq: startSeq + idx,
          user_id: 100 + startSeq + idx,
        })),
      },
      rocket: {
        count: 1,
        users: [999],
        stickers: [
          {
            emoji: 'rocket',
            seedHex: `${(startSeq + 99).toString(16).padStart(16, 'f')}`,
            seq: startSeq + 99,
            user_id: 999,
          },
        ],
      },
    })

    const sentenceSeeds = collectStickerSeeds(
      [makeSummary(1, 10), makeSummary(20, 10)],
      MAX_SENTENCE_STICKERS,
    )
    expect(sentenceSeeds).toHaveLength(12)
    expect(sentenceSeeds[0].seq).toBe(1)

    const cardSeeds = collectStickerSeeds([makeSummary(1, 12)], MAX_CARD_STICKERS)
    expect(cardSeeds).toHaveLength(8)

    for (let i = 0; i < sentenceSeeds.length; i++) {
      const seed = sentenceSeeds[i]
      const layoutA = stickerLayout(seed.seedHex, i)
      const layoutB = stickerLayout(seed.seedHex, i)
      expect(layoutA).toEqual(layoutB)
      expect(layoutA.x).toBeGreaterThanOrEqual(0.05)
      expect(layoutA.x).toBeLessThanOrEqual(0.95)
      expect(layoutA.y).toBeGreaterThanOrEqual(0.1)
      expect(layoutA.y).toBeLessThanOrEqual(0.9)
      expect(layoutA.rotate).toBeGreaterThanOrEqual(-35)
      expect(layoutA.rotate).toBeLessThanOrEqual(35)
      expect(layoutA.scale).toBeGreaterThanOrEqual(0.85)
      expect(layoutA.scale).toBeLessThanOrEqual(1.35)
      expect(layoutA.opacity).toBeGreaterThanOrEqual(0.18)
      expect(layoutA.opacity).toBeLessThanOrEqual(0.3)
      expect(REACTION_EMOJI_GLYPHS[seed.emoji]).toBeTruthy()
    }
  })
})

describe('parseArticleBlocks + SafeMarkdown inline XSS / anti-IP-tracking safety', () => {
  it('splits sentences while preserving anti-IP-tracking external-image-link cards and blocking javascript: links', () => {
    const md = [
      '## 审计报告',
      '',
      '查看 [安全链接](https://example.com) 和 [恶意链接](javascript:alert(1))。证据截图：![监控图](https://tracker.test/pixel.png)。',
      '',
      '```ts',
      'const x = "code blocks are never split. Not even here!";',
      '```',
    ].join('\n')

    const blocks = parseArticleBlocks(md)
    expect(blocks.some((b) => b.type === 'codeblock')).toBe(true)

    const sentences = blocks.flatMap((b) =>
      b.type === 'heading' || b.type === 'paragraph'
        ? b.sentences
        : b.type === 'list'
          ? b.items.flatMap((it) => it.sentences)
          : [],
    )
    expect(sentences.length).toBeGreaterThanOrEqual(3)

    const allTokens = sentences.flatMap((s) => parseInlineMarkdown(s.raw))
    expect(allTokens.some((t) => t.type === 'external-image-link' && t.host === 'tracker.test')).toBe(
      true,
    )
    expect(allTokens.some((t) => t.type === 'link' && t.href.startsWith('javascript:'))).toBe(false)
    expect(
      allTokens.some((t) => t.type === 'link' && t.href === 'https://example.com/'),
    ).toBe(true)
  })

  it('builds raw Markdown download URLs with optional revision query', () => {
    expect(getArticleRawUrl('art_12')).toBe('/api/articles/art_12/raw')
    expect(getArticleRawUrl('art_12', 45)).toBe('/api/articles/art_12/raw?revision=45')
  })

  it('uses weighted agreeRatio for hue while keeping participant count for highlighter alpha', () => {
    // 1 high-reputation agree (weight 4.0) vs 1 low-reputation argue (weight 1.0) => weighted ratio 0.8, count 2
    const hl = highlightColor(4.0 / (4.0 + 1.0), 2, true)
    expect(hl.hue).toBe(96) // 0.8 * 120
    expect(hl.lightness).toBe(45)
    // alpha scales by participant annotation count n=2: 0.28 + 0.1 * log2(3) ≈ 0.4385
    expect(hl.alpha).toBeCloseTo(0.28 + 0.1 * Math.log2(3), 4)
  })

  it('formats vote weights accurately under 100 and delegates >= 100 to formatVoteWeight', () => {
    expect(formatPreciseWeight(0)).toBe('0')
    expect(formatPreciseWeight(1)).toBe('1')
    expect(formatPreciseWeight(2.35)).toBe('2.35')
    expect(formatPreciseWeight(4.2)).toBe('4.2')
    expect(formatPreciseWeight(-1.75)).toBe('-1.75')
    expect(formatPreciseWeight(128.4)).toBe('128')
    expect(formatPreciseWeight(1250)).toBe('1.3k')
  })

  it('maps core stickerLayout jitter into configured user sticker opacity band', () => {
    for (let i = 0; i < 12; i++) {
      const layout = stickerLayout('abcdef0123456789', i)
      const defaultResolved = resolveStickerOpacity(DEFAULT_STICKER_OPACITY, layout.opacity)
      expect(defaultResolved).toBeGreaterThanOrEqual(0.34)
      expect(defaultResolved).toBeLessThanOrEqual(0.46)

      const highResolved = resolveStickerOpacity(0.8, layout.opacity)
      expect(highResolved).toBeGreaterThanOrEqual(0.74)
      expect(highResolved).toBeLessThanOrEqual(0.86)
    }
  })
})

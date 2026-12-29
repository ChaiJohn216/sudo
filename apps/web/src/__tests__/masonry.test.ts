import { formatVoteWeight } from '@ireport/core'
import { describe, expect, it } from 'vitest'
import {
  buildArticleVoteAriaLabel,
  buildVoteWeightBreakdownItems,
  computeVoteBarPercent,
  formatVoteMultiplier,
  opacityToPercent,
  parseHashRoute,
  percentToOpacity,
} from '../lib/api'
import {
  distributeMasonry,
  estimateCardHeight,
  estimateTitleLines,
  getCoverAspectRatio,
  hashSeed32,
  type MasonryItemInput,
} from '../lib/masonry'

describe('masonry — Xiaohongshu 2-column greedy layout', () => {
  it('assigns deterministic cover aspect ratios strictly within 3/4, 1/1, and 4/5', () => {
    const seen = new Set<string>()
    for (let i = 1; i <= 40; i++) {
      const id = `art_${i}`
      const ratio = getCoverAspectRatio(id)
      expect(['3/4', '1/1', '4/5']).toContain(ratio)
      // Repeated call with same seed is identical
      expect(getCoverAspectRatio(id)).toBe(ratio)
      seen.add(ratio)
    }
    // Distribution covers all three ratios across 40 articles
    expect(seen.size).toBe(3)
    expect(hashSeed32('art_1')).toBe(hashSeed32('art_1'))
  })

  it('estimates 1 line for short titles and clamps long titles to 2 lines', () => {
    expect(estimateTitleLines('短标题')).toBe(1)
    expect(estimateTitleLines('Rust Async')).toBe(1)
    expect(estimateTitleLines('深入理解分布式哈希链账本与客户端零信任校验架构实践指南')).toBe(2)
    expect(estimateTitleLines('')).toBe(1)
  })

  it('greedily balances 2 columns without dropping or duplicating items', () => {
    const items: MasonryItemInput[] = Array.from({ length: 12 }, (_, idx) => ({
      article_id: `art_${idx + 1}`,
      title:
        idx % 2 === 0
          ? `极客深度长文标题示例第 ${idx + 1} 篇关于端到端可验证账本`
          : `短笔记 #${idx + 1}`,
      tags: idx % 3 === 0 ? ['rust', 'ledger'] : [],
    }))

    const result = distributeMasonry(items)

    // Preserves exact item count and uniqueness
    const allIds = [...result.left, ...result.right].map((p) => p.item.article_id)
    expect(allIds).toHaveLength(items.length)
    expect(new Set(allIds).size).toBe(items.length)

    // Column heights stay closely balanced (within a single card height)
    const maxSingleCard = Math.max(
      ...items.map((item) => estimateCardHeight(item, getCoverAspectRatio(item.article_id))),
    )
    expect(Math.abs(result.leftHeight - result.rightHeight)).toBeLessThanOrEqual(maxSingleCard)

    // Sum of placed heights equals reported totals
    expect(result.left.reduce((acc, c) => acc + c.estimatedHeight, 0)).toBe(result.leftHeight)
    expect(result.right.reduce((acc, c) => acc + c.estimatedHeight, 0)).toBe(result.rightHeight)
  })

  it('places taller card in left then compensates by placing multiple shorter cards in right', () => {
    // Construct items with known deterministic ratios
    const findIdWithRatio = (target: '3/4' | '1/1', start: number) => {
      for (let i = start; i < start + 100; i++) {
        const id = `art_test_${i}`
        if (getCoverAspectRatio(id) === target) return id
      }
      throw new Error(`No id found for ratio ${target}`)
    }

    const tallId = findIdWithRatio('3/4', 1)
    const shortId1 = findIdWithRatio('1/1', 100)
    const shortId2 = findIdWithRatio('1/1', 200)

    const items: MasonryItemInput[] = [
      {
        article_id: tallId,
        title: '非常长的两行标题用于触发更高的高度估算并占据左侧首张卡片',
        tags: ['architecture'],
      },
      { article_id: shortId1, title: '短卡一' },
      { article_id: shortId2, title: '短卡二' },
    ]

    const res = distributeMasonry(items)
    // First item goes to left (0 <= 0), second goes to right (tall > 0)
    expect(res.left[0].item.article_id).toBe(tallId)
    expect(res.right[0].item.article_id).toBe(shortId1)
    // Because left (3/4 + 2 lines + tags) is taller than right (1/1 + 1 line), 3rd card goes to right!
    expect(res.right[1].item.article_id).toBe(shortId2)
    expect(res.left).toHaveLength(1)
    expect(res.right).toHaveLength(2)
  })

  it('handles empty list cleanly', () => {
    expect(distributeMasonry([])).toEqual({
      left: [],
      right: [],
      leftHeight: 0,
      rightHeight: 0,
    })
  })
})

describe('parseHashRoute — #Sudo article & revision deep links', () => {
  it('parses article routes with optional tabs and ?revision= query strings', () => {
    expect(parseHashRoute('#/a/art_63')).toEqual({
      view: 'article',
      articleId: 'art_63',
      articleTab: 'article',
    })
    expect(parseHashRoute('#/a/art_63?revision=63')).toEqual({
      view: 'article',
      articleId: 'art_63',
      articleTab: 'article',
    })
    expect(parseHashRoute('#/a/art_63/history?revision=63')).toEqual({
      view: 'article',
      articleId: 'art_63',
      articleTab: 'history',
    })
    expect(parseHashRoute('#/a/art_63/issues')).toEqual({
      view: 'article',
      articleId: 'art_63',
      articleTab: 'issues',
    })
    expect(parseHashRoute('#/a/art_63/discussions')).toEqual({
      view: 'article',
      articleId: 'art_63',
      articleTab: 'discussions',
    })
    expect(parseHashRoute('#/a/art_63/forks')).toEqual({
      view: 'article',
      articleId: 'art_63',
      articleTab: 'forks',
    })
  })

  it('parses write, edit, audit, profile, and default feed routes', () => {
    expect(parseHashRoute('#/write')).toEqual({ view: 'write', editArticleId: null })
    expect(parseHashRoute('#/write?edit=art_63')).toEqual({
      view: 'write',
      editArticleId: 'art_63',
    })
    expect(parseHashRoute('#/audit')).toEqual({ view: 'audit' })
    expect(parseHashRoute('#/profile')).toEqual({ view: 'profile' })
    expect(parseHashRoute('')).toEqual({ view: 'feed' })
    expect(parseHashRoute('#/unknown')).toEqual({ view: 'feed' })
  })
})

describe('v2.1 vote bar, weight breakdown, and opacity percentage helpers', () => {
  it('computes vote bar green percentage and returns null when total weight is 0', () => {
    expect(computeVoteBarPercent(0, 0)).toBeNull()
    expect(computeVoteBarPercent(-1, 0)).toBeNull()
    expect(computeVoteBarPercent(4.2, 0)).toBe(100)
    expect(computeVoteBarPercent(0, 2.5)).toBe(0)
    expect(computeVoteBarPercent(3, 1)).toBe(75)
    expect(computeVoteBarPercent(1, 3)).toBe(25)
  })

  it('builds accessible aria-label for ArticleCard weighted vote row using core formatVoteWeight', () => {
    const label = buildArticleVoteAriaLabel(4.2, 1.5, 2, 1, formatVoteWeight)
    expect(label).toBe('加权赞同 4.2，加权反对 1.5，共 3 人投票')

    const largeLabel = buildArticleVoteAriaLabel(1240, 128.4, 500, 42, formatVoteWeight)
    expect(largeLabel).toBe('加权赞同 1.2k，加权反对 128，共 542 人投票')

    const zeroLabel = buildArticleVoteAriaLabel(0, 0, 0, 0, formatVoteWeight)
    expect(zeroLabel).toBe('加权赞同 0，加权反对 0，共 0 人投票')
  })

  it('formats vote weight multiplier and breakdown chips in canonical order', () => {
    expect(formatVoteMultiplier(1)).toBe('1')
    expect(formatVoteMultiplier(2.5)).toBe('2.5')
    expect(formatVoteMultiplier(2.356)).toBe('2.36')
    expect(formatVoteMultiplier(6.0)).toBe('6')

    const chips = buildVoteWeightBreakdownItems({
      base: 1,
      account_age: 0.85,
      open_source: 0.32,
      followers: 0.28,
      ai_attestations: 2,
    })
    expect(chips.map((c) => `${c.label}:${c.formatted}`)).toEqual([
      '基础:+1',
      '账号年龄:+0.85',
      '开源:+0.32',
      '关注者:+0.28',
      'AI 认证:+2',
    ])
  })

  it('converts sticker opacity between 0..1 floats and slider integer percentages cleanly', () => {
    expect(opacityToPercent(0.4)).toBe(40)
    expect(opacityToPercent(0.8)).toBe(80)
    expect(opacityToPercent(0.15)).toBe(15)
    expect(percentToOpacity(40)).toBe(0.4)
    expect(percentToOpacity(85)).toBe(0.85)
  })
})

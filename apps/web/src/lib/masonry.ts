export type CoverAspectRatio = '3/4' | '1/1' | '4/5'

export interface MasonryItemInput {
  article_id: string
  title: string
  summary?: string
  tags?: readonly string[]
  forked_from?: { article_id: string; revision_seq: number } | null
}

export interface MasonryPlacedItem<T> {
  item: T
  aspectRatio: CoverAspectRatio
  titleLines: number
  estimatedHeight: number
}

export interface MasonryColumns<T> {
  left: MasonryPlacedItem<T>[]
  right: MasonryPlacedItem<T>[]
  leftHeight: number
  rightHeight: number
}

const ASPECT_RATIOS: readonly CoverAspectRatio[] = ['3/4', '1/1', '4/5']

const ASPECT_HEIGHT_MULTIPLIER: Record<CoverAspectRatio, number> = {
  '3/4': 4 / 3,
  '1/1': 1,
  '4/5': 5 / 4,
}

/**
 * Deterministic 32-bit FNV-1a string hash.
 * Shared by masonry aspect selection and deterministic CoverArt fallbacks.
 */
export function hashSeed32(seed: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/**
 * Deterministically picks one of the Xiaohongshu-style cover ratios (3:4 / 1:1 / 4:5)
 * from an article seed (typically `article_id`).
 */
export function getCoverAspectRatio(seed: string): CoverAspectRatio {
  return ASPECT_RATIOS[hashSeed32(seed) % ASPECT_RATIOS.length]
}

/**
 * Estimates clamped (1–2) display lines for a card title at ~170px mobile column width.
 * Counts full-width / CJK glyphs as 1.0 unit and ASCII/narrow characters as 0.55 units.
 */
export function estimateTitleLines(title: string, maxLines = 2): number {
  const trimmed = title.trim()
  if (!trimmed) return 1

  let visualUnits = 0
  for (const ch of trimmed) {
    const cp = ch.codePointAt(0) ?? 0
    const isWide =
      (cp >= 0x2e80 && cp <= 0x9fff) ||
      (cp >= 0xac00 && cp <= 0xd7af) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xff00 && cp <= 0xffef) ||
      cp > 0xffff
    visualUnits += isWide ? 1.0 : 0.55
  }

  const charsPerLine = 11
  return Math.min(maxLines, Math.max(1, Math.ceil(visualUnits / charsPerLine)))
}

/**
 * Estimates card outer height (including vertical column gap) for greedy balancing.
 */
export function estimateCardHeight(
  item: MasonryItemInput,
  aspectRatio: CoverAspectRatio,
  columnWidth = 175,
): number {
  const coverHeight = columnWidth * ASPECT_HEIGHT_MULTIPLIER[aspectRatio]
  const titleLines = estimateTitleLines(item.title, 2)
  const titleHeight = titleLines * 19
  const tagOrForkRowHeight =
    (item.tags && item.tags.length > 0) || item.forked_from ? 20 : 0
  // Weighted vote row + footer (avatar + author + stars + annotations) + inner padding + gap
  const chromeHeight = 74
  return Math.round(coverHeight + titleHeight + tagOrForkRowHeight + chromeHeight)
}

/**
 * Greedily distributes items into 2 height-balanced columns while preserving top-to-bottom reading flow.
 */
export function distributeMasonry<T extends MasonryItemInput>(
  items: readonly T[],
  columnWidth = 175,
): MasonryColumns<T> {
  const left: MasonryPlacedItem<T>[] = []
  const right: MasonryPlacedItem<T>[] = []
  let leftHeight = 0
  let rightHeight = 0

  for (const item of items) {
    const aspectRatio = getCoverAspectRatio(item.article_id)
    const titleLines = estimateTitleLines(item.title, 2)
    const estimatedHeight = estimateCardHeight(item, aspectRatio, columnWidth)
    const placed: MasonryPlacedItem<T> = {
      item,
      aspectRatio,
      titleLines,
      estimatedHeight,
    }

    if (leftHeight <= rightHeight) {
      left.push(placed)
      leftHeight += estimatedHeight
    } else {
      right.push(placed)
      rightHeight += estimatedHeight
    }
  }

  return { left, right, leftHeight, rightHeight }
}

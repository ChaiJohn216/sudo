export interface SentenceOverlapRange {
  /** Global 0-based sentence index matching data-sidx */
  index: number
  /** Deterministic sentence hash matching data-shash */
  hash: string
  /** Overlap amount (e.g. overlapping character count); entries <= 0 are ignored */
  overlap: number
  /** Optional total length of the sentence; used as tie-breaker (higher coverage wins) */
  totalLength?: number
}

/**
 * Pure function that snaps a user's text selection to the single sentence with
 * the greatest overlap.
 *
 * Tie-breaking order (deterministic):
 * 1. Largest `overlap`
 * 2. Highest coverage ratio (`overlap / totalLength`, i.e. tighter match) when both have valid `totalLength`
 * 3. Smallest `index` (earlier sentence in reading order)
 */
export function pickSentence(
  ranges: readonly SentenceOverlapRange[],
): SentenceOverlapRange | null {
  let best: SentenceOverlapRange | null = null

  for (const candidate of ranges) {
    if (!Number.isFinite(candidate.overlap) || candidate.overlap <= 0) {
      continue
    }
    if (!best) {
      best = candidate
      continue
    }
    if (candidate.overlap > best.overlap) {
      best = candidate
      continue
    }
    if (candidate.overlap === best.overlap) {
      const candLen =
        candidate.totalLength && candidate.totalLength > 0 ? candidate.totalLength : null
      const bestLen = best.totalLength && best.totalLength > 0 ? best.totalLength : null
      if (candLen !== null && bestLen !== null && candLen !== bestLen) {
        if (candLen < bestLen) {
          best = candidate
        }
        continue
      }
      if (candidate.index < best.index) {
        best = candidate
      }
    }
  }

  return best
}

/**
 * Computes numeric overlap length between two half-open intervals [aStart, aEnd) and [bStart, bEnd).
 */
export function computeIntervalOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): number {
  const start = Math.max(Math.min(aStart, aEnd), Math.min(bStart, bEnd))
  const end = Math.min(Math.max(aStart, aEnd), Math.max(bStart, bEnd))
  return Math.max(0, end - start)
}

/**
 * Measures character overlap between the browser's active Selection and every
 * `<span data-sidx data-shash>` element inside `container`.
 */
export function measureSelectionRanges(
  selection: Selection,
  container: HTMLElement,
): SentenceOverlapRange[] {
  if (selection.rangeCount === 0 || selection.isCollapsed) {
    return []
  }

  const sentenceEls = container.querySelectorAll<HTMLElement>('[data-sidx][data-shash]')
  if (sentenceEls.length === 0) return []

  const results: SentenceOverlapRange[] = []

  for (const el of sentenceEls) {
    const rawIdx = el.dataset.sidx
    const hash = el.dataset.shash
    if (rawIdx === undefined || !hash) continue
    const index = Number(rawIdx)
    if (!Number.isInteger(index) || index < 0) continue

    let overlap = 0
    const spanRange = document.createRange()
    spanRange.selectNodeContents(el)

    for (let r = 0; r < selection.rangeCount; r++) {
      const selRange = selection.getRangeAt(r)
      if (!selRange.intersectsNode(el)) continue

      const clipped = document.createRange()
      const startCmp = selRange.compareBoundaryPoints(Range.START_TO_START, spanRange)
      if (startCmp >= 0) {
        clipped.setStart(selRange.startContainer, selRange.startOffset)
      } else {
        clipped.setStart(spanRange.startContainer, spanRange.startOffset)
      }

      const endCmp = selRange.compareBoundaryPoints(Range.END_TO_END, spanRange)
      if (endCmp <= 0) {
        clipped.setEnd(selRange.endContainer, selRange.endOffset)
      } else {
        clipped.setEnd(spanRange.endContainer, spanRange.endOffset)
      }

      const text = clipped.toString().replace(/\s+/g, ' ').trim()
      overlap += text.length
    }

    if (overlap > 0) {
      const totalLength = (el.textContent ?? '').replace(/\s+/g, ' ').trim().length
      results.push({ index, hash, overlap, totalLength })
    }
  }

  return results
}

/**
 * Checks whether a browser Selection currently falls entirely inside `container`.
 */
export function isSelectionInsideContainer(
  selection: Selection,
  container: HTMLElement,
): boolean {
  if (selection.rangeCount === 0) return false
  for (let i = 0; i < selection.rangeCount; i++) {
    const range = selection.getRangeAt(i)
    if (
      container.contains(range.commonAncestorContainer) ||
      range.intersectsNode(container)
    ) {
      return true
    }
  }
  return false
}

/**
 * Snaps the browser's Selection to the full contents of a sentence `span`.
 */
export function snapSelectionToElement(selection: Selection, element: HTMLElement): void {
  const range = document.createRange()
  range.selectNodeContents(element)
  selection.removeAllRanges()
  selection.addRange(range)
}

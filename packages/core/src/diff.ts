import {
  parseArticleBlocks,
  type ArticleBlock,
  type HeadingBlock,
  type ListBlock,
  type ParagraphBlock,
  type Sentence,
} from './sentences.js'
import type {
  AnnotationState,
  ArticleState,
  ReplyState,
  SentenceAggregate,
  SentenceCarryover,
} from './types.js'

export interface InlineDiffSegment {
  op: 'equal' | 'delete' | 'insert'
  text: string
}

export type SentenceDiffOp =
  | {
      kind: 'equal'
      sentence: Sentence
      baseSentence: Sentence
    }
  | {
      kind: 'replace'
      oldSentence: Sentence
      newSentence: Sentence
      inlineDiff: InlineDiffSegment[]
      similarity: number
    }
  | {
      kind: 'delete'
      oldSentence: Sentence
    }
  | {
      kind: 'insert'
      newSentence: Sentence
    }

export interface CodeLineDiff {
  op: 'equal' | 'delete' | 'insert'
  line: string
}

export type DiffBlock =
  | {
      type: 'heading'
      status: 'equal' | 'modified' | 'added' | 'removed'
      level: 1 | 2 | 3 | 4 | 5 | 6
      ops: SentenceDiffOp[]
    }
  | {
      type: 'paragraph'
      status: 'equal' | 'modified' | 'added' | 'removed'
      blockquote?: boolean
      ops: SentenceDiffOp[]
    }
  | {
      type: 'list'
      status: 'equal' | 'modified' | 'added' | 'removed'
      ordered: boolean
      items: Array<{
        status: 'equal' | 'modified' | 'added' | 'removed'
        ops: SentenceDiffOp[]
      }>
    }
  | {
      type: 'codeblock'
      status: 'equal' | 'modified' | 'added' | 'removed'
      lang: string
      lines: CodeLineDiff[]
    }

export interface SentenceModificationPair {
  oldSentence: Sentence
  newSentence: Sentence
  inlineDiff: InlineDiffSegment[]
  similarity: number
}

export interface ArticleDiffStats {
  equalSentences: number
  addedSentences: number
  deletedSentences: number
  modifiedSentences: number
  hasChanges: boolean
}

export interface ArticleDiffResult {
  blocks: DiffBlock[]
  modifiedPairs: SentenceModificationPair[]
  deletedSentences: Sentence[]
  addedSentences: Sentence[]
  stats: ArticleDiffStats
}

// Tokenize CJK chars individually, ASCII identifiers/numbers as words, whitespace runs, or single punctuation
const INLINE_TOKEN_RE = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]|[A-Za-z0-9_]+|\s+|[^\sA-Za-z0-9_\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g

function tokenizeInline(text: string): string[] {
  return text.match(INLINE_TOKEN_RE) ?? []
}

function mergeSegments(segments: InlineDiffSegment[]): InlineDiffSegment[] {
  const out: InlineDiffSegment[] = []
  for (const seg of segments) {
    if (!seg.text) continue
    const prev = out[out.length - 1]
    if (prev && prev.op === seg.op) {
      prev.text += seg.text
    } else {
      out.push({ ...seg })
    }
  }
  return out
}

/**
 * Generic bounded LCS diff over arbitrary key-comparable sequences.
 * For very large sequences where m * n > maxCells, trims common prefix/suffix
 * and falls back cleanly to delete-all + insert-all to guarantee linear worst-case time.
 */
function lcsDiff<T>(
  a: readonly T[],
  b: readonly T[],
  keyOf: (item: T) => string,
  maxCells = 250_000,
): Array<{ op: 'equal'; aItem: T; bItem: T } | { op: 'delete'; aItem: T } | { op: 'insert'; bItem: T }> {
  const aKeys = a.map(keyOf)
  const bKeys = b.map(keyOf)

  // Trim identical prefix & suffix first (handles huge documents with localized edits in O(N))
  let prefix = 0
  const minLen = Math.min(a.length, b.length)
  while (prefix < minLen && aKeys[prefix] === bKeys[prefix]) {
    prefix++
  }

  let suffix = 0
  while (
    suffix < minLen - prefix &&
    aKeys[a.length - 1 - suffix] === bKeys[b.length - 1 - suffix]
  ) {
    suffix++
  }

  const out: Array<
    { op: 'equal'; aItem: T; bItem: T } | { op: 'delete'; aItem: T } | { op: 'insert'; bItem: T }
  > = []

  for (let i = 0; i < prefix; i++) {
    out.push({ op: 'equal', aItem: a[i], bItem: b[i] })
  }

  const aMidLen = a.length - prefix - suffix
  const bMidLen = b.length - prefix - suffix

  if (aMidLen === 0) {
    for (let j = 0; j < bMidLen; j++) {
      out.push({ op: 'insert', bItem: b[prefix + j] })
    }
  } else if (bMidLen === 0) {
    for (let i = 0; i < aMidLen; i++) {
      out.push({ op: 'delete', aItem: a[prefix + i] })
    }
  } else if (aMidLen * bMidLen > maxCells) {
    for (let i = 0; i < aMidLen; i++) {
      out.push({ op: 'delete', aItem: a[prefix + i] })
    }
    for (let j = 0; j < bMidLen; j++) {
      out.push({ op: 'insert', bItem: b[prefix + j] })
    }
  } else {
    const stride = bMidLen + 1
    const dp = new Int32Array((aMidLen + 1) * stride)
    for (let i = aMidLen - 1; i >= 0; i--) {
      const ak = aKeys[prefix + i]
      const row = i * stride
      const nextRow = (i + 1) * stride
      for (let j = bMidLen - 1; j >= 0; j--) {
        if (ak === bKeys[prefix + j]) {
          dp[row + j] = dp[nextRow + j + 1] + 1
        } else {
          const down = dp[nextRow + j]
          const right = dp[row + j + 1]
          dp[row + j] = down >= right ? down : right
        }
      }
    }

    let i = 0
    let j = 0
    while (i < aMidLen && j < bMidLen) {
      if (aKeys[prefix + i] === bKeys[prefix + j]) {
        out.push({ op: 'equal', aItem: a[prefix + i], bItem: b[prefix + j] })
        i++
        j++
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
        out.push({ op: 'delete', aItem: a[prefix + i] })
        i++
      } else {
        out.push({ op: 'insert', bItem: b[prefix + j] })
        j++
      }
    }
    while (i < aMidLen) {
      out.push({ op: 'delete', aItem: a[prefix + i] })
      i++
    }
    while (j < bMidLen) {
      out.push({ op: 'insert', bItem: b[prefix + j] })
      j++
    }
  }

  for (let k = 0; k < suffix; k++) {
    out.push({
      op: 'equal',
      aItem: a[a.length - suffix + k],
      bItem: b[b.length - suffix + k],
    })
  }

  return out
}

/**
 * Computes character/word-level GitHub-style inline diff between two plain sentences.
 */
export function diffInlineText(oldText: string, newText: string): InlineDiffSegment[] {
  if (oldText === newText) {
    return oldText ? [{ op: 'equal', text: oldText }] : []
  }
  const a = tokenizeInline(oldText)
  const b = tokenizeInline(newText)
  const raw = lcsDiff(a, b, (tok) => tok, 160_000)
  const segments: InlineDiffSegment[] = raw.map((step) => {
    if (step.op === 'equal') return { op: 'equal', text: step.bItem }
    if (step.op === 'delete') return { op: 'delete', text: step.aItem }
    return { op: 'insert', text: step.bItem }
  })
  return mergeSegments(segments)
}

function buildBigrams(text: string): Map<string, number> {
  const norm = text.trim().toLowerCase().replace(/\s+/g, ' ')
  const map = new Map<string, number>()
  if (norm.length === 0) return map
  if (norm.length === 1) {
    map.set(norm, 1)
    return map
  }
  for (let i = 0; i < norm.length - 1; i++) {
    const bg = norm.slice(i, i + 2)
    map.set(bg, (map.get(bg) ?? 0) + 1)
  }
  return map
}

export function sentenceSimilarity(a: string, b: string): number {
  if (a === b) return 1
  const mapA = buildBigrams(a)
  const mapB = buildBigrams(b)
  let totalA = 0
  let totalB = 0
  for (const c of mapA.values()) totalA += c
  for (const c of mapB.values()) totalB += c
  if (totalA === 0 || totalB === 0) return 0
  let overlap = 0
  for (const [bg, countA] of mapA.entries()) {
    const countB = mapB.get(bg)
    if (countB) overlap += Math.min(countA, countB)
  }
  return (2 * overlap) / (totalA + totalB)
}

function diffSentenceLists(
  baseSentences: readonly Sentence[],
  targetSentences: readonly Sentence[],
): SentenceDiffOp[] {
  const raw = lcsDiff(baseSentences, targetSentences, (s) => s.hash)
  const ops: SentenceDiffOp[] = []

  let idx = 0
  while (idx < raw.length) {
    const cur = raw[idx]
    if (cur.op === 'equal') {
      ops.push({ kind: 'equal', sentence: cur.bItem, baseSentence: cur.aItem })
      idx++
      continue
    }

    // Collect contiguous non-equal hunk of deletes & inserts
    const deletes: Sentence[] = []
    const inserts: Sentence[] = []
    while (idx < raw.length && raw[idx].op !== 'equal') {
      const step = raw[idx]
      if (step.op === 'delete') deletes.push(step.aItem)
      else if (step.op === 'insert') inserts.push(step.bItem)
      idx++
    }

    if (deletes.length === 0) {
      for (const s of inserts) ops.push({ kind: 'insert', newSentence: s })
      continue
    }
    if (inserts.length === 0) {
      for (const s of deletes) ops.push({ kind: 'delete', oldSentence: s })
      continue
    }

    // Pair modified sentences inside the hunk by highest similarity (or 1-to-1 when single pair in same block)
    const pairThreshold = deletes.length === 1 && inserts.length === 1 ? 0.08 : 0.25
    const candidates: Array<{ di: number; ii: number; sim: number }> = []
    for (let di = 0; di < deletes.length; di++) {
      for (let ii = 0; ii < inserts.length; ii++) {
        const sim = sentenceSimilarity(deletes[di].text, inserts[ii].text)
        if (sim >= pairThreshold) {
          candidates.push({ di, ii, sim })
        }
      }
    }
    candidates.sort((a, b) => b.sim - a.sim || Math.abs(a.di - a.ii) - Math.abs(b.di - b.ii))

    const matchedDelete = new Map<number, { ii: number; sim: number }>()
    const matchedInsert = new Set<number>()
    for (const c of candidates) {
      if (matchedDelete.has(c.di) || matchedInsert.has(c.ii)) continue
      matchedDelete.set(c.di, { ii: c.ii, sim: c.sim })
      matchedInsert.add(c.ii)
    }

    // Emit in natural reading order: walk inserts & deletes preserving relative order
    let emittedInsertUpTo = 0
    for (let di = 0; di < deletes.length; di++) {
      const match = matchedDelete.get(di)
      if (!match) {
        ops.push({ kind: 'delete', oldSentence: deletes[di] })
        continue
      }
      while (emittedInsertUpTo < match.ii) {
        if (!matchedInsert.has(emittedInsertUpTo)) {
          ops.push({ kind: 'insert', newSentence: inserts[emittedInsertUpTo] })
        }
        emittedInsertUpTo++
      }
      const oldS = deletes[di]
      const newS = inserts[match.ii]
      ops.push({
        kind: 'replace',
        oldSentence: oldS,
        newSentence: newS,
        inlineDiff: diffInlineText(oldS.text, newS.text),
        similarity: Number(match.sim.toFixed(3)),
      })
      emittedInsertUpTo = Math.max(emittedInsertUpTo, match.ii + 1)
    }
    while (emittedInsertUpTo < inserts.length) {
      if (!matchedInsert.has(emittedInsertUpTo)) {
        ops.push({ kind: 'insert', newSentence: inserts[emittedInsertUpTo] })
      }
      emittedInsertUpTo++
    }
  }

  return ops
}

function blockKey(block: ArticleBlock): string {
  switch (block.type) {
    case 'heading':
      return `h${block.level}:${block.sentences.map((s) => s.hash).join(',')}`
    case 'paragraph':
      return `p${block.blockquote ? 'q' : ''}:${block.sentences.map((s) => s.hash).join(',')}`
    case 'list':
      return `l${block.ordered ? 'o' : 'u'}:${block.items.map((it) => it.sentences.map((s) => s.hash).join(',')).join('|')}`
    case 'codeblock':
      return `c:${block.lang}:${block.code}`
  }
}

function blockPlainText(block: ArticleBlock): string {
  switch (block.type) {
    case 'heading':
    case 'paragraph':
      return block.sentences.map((s) => s.text).join(' ')
    case 'list':
      return block.items.map((it) => it.sentences.map((s) => s.text).join(' ')).join('\n')
    case 'codeblock':
      return block.code
  }
}

function blocksCompatibleForPair(a: ArticleBlock, b: ArticleBlock): boolean {
  if (a.type !== b.type) return false
  if (a.type === 'paragraph' && b.type === 'paragraph') {
    return Boolean(a.blockquote) === Boolean(b.blockquote)
  }
  return true
}

function blockAsRemoved(block: ArticleBlock): DiffBlock {
  switch (block.type) {
    case 'heading':
      return {
        type: 'heading',
        status: 'removed',
        level: block.level,
        ops: block.sentences.map((s) => ({ kind: 'delete', oldSentence: s })),
      }
    case 'paragraph':
      return {
        type: 'paragraph',
        status: 'removed',
        blockquote: block.blockquote,
        ops: block.sentences.map((s) => ({ kind: 'delete', oldSentence: s })),
      }
    case 'list':
      return {
        type: 'list',
        status: 'removed',
        ordered: block.ordered,
        items: block.items.map((it) => ({
          status: 'removed',
          ops: it.sentences.map((s) => ({ kind: 'delete', oldSentence: s })),
        })),
      }
    case 'codeblock':
      return {
        type: 'codeblock',
        status: 'removed',
        lang: block.lang,
        lines: block.code.split('\n').map((line) => ({ op: 'delete', line })),
      }
  }
}

function blockAsAdded(block: ArticleBlock): DiffBlock {
  switch (block.type) {
    case 'heading':
      return {
        type: 'heading',
        status: 'added',
        level: block.level,
        ops: block.sentences.map((s) => ({ kind: 'insert', newSentence: s })),
      }
    case 'paragraph':
      return {
        type: 'paragraph',
        status: 'added',
        blockquote: block.blockquote,
        ops: block.sentences.map((s) => ({ kind: 'insert', newSentence: s })),
      }
    case 'list':
      return {
        type: 'list',
        status: 'added',
        ordered: block.ordered,
        items: block.items.map((it) => ({
          status: 'added',
          ops: it.sentences.map((s) => ({ kind: 'insert', newSentence: s })),
        })),
      }
    case 'codeblock':
      return {
        type: 'codeblock',
        status: 'added',
        lang: block.lang,
        lines: block.code.split('\n').map((line) => ({ op: 'insert', line })),
      }
  }
}

function blockAsEqual(base: ArticleBlock, target: ArticleBlock): DiffBlock {
  switch (target.type) {
    case 'heading': {
      const baseH = base as HeadingBlock
      return {
        type: 'heading',
        status: 'equal',
        level: target.level,
        ops: target.sentences.map((s, i) => ({
          kind: 'equal',
          sentence: s,
          baseSentence: baseH.sentences[i] ?? s,
        })),
      }
    }
    case 'paragraph': {
      const baseP = base as ParagraphBlock
      return {
        type: 'paragraph',
        status: 'equal',
        blockquote: target.blockquote,
        ops: target.sentences.map((s, i) => ({
          kind: 'equal',
          sentence: s,
          baseSentence: baseP.sentences[i] ?? s,
        })),
      }
    }
    case 'list': {
      const baseL = base as ListBlock
      return {
        type: 'list',
        status: 'equal',
        ordered: target.ordered,
        items: target.items.map((it, idx) => ({
          status: 'equal',
          ops: it.sentences.map((s, si) => ({
            kind: 'equal',
            sentence: s,
            baseSentence: baseL.items[idx]?.sentences[si] ?? s,
          })),
        })),
      }
    }
    case 'codeblock':
      return {
        type: 'codeblock',
        status: 'equal',
        lang: target.lang,
        lines: target.code.split('\n').map((line) => ({ op: 'equal', line })),
      }
  }
}

function diffPairedBlocks(base: ArticleBlock, target: ArticleBlock): DiffBlock {
  if (base.type === 'heading' && target.type === 'heading') {
    const ops = diffSentenceLists(base.sentences, target.sentences)
    const changed = base.level !== target.level || ops.some((o) => o.kind !== 'equal')
    return {
      type: 'heading',
      status: changed ? 'modified' : 'equal',
      level: target.level,
      ops,
    }
  }
  if (base.type === 'paragraph' && target.type === 'paragraph') {
    const ops = diffSentenceLists(base.sentences, target.sentences)
    const changed = ops.some((o) => o.kind !== 'equal')
    return {
      type: 'paragraph',
      status: changed ? 'modified' : 'equal',
      blockquote: target.blockquote,
      ops,
    }
  }
  if (base.type === 'list' && target.type === 'list') {
    const itemDiff = lcsDiff(
      base.items,
      target.items,
      (it) => it.sentences.map((s) => s.hash).join(','),
    )
    const items: Array<{ status: 'equal' | 'modified' | 'added' | 'removed'; ops: SentenceDiffOp[] }> = []

    let idx = 0
    while (idx < itemDiff.length) {
      const step = itemDiff[idx]
      if (step.op === 'equal') {
        items.push({
          status: 'equal',
          ops: step.bItem.sentences.map((s, si) => ({
            kind: 'equal',
            sentence: s,
            baseSentence: step.aItem.sentences[si] ?? s,
          })),
        })
        idx++
        continue
      }
      const dels: ListBlock['items'] = []
      const ins: ListBlock['items'] = []
      while (idx < itemDiff.length && itemDiff[idx].op !== 'equal') {
        const s = itemDiff[idx]
        if (s.op === 'delete') dels.push(s.aItem)
        else if (s.op === 'insert') ins.push(s.bItem)
        idx++
      }
      const pairCount = Math.min(dels.length, ins.length)
      for (let k = 0; k < pairCount; k++) {
        const ops = diffSentenceLists(dels[k].sentences, ins[k].sentences)
        items.push({ status: 'modified', ops })
      }
      for (let k = pairCount; k < dels.length; k++) {
        items.push({
          status: 'removed',
          ops: dels[k].sentences.map((s) => ({ kind: 'delete', oldSentence: s })),
        })
      }
      for (let k = pairCount; k < ins.length; k++) {
        items.push({
          status: 'added',
          ops: ins[k].sentences.map((s) => ({ kind: 'insert', newSentence: s })),
        })
      }
    }
    const changed = base.ordered !== target.ordered || items.some((it) => it.status !== 'equal')
    return {
      type: 'list',
      status: changed ? 'modified' : 'equal',
      ordered: target.ordered,
      items,
    }
  }
  if (base.type === 'codeblock' && target.type === 'codeblock') {
    const lineRaw = lcsDiff(base.code.split('\n'), target.code.split('\n'), (l) => l)
    const lines: CodeLineDiff[] = lineRaw.map((step) => {
      if (step.op === 'equal') return { op: 'equal', line: step.bItem }
      if (step.op === 'delete') return { op: 'delete', line: step.aItem }
      return { op: 'insert', line: step.bItem }
    })
    const changed = base.lang !== target.lang || lines.some((l) => l.op !== 'equal')
    return {
      type: 'codeblock',
      status: changed ? 'modified' : 'equal',
      lang: target.lang,
      lines,
    }
  }
  return blockAsAdded(target)
}

/**
 * Computes a structured block + sentence + inline-token GitHub-style diff between two Markdown revisions.
 */
export function diffArticleDocuments(baseMd: string, targetMd: string): ArticleDiffResult {
  const baseBlocks = parseArticleBlocks(baseMd)
  const targetBlocks = parseArticleBlocks(targetMd)
  const raw = lcsDiff(baseBlocks, targetBlocks, blockKey)

  const blocks: DiffBlock[] = []
  let idx = 0
  while (idx < raw.length) {
    const step = raw[idx]
    if (step.op === 'equal') {
      blocks.push(blockAsEqual(step.aItem, step.bItem))
      idx++
      continue
    }

    const delBlocks: ArticleBlock[] = []
    const insBlocks: ArticleBlock[] = []
    while (idx < raw.length && raw[idx].op !== 'equal') {
      const s = raw[idx]
      if (s.op === 'delete') delBlocks.push(s.aItem)
      else if (s.op === 'insert') insBlocks.push(s.bItem)
      idx++
    }

    if (delBlocks.length === 0) {
      for (const b of insBlocks) blocks.push(blockAsAdded(b))
      continue
    }
    if (insBlocks.length === 0) {
      for (const b of delBlocks) blocks.push(blockAsRemoved(b))
      continue
    }

    // Match compatible deleted & inserted blocks inside this changed region by similarity
    const candidates: Array<{ di: number; ii: number; sim: number }> = []
    const threshold = delBlocks.length === 1 && insBlocks.length === 1 ? 0.05 : 0.2
    for (let di = 0; di < delBlocks.length; di++) {
      for (let ii = 0; ii < insBlocks.length; ii++) {
        if (!blocksCompatibleForPair(delBlocks[di], insBlocks[ii])) continue
        const sim = sentenceSimilarity(blockPlainText(delBlocks[di]), blockPlainText(insBlocks[ii]))
        if (sim >= threshold) {
          candidates.push({ di, ii, sim })
        }
      }
    }
    candidates.sort((a, b) => b.sim - a.sim || Math.abs(a.di - a.ii) - Math.abs(b.di - b.ii))

    const matchedDel = new Map<number, number>()
    const matchedIns = new Set<number>()
    for (const c of candidates) {
      if (matchedDel.has(c.di) || matchedIns.has(c.ii)) continue
      matchedDel.set(c.di, c.ii)
      matchedIns.add(c.ii)
    }

    let insCursor = 0
    for (let di = 0; di < delBlocks.length; di++) {
      const ii = matchedDel.get(di)
      if (ii === undefined) {
        blocks.push(blockAsRemoved(delBlocks[di]))
        continue
      }
      while (insCursor < ii) {
        if (!matchedIns.has(insCursor)) {
          blocks.push(blockAsAdded(insBlocks[insCursor]))
        }
        insCursor++
      }
      blocks.push(diffPairedBlocks(delBlocks[di], insBlocks[ii]))
      insCursor = Math.max(insCursor, ii + 1)
    }
    while (insCursor < insBlocks.length) {
      if (!matchedIns.has(insCursor)) {
        blocks.push(blockAsAdded(insBlocks[insCursor]))
      }
      insCursor++
    }
  }

  const modifiedPairs: SentenceModificationPair[] = []
  const deletedSentences: Sentence[] = []
  const addedSentences: Sentence[] = []
  let equalSentences = 0
  let hasCodeChanges = false

  const collectOps = (ops: readonly SentenceDiffOp[]) => {
    for (const op of ops) {
      if (op.kind === 'equal') {
        equalSentences++
      } else if (op.kind === 'replace') {
        modifiedPairs.push({
          oldSentence: op.oldSentence,
          newSentence: op.newSentence,
          inlineDiff: op.inlineDiff,
          similarity: op.similarity,
        })
      } else if (op.kind === 'delete') {
        deletedSentences.push(op.oldSentence)
      } else if (op.kind === 'insert') {
        addedSentences.push(op.newSentence)
      }
    }
  }

  for (const b of blocks) {
    if (b.type === 'heading' || b.type === 'paragraph') {
      collectOps(b.ops)
    } else if (b.type === 'list') {
      for (const it of b.items) collectOps(it.ops)
    } else if (b.type === 'codeblock' && b.status !== 'equal') {
      hasCodeChanges = true
    }
  }

  const stats: ArticleDiffStats = {
    equalSentences,
    addedSentences: addedSentences.length,
    deletedSentences: deletedSentences.length,
    modifiedSentences: modifiedPairs.length,
    hasChanges:
      modifiedPairs.length > 0 ||
      deletedSentences.length > 0 ||
      addedSentences.length > 0 ||
      hasCodeChanges,
  }

  return {
    blocks,
    modifiedPairs,
    deletedSentences,
    addedSentences,
    stats,
  }
}

export interface ResolvedSentenceAnnotation extends AnnotationState {
  /** True when this annotation originally targeted an older version of the sentence and was explicitly carried over by the author */
  carriedOver: boolean
  /** Revision seq in which the author explicitly opted to carry this annotation over */
  carriedByRevisionSeq?: number
  /** Original sentence text when the reader wrote this annotation (shown transparently so meaning shifts cannot be hidden) */
  originalSentenceText?: string
}

export interface RevisionSentenceView {
  /** Aggregates strictly matching each hash without carryover (used for struck-through historical sentences & edit carryover picker) */
  directAggregatesByHash: Record<string, SentenceAggregate>
  /** Aggregates for sentences in targetRevisionSeq, including author-approved explicit carryovers */
  effectiveAggregatesByHash: Record<string, SentenceAggregate>
  /** Resolved annotation lists per effective sentence hash in targetRevisionSeq (tagged with carriedOver provenance) */
  annotationsByEffectiveHash: Record<string, ResolvedSentenceAnnotation[]>
  /** Explicit carryovers targeting a sentence hash in targetRevisionSeq */
  carriedOverTargets: Record<string, Array<SentenceCarryover & { revision_seq: number }>>
}

function round4(n: number): number {
  const r = Number(n.toFixed(4))
  return r === 0 ? 0 : r
}

function buildAggregate(
  articleId: string,
  sentenceHash: string,
  anns: readonly AnnotationState[],
  replyCountByAnnotationId: ReadonlyMap<string, number>,
): SentenceAggregate {
  let agree = 0
  let argue = 0
  let agreeWeight = 0
  let argueWeight = 0
  let commentCount = 0
  const annotationIds: string[] = []

  for (const ann of anns) {
    if (ann.stance === 'agree') {
      agree++
      agreeWeight = round4(agreeWeight + ann.weight)
    } else if (ann.stance === 'argue') {
      argue++
      argueWeight = round4(argueWeight + ann.weight)
    }
    annotationIds.push(ann.annotation_id)
    commentCount += 1 + (replyCountByAnnotationId.get(ann.annotation_id) ?? 0)
  }

  const totalWeight = agreeWeight + argueWeight
  return {
    article_id: articleId,
    sentence_hash: sentenceHash,
    agree,
    argue,
    agreeWeight,
    argueWeight,
    agreeRatio: totalWeight > 0 ? round4(agreeWeight / totalWeight) : null,
    annotation_count: anns.length,
    comment_count: commentCount,
    annotation_ids: annotationIds,
  }
}

/**
 * Resolves revision-scoped sentence annotations & author-approved comment carryovers.
 *
 * Guarantees:
 * 1. Comments on an edited sentence NEVER silently jump to the edited sentence by default.
 * 2. Only explicit on-chain `sentence_carryovers` up to `targetRevisionSeq` propagate comments forward.
 * 3. Every carried-over comment retains its exact `originalSentenceText`, `revision_seq`, and `carriedByRevisionSeq`
 *    so readers can always verify provenance and catch semantic reversals.
 */
export function resolveSentenceViewForRevision(
  article: Pick<ArticleState, 'article_id' | 'revisions'>,
  targetRevisionSeq: number,
  annotations: readonly AnnotationState[],
  replies: readonly ReplyState[],
): RevisionSentenceView {
  const replyCountByAnnotationId = new Map<string, number>()
  for (const r of replies) {
    replyCountByAnnotationId.set(
      r.annotation_id,
      (replyCountByAnnotationId.get(r.annotation_id) ?? 0) + 1,
    )
  }

  // Group direct annotations by their exact sentence_hash
  const directAnnsByHash = new Map<string, AnnotationState[]>()
  for (const ann of annotations) {
    if (ann.article_id !== article.article_id) continue
    const list = directAnnsByHash.get(ann.sentence_hash)
    if (list) list.push(ann)
    else directAnnsByHash.set(ann.sentence_hash, [ann])
  }
  for (const list of directAnnsByHash.values()) {
    list.sort((a, b) => a.seq - b.seq)
  }

  const directAggregatesByHash: Record<string, SentenceAggregate> = {}
  for (const [hash, list] of directAnnsByHash.entries()) {
    directAggregatesByHash[hash] = buildAggregate(
      article.article_id,
      hash,
      list,
      replyCountByAnnotationId,
    )
  }

  // Build reverse carryover graph for all revisions up to targetRevisionSeq
  const reverseEdges = new Map<string, Array<SentenceCarryover & { revision_seq: number }>>()
  const sortedRevs = article.revisions
    .filter((r) => r.seq <= targetRevisionSeq)
    .slice()
    .sort((a, b) => a.seq - b.seq)

  for (const rev of sortedRevs) {
    if (!rev.sentence_carryovers || rev.sentence_carryovers.length === 0) continue
    for (const co of rev.sentence_carryovers) {
      if (co.from_sentence_hash === co.to_sentence_hash) continue
      const list = reverseEdges.get(co.to_sentence_hash)
      const edge = { ...co, revision_seq: rev.seq }
      if (list) list.push(edge)
      else reverseEdges.set(co.to_sentence_hash, [edge])
    }
  }

  // Collect all candidate sentence hashes: direct hashes + all carryover targets
  const allHashes = new Set<string>([...directAnnsByHash.keys(), ...reverseEdges.keys()])
  const effectiveAggregatesByHash: Record<string, SentenceAggregate> = {}
  const annotationsByEffectiveHash: Record<string, ResolvedSentenceAnnotation[]> = {}
  const carriedOverTargets: Record<string, Array<SentenceCarryover & { revision_seq: number }>> = {}

  for (const targetHash of allHashes) {
    const directEdges = reverseEdges.get(targetHash)
    if (directEdges && directEdges.length > 0) {
      carriedOverTargets[targetHash] = directEdges
    }

    // BFS backwards through explicit carryovers (handles chained v1 -> v2 -> v3 carryovers safely without cycles)
    const visited = new Set<string>([targetHash])
    const ancestorMeta = new Map<string, { carriedByRevisionSeq: number }>()
    const queue: Array<{ hash: string; firstCarrySeq?: number }> = [{ hash: targetHash }]

    while (queue.length > 0) {
      const cur = queue.shift()!
      const incoming = reverseEdges.get(cur.hash)
      if (!incoming) continue
      for (const edge of incoming) {
        if (visited.has(edge.from_sentence_hash)) continue
        visited.add(edge.from_sentence_hash)
        const carriedBySeq = cur.firstCarrySeq ?? edge.revision_seq
        ancestorMeta.set(edge.from_sentence_hash, { carriedByRevisionSeq: carriedBySeq })
        queue.push({ hash: edge.from_sentence_hash, firstCarrySeq: carriedBySeq })
      }
    }

    const seenAnnIds = new Set<string>()
    const resolvedList: ResolvedSentenceAnnotation[] = []

    for (const ann of directAnnsByHash.get(targetHash) ?? []) {
      if (seenAnnIds.has(ann.annotation_id)) continue
      seenAnnIds.add(ann.annotation_id)
      resolvedList.push({
        ...ann,
        carriedOver: false,
      })
    }

    for (const [ancestorHash, meta] of ancestorMeta.entries()) {
      for (const ann of directAnnsByHash.get(ancestorHash) ?? []) {
        if (seenAnnIds.has(ann.annotation_id)) continue
        seenAnnIds.add(ann.annotation_id)
        resolvedList.push({
          ...ann,
          carriedOver: true,
          carriedByRevisionSeq: meta.carriedByRevisionSeq,
          originalSentenceText: ann.sentence_text,
        })
      }
    }

    if (resolvedList.length > 0) {
      resolvedList.sort((a, b) => a.seq - b.seq)
      annotationsByEffectiveHash[targetHash] = resolvedList
      effectiveAggregatesByHash[targetHash] = buildAggregate(
        article.article_id,
        targetHash,
        resolvedList,
        replyCountByAnnotationId,
      )
    }
  }

  return {
    directAggregatesByHash,
    effectiveAggregatesByHash,
    annotationsByEffectiveHash,
    carriedOverTargets,
  }
}

export interface Sentence {
  /** Global 0-based sentence index across the entire document */
  index: number
  /** Original Markdown substring for this sentence */
  raw: string
  /** Plain text with inline Markdown syntax stripped */
  text: string
  /** 16-char lowercase hex FNV-1a 64-bit hash of normalized plain text */
  hash: string
}

export interface HeadingBlock {
  type: 'heading'
  level: 1 | 2 | 3 | 4 | 5 | 6
  sentences: Sentence[]
}

export interface ParagraphBlock {
  type: 'paragraph'
  blockquote?: boolean
  sentences: Sentence[]
}

export interface ListItemBlock {
  sentences: Sentence[]
}

export interface ListBlock {
  type: 'list'
  ordered: boolean
  items: ListItemBlock[]
}

export interface CodeBlock {
  type: 'codeblock'
  lang: string
  code: string
}

export type ArticleBlock = HeadingBlock | ParagraphBlock | ListBlock | CodeBlock

const FNV_OFFSET_BASIS = 0xcbf29ce484222325n
const FNV_PRIME = 0x100000001b3n
const MASK_64 = 0xffffffffffffffffn

const textEncoder = new TextEncoder()

export function hashSentenceText(text: string): string {
  const normalized = text.trim().replace(/\s+/g, ' ').toLowerCase()
  const bytes = textEncoder.encode(normalized)
  let hash = FNV_OFFSET_BASIS
  for (let i = 0; i < bytes.length; i++) {
    hash ^= BigInt(bytes[i])
    hash = (hash * FNV_PRIME) & MASK_64
  }
  return hash.toString(16).padStart(16, '0')
}

const HARD_SPLIT_CHARS = new Set(['。', '！', '？', '!', '?', '；', ';', '…'])

const DIRECTIONAL_CLOSING_CHARS = new Set(['”', '’', '」', '』', '）', ')', '】', '》'])

function isClosingCharAt(text: string, sentenceStart: number, pos: number): boolean {
  const ch = text[pos]
  if (!ch) return false
  if (DIRECTIONAL_CLOSING_CHARS.has(ch)) return true
  if (ch === '"' || ch === "'") {
    let count = 0
    for (let k = sentenceStart; k < pos; k++) {
      if (text[k] !== ch) continue
      // Skip intra-word apostrophes like "It's" or "don't"
      if (
        ch === "'" &&
        k > sentenceStart &&
        k + 1 < pos &&
        /[A-Za-z0-9]/.test(text[k - 1]) &&
        /[A-Za-z0-9]/.test(text[k + 1])
      ) {
        continue
      }
      count++
    }
    return count % 2 === 1
  }
  return false
}

const KNOWN_ABBREVIATIONS = new Set([
  'dr.',
  'mr.',
  'mrs.',
  'ms.',
  'prof.',
  'sr.',
  'jr.',
  'st.',
  'etc.',
  'vs.',
  'al.',
  'cf.',
  'fig.',
  'no.',
  'inc.',
  'ltd.',
  'corp.',
  'co.',
  'vol.',
  'ch.',
  'sec.',
  'pp.',
  'ed.',
  'eds.',
  'est.',
  'approx.',
  'dept.',
  'ref.',
  'rev.',
  'gen.',
  'gov.',
  'rep.',
  'sen.',
  'mt.',
  'ft.',
  'jan.',
  'feb.',
  'mar.',
  'apr.',
  'jun.',
  'jul.',
  'aug.',
  'sep.',
  'sept.',
  'oct.',
  'nov.',
  'dec.',
  'ph.d.',
  'm.d.',
  'b.a.',
  'm.a.',
  'e.g.',
  'i.e.',
  'a.m.',
  'p.m.',
  'u.s.',
  'u.s.a.',
  'u.k.',
  'p.s.',
])

function makeSentinelPrefix(input: string): string {
  let start = '\uE000'
  while (input.includes(start)) {
    start += '\uE000'
  }
  return start
}

function maskInlineCode(
  input: string,
  mask: (original: string) => string,
): string {
  let out = ''
  let i = 0
  while (i < input.length) {
    if (input[i] === '`') {
      let tickLen = 0
      while (i + tickLen < input.length && input[i + tickLen] === '`') {
        tickLen++
      }
      // Find matching closing run of exact tickLen backticks
      let j = i + tickLen
      let found = -1
      while (j < input.length) {
        if (input[j] === '`') {
          let closeLen = 0
          while (j + closeLen < input.length && input[j + closeLen] === '`') {
            closeLen++
          }
          if (closeLen === tickLen) {
            found = j
            break
          }
          j += closeLen
        } else {
          j++
        }
      }
      if (found !== -1) {
        const span = input.slice(i, found + tickLen)
        out += mask(span)
        i = found + tickLen
      } else {
        out += input.slice(i, i + tickLen)
        i += tickLen
      }
    } else {
      out += input[i]
      i++
    }
  }
  return out
}

function unmaskAll(text: string, tokens: string[], sentinelStart: string): string {
  if (tokens.length === 0) return text
  const escaped = sentinelStart.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`${escaped}(\\d+)\uE001`, 'g')
  let result = text
  // Iteratively unmask in case a masked link/bold wrapped a masked inline code span
  for (let pass = 0; pass < 4; pass++) {
    const next = result.replace(re, (_, idx) => tokens[Number(idx)] ?? '')
    if (next === result) break
    result = next
  }
  return result
}

function maskInlineSyntax(input: string): {
  masked: string
  tokens: string[]
  sentinelStart: string
} {
  const sentinelStart = makeSentinelPrefix(input)
  const tokens: string[] = []
  const mask = (original: string): string => {
    const id = tokens.length
    tokens.push(original)
    return `${sentinelStart}${id}\uE001`
  }

  // 1. Inline code spans (supports multi-backtick spans)
  let working = maskInlineCode(input, mask)

  // 2. Markdown images and links: ![alt](url) and [text](url)
  working = working.replace(
    /!?\[(?:[^\[\]]|\[[^\]]*\])*\]\((?:[^()\n]|\([^()\n]*\))*\)/g,
    (m) => mask(m),
  )

  // 3. Bare http(s) URLs (keep trailing sentence punctuation outside mask)
  working = working.replace(/\bhttps?:\/\/[^\s<>()\[\]]+/g, (m) => {
    const trimmed = m.replace(/[.,!?;:)'"”’」』）】》]+$/, '')
    const suffix = m.slice(trimmed.length)
    return trimmed.length > 0 ? mask(trimmed) + suffix : m
  })

  // 4. Bold, underline-bold, strikethrough, and non-math italic spans
  working = working.replace(/\*\*(?!\s)((?:[^*\n]|\*(?!\*))+?(?<!\s))\*\*/g, (m) => mask(m))
  working = working.replace(
    /(?<![\p{L}\p{N}_])__(?!\s)((?:[^_\n]|_(?!_))+?(?<!\s))__(?![\p{L}\p{N}_])/gu,
    (m) => mask(m),
  )
  working = working.replace(/~~(?!\s)([^~\n]+?(?<!\s))~~/g, (m) => mask(m))
  working = working.replace(/(?<!\*)\*(?!\s)([^*\n]+?(?<!\s))\*(?!\*)/g, (m) => mask(m))

  return { masked: working, tokens, sentinelStart }
}

function stripInlineCodeToPlain(
  input: string,
  protect: (codeText: string) => string,
): string {
  let out = ''
  let i = 0
  while (i < input.length) {
    if (input[i] === '`') {
      let tickLen = 0
      while (i + tickLen < input.length && input[i + tickLen] === '`') {
        tickLen++
      }
      let j = i + tickLen
      let found = -1
      while (j < input.length) {
        if (input[j] === '`') {
          let closeLen = 0
          while (j + closeLen < input.length && input[j + closeLen] === '`') {
            closeLen++
          }
          if (closeLen === tickLen) {
            found = j
            break
          }
          j += closeLen
        } else {
          j++
        }
      }
      if (found !== -1) {
        let inner = input.slice(i + tickLen, found)
        if (
          inner.length >= 2 &&
          inner.startsWith(' ') &&
          inner.endsWith(' ') &&
          /[^ ]/.test(inner)
        ) {
          inner = inner.slice(1, -1)
        }
        out += protect(inner)
        i = found + tickLen
      } else {
        out += input.slice(i, i + tickLen)
        i += tickLen
      }
    } else {
      out += input[i]
      i++
    }
  }
  return out
}

function stripMarkdown(raw: string): string {
  const sentinelStart = makeSentinelPrefix(raw)
  const codeTokens: string[] = []
  const protect = (plainCode: string): string => {
    const id = codeTokens.length
    codeTokens.push(plainCode)
    return `${sentinelStart}${id}\uE001`
  }

  // Protect inline code contents before stripping links & emphasis
  let text = stripInlineCodeToPlain(raw, protect)

  // Images ![alt](url) -> alt
  text = text.replace(/!\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')

  // Links [label](url) -> label
  text = text.replace(/\[([^\]]+)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')

  // Bold / strikethrough / italic (repeat once for nested bold+italic)
  for (let pass = 0; pass < 2; pass++) {
    text = text.replace(/\*\*(?!\s)((?:[^*\n]|\*(?!\*))+?(?<!\s))\*\*/g, '$1')
    text = text.replace(
      /(?<![\p{L}\p{N}_])__(?!\s)((?:[^_\n]|_(?!_))+?(?<!\s))__(?![\p{L}\p{N}_])/gu,
      '$1',
    )
    text = text.replace(/~~(?!\s)([^~\n]+?(?<!\s))~~/g, '$1')
    text = text.replace(/(?<!\*)\*(?!\s)([^*\n]+?(?<!\s))\*(?!\*)/g, '$1')
    text = text.replace(
      /(?<![\p{L}\p{N}_])_(?!\s)([^_\n]+?(?<!\s))_(?![\p{L}\p{N}_])/gu,
      '$1',
    )
  }

  // Unescape markdown punctuation escapes
  text = text.replace(/\\([\\`*_{}[\]()#+\-.!~>])/g, '$1')

  // Restore protected inline-code plain text
  text = unmaskAll(text, codeTokens, sentinelStart)

  return text.replace(/\s*\n\s*/g, ' ').trim()
}

function isAbbreviationBeforeDot(text: string, dotIndex: number): boolean {
  // Walk backwards over ASCII letters and dots to extract candidate abbreviation token
  let start = dotIndex - 1
  while (start >= 0 && /[A-Za-z.]/.test(text[start])) {
    start--
  }
  const token = text.slice(start + 1, dotIndex + 1).toLowerCase()
  if (token.length <= 1) return false

  // Multi-dot acronyms / abbreviations like e.g., i.e., U.S., U.S.A., a.m., p.m.
  if (/^(?:[a-z]\.){2,}$/.test(token)) {
    return true
  }

  // Check exact known abbreviation or trailing segment after a dot
  if (KNOWN_ABBREVIATIONS.has(token)) {
    return true
  }
  const lastSegment = token.slice(token.lastIndexOf('.', token.length - 2) + 1)
  if (KNOWN_ABBREVIATIONS.has(lastSegment)) {
    return true
  }

  // Single uppercase initial followed by a period and a capitalized word (e.g., "J. K. Rowling")
  if (token.length === 2 && /^[A-Z]\.$/.test(text.slice(dotIndex - 1, dotIndex + 1))) {
    const prevChar = dotIndex >= 2 ? text[dotIndex - 2] : ''
    if (!prevChar || /[\s("“‘（]/.test(prevChar)) {
      return true
    }
  }

  return false
}

function splitMaskedIntoRawSentences(masked: string): string[] {
  const slices: string[] = []
  let start = 0
  let i = 0

  const emitUntil = (end: number) => {
    const part = masked.slice(start, end).trim()
    if (part.length > 0) {
      slices.push(part)
    }
    start = end
    while (start < masked.length && /\s/.test(masked[start])) {
      start++
    }
  }

  while (i < masked.length) {
    const ch = masked[i]

    if (HARD_SPLIT_CHARS.has(ch)) {
      i++
      while (i < masked.length && HARD_SPLIT_CHARS.has(masked[i])) {
        i++
      }
      while (i < masked.length && isClosingCharAt(masked, start, i)) {
        i++
      }
      emitUntil(i)
      i = Math.max(i, start)
      continue
    }

    if (ch === '.') {
      let dotEnd = i
      while (dotEnd < masked.length && masked[dotEnd] === '.') {
        dotEnd++
      }
      const dotCount = dotEnd - i

      if (dotCount >= 3) {
        // ASCII ellipsis "..."
        let end = dotEnd
        while (end < masked.length && isClosingCharAt(masked, start, end)) {
          end++
        }
        const nextChar = masked[end]
        if (!nextChar || /\s/.test(nextChar) || nextChar.charCodeAt(0) > 127) {
          emitUntil(end)
          i = Math.max(end, start)
          continue
        }
        i = dotEnd
        continue
      }

      if (dotCount === 2) {
        // Range operator like 0..10 — never split
        i = dotEnd
        continue
      }

      // Single ASCII period: only split if followed (after optional closing quotes/brackets) by whitespace or end
      let afterClose = i + 1
      while (afterClose < masked.length && isClosingCharAt(masked, start, afterClose)) {
        afterClose++
      }
      const nextChar = masked[afterClose]
      const atBoundary = afterClose === masked.length || /\s/.test(nextChar)

      if (atBoundary && !isAbbreviationBeforeDot(masked, i)) {
        emitUntil(afterClose)
        i = Math.max(afterClose, start)
        continue
      }
    }

    i++
  }

  if (start < masked.length) {
    const tail = masked.slice(start).trim()
    if (tail.length > 0) {
      slices.push(tail)
    }
  }

  return slices
}

function splitTextUnit(rawUnit: string, counter: { next: number }): Sentence[] {
  const trimmed = rawUnit.trim()
  if (!trimmed) return []

  const { masked, tokens, sentinelStart } = maskInlineSyntax(trimmed)
  const maskedParts = splitMaskedIntoRawSentences(masked)
  const sentences: Sentence[] = []

  for (const part of maskedParts) {
    const raw = unmaskAll(part, tokens, sentinelStart).trim()
    if (!raw) continue
    const text = stripMarkdown(raw)
    if (!text) continue
    sentences.push({
      index: counter.next++,
      raw,
      text,
      hash: hashSentenceText(text),
    })
  }

  return sentences
}

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/
const HEADING_RE = /^ {0,3}(#{1,6})\s+(.+?)(?:\s+#+\s*)?$/
const THEMATIC_BREAK_RE = /^ {0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/
const BLOCKQUOTE_RE = /^ {0,3}>\s?(.*)$/
const UNORDERED_LIST_RE = /^ *[-*+]\s+(.+)$/
const ORDERED_LIST_RE = /^ *\d+\.\s+(.+)$/

function isBlockStarter(line: string): boolean {
  return (
    FENCE_OPEN_RE.test(line) ||
    HEADING_RE.test(line) ||
    THEMATIC_BREAK_RE.test(line) ||
    BLOCKQUOTE_RE.test(line) ||
    UNORDERED_LIST_RE.test(line) ||
    ORDERED_LIST_RE.test(line)
  )
}

export function parseArticleBlocks(md: string): ArticleBlock[] {
  const lines = md.replace(/\r\n?/g, '\n').split('\n')
  const blocks: ArticleBlock[] = []
  const counter = { next: 0 }

  let i = 0
  while (i < lines.length) {
    const line = lines[i]

    // Skip blank lines and thematic breaks
    if (/^\s*$/.test(line) || THEMATIC_BREAK_RE.test(line)) {
      i++
      continue
    }

    // Fenced code block (never split into sentences)
    const fenceMatch = FENCE_OPEN_RE.exec(line)
    if (fenceMatch) {
      const fence = fenceMatch[1]
      const fenceChar = fence[0]
      const fenceLen = fence.length
      const lang = fenceMatch[2].trim().split(/\s+/)[0] ?? ''
      const closeRe = new RegExp(`^ {0,3}${fenceChar}{${fenceLen},}\\s*$`)
      const codeLines: string[] = []
      i++
      while (i < lines.length && !closeRe.test(lines[i])) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length) i++ // consume closing fence
      blocks.push({
        type: 'codeblock',
        lang,
        code: codeLines.join('\n'),
      })
      continue
    }

    // ATX Heading
    const headingMatch = HEADING_RE.exec(line)
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6
      const sentences = splitTextUnit(headingMatch[2], counter)
      if (sentences.length > 0) {
        blocks.push({
          type: 'heading',
          level,
          sentences,
        })
      }
      i++
      continue
    }

    // Blockquote (emitted as paragraph with blockquote: true to keep block union clean)
    if (BLOCKQUOTE_RE.test(line)) {
      const quoteLines: string[] = []
      while (i < lines.length) {
        const qm = BLOCKQUOTE_RE.exec(lines[i])
        if (!qm) break
        quoteLines.push(qm[1])
        i++
      }
      // Split blockquote into paragraphs on empty quoted lines
      let buf: string[] = []
      const flushQuote = () => {
        if (buf.length === 0) return
        const sentences = splitTextUnit(buf.join('\n'), counter)
        if (sentences.length > 0) {
          blocks.push({
            type: 'paragraph',
            blockquote: true,
            sentences,
          })
        }
        buf = []
      }
      for (const ql of quoteLines) {
        if (/^\s*$/.test(ql)) {
          flushQuote()
        } else {
          buf.push(ql)
        }
      }
      flushQuote()
      continue
    }

    // List (unordered or ordered)
    const ulMatch = UNORDERED_LIST_RE.exec(line)
    const olMatch = ulMatch ? null : ORDERED_LIST_RE.exec(line)
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch)
      const itemRe = ordered ? ORDERED_LIST_RE : UNORDERED_LIST_RE
      const items: ListItemBlock[] = []

      while (i < lines.length) {
        const m = itemRe.exec(lines[i])
        if (!m) break
        const itemLines = [m[1]]
        i++
        while (
          i < lines.length &&
          !/^\s*$/.test(lines[i]) &&
          !isBlockStarter(lines[i])
        ) {
          itemLines.push(lines[i].trim())
          i++
        }
        const sentences = splitTextUnit(itemLines.join('\n'), counter)
        if (sentences.length > 0) {
          items.push({ sentences })
        }
      }

      if (items.length > 0) {
        blocks.push({
          type: 'list',
          ordered,
          items,
        })
      }
      continue
    }

    // Paragraph
    const paraLines: string[] = [line]
    i++
    while (i < lines.length && !/^\s*$/.test(lines[i]) && !isBlockStarter(lines[i])) {
      paraLines.push(lines[i])
      i++
    }
    const sentences = splitTextUnit(paraLines.join('\n'), counter)
    if (sentences.length > 0) {
      blocks.push({
        type: 'paragraph',
        sentences,
      })
    }
  }

  return blocks
}

export function extractSentences(md: string): Sentence[] {
  const blocks = parseArticleBlocks(md)
  const out: Sentence[] = []
  for (const block of blocks) {
    if (block.type === 'heading' || block.type === 'paragraph') {
      out.push(...block.sentences)
    } else if (block.type === 'list') {
      for (const item of block.items) {
        out.push(...item.sentences)
      }
    }
  }
  return out
}

export function getSentence(md: string, index: number): Sentence | undefined {
  if (!Number.isInteger(index) || index < 0) return undefined
  const blocks = parseArticleBlocks(md)
  for (const block of blocks) {
    if (block.type === 'heading' || block.type === 'paragraph') {
      for (const s of block.sentences) {
        if (s.index === index) return s
      }
    } else if (block.type === 'list') {
      for (const item of block.items) {
        for (const s of item.sentences) {
          if (s.index === index) return s
        }
      }
    }
  }
  return undefined
}

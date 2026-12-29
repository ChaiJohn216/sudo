import { ExternalLink, ShieldAlert } from 'lucide-react'
import { Fragment } from 'react'

export type InlineToken =
  | { type: 'text'; text: string }
  | { type: 'strong'; text: string }
  | { type: 'code'; text: string }
  | { type: 'link'; label: string; href: string }
  | { type: 'external-image-link'; alt: string; href: string; host: string }

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'codeblock'; lang: string; code: string }
  | { type: 'list'; ordered?: boolean; items: InlineToken[][] }
  | { type: 'blockquote'; inlines: InlineToken[] }
  | { type: 'hr' }
  | { type: 'paragraph'; inlines: InlineToken[] }

function parseSafeHttpUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw.trim())
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed
    }
    return null
  } catch {
    return null
  }
}

export function parseInlineMarkdown(line: string): InlineToken[] {
  const tokens: InlineToken[] = []
  // Match images ![alt](url), links [label](url), inline `code`, or **bold**
  const pattern = /!\[([^\]]*)\]\(([^)\s]+)\)|\[([^\]]+)\]\(([^)\s]+)\)|`([^`]+)`|\*\*([^*]+)\*\*/g
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', text: line.slice(lastIndex, match.index) })
    }

    if (match[1] !== undefined && match[2] !== undefined) {
      const safe = parseSafeHttpUrl(match[2])
      if (safe) {
        tokens.push({
          type: 'external-image-link',
          alt: match[1] || '外部图片证据',
          href: safe.toString(),
          host: safe.host,
        })
      } else {
        tokens.push({ type: 'text', text: `[已拦截不安全图片链接: ${match[1] || 'image'}]` })
      }
    } else if (match[3] !== undefined && match[4] !== undefined) {
      const safe = parseSafeHttpUrl(match[4])
      if (safe) {
        tokens.push({ type: 'link', label: match[3], href: safe.toString() })
      } else {
        tokens.push({ type: 'text', text: match[3] })
      }
    } else if (match[5] !== undefined) {
      tokens.push({ type: 'code', text: match[5] })
    } else if (match[6] !== undefined) {
      tokens.push({ type: 'strong', text: match[6] })
    }

    lastIndex = pattern.lastIndex
  }

  if (lastIndex < line.length) {
    tokens.push({ type: 'text', text: line.slice(lastIndex) })
  }
  return tokens.length > 0 ? tokens : [{ type: 'text', text: line }]
}

export function parseSafeMarkdown(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const blocks: MarkdownBlock[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed) {
      i++
      continue
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim()
      const codeLines: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length) i++
      blocks.push({ type: 'codeblock', lang, code: codeLines.join('\n') })
      continue
    }

    // Thematic break (---, ***, ___)
    if (/^(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' })
      i++
      continue
    }

    // Headings
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed)
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length as 1 | 2 | 3,
        text: headingMatch[2].trim(),
      })
      i++
      continue
    }

    // Blockquote
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = []
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        const inner = lines[i].trim().replace(/^>\s?/, '')
        if (inner) quoteLines.push(inner)
        i++
      }
      if (quoteLines.length > 0) {
        blocks.push({ type: 'blockquote', inlines: parseInlineMarkdown(quoteLines.join(' ')) })
      }
      continue
    }

    // Bullet or numbered list
    if (/^([-*]|\d+\.)\s+/.test(trimmed)) {
      const ordered = /^\d+\.\s+/.test(trimmed)
      const listRe = ordered ? /^\d+\.\s+/ : /^[-*]\s+/
      const items: InlineToken[][] = []
      while (i < lines.length && listRe.test(lines[i].trim())) {
        const text = lines[i].trim().replace(listRe, '')
        items.push(parseInlineMarkdown(text))
        i++
      }
      blocks.push({ type: 'list', ordered, items })
      continue
    }

    // Paragraph (join contiguous plain lines)
    const paraLines: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !/^(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/.test(lines[i].trim()) &&
      !/^#{1,3}\s+/.test(lines[i].trim()) &&
      !/^>\s?/.test(lines[i].trim()) &&
      !/^([-*]|\d+\.)\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim())
      i++
    }
    blocks.push({ type: 'paragraph', inlines: parseInlineMarkdown(paraLines.join(' ')) })
  }

  return blocks
}

export function renderInlineTokens(
  inlines: InlineToken[],
  options?: { stopLinkPropagation?: boolean; inlineImageCard?: boolean },
) {
  const stopProp = options?.stopLinkPropagation
  const imageDisplay = options?.inlineImageCard ? 'my-1.5 inline-flex w-full' : 'my-2 flex'
  return inlines.map((tok, idx) => {
    switch (tok.type) {
      case 'text':
        return <Fragment key={idx}>{tok.text}</Fragment>
      case 'strong':
        return (
          <strong key={idx} className="font-semibold text-neutral-950 dark:text-white">
            {tok.text}
          </strong>
        )
      case 'code':
        return (
          <code
            key={idx}
            className="rounded-md bg-black/[0.07] px-1.5 py-0.5 font-mono text-[12.5px] text-sky-800 dark:bg-white/[0.11] dark:text-sky-300"
          >
            {tok.text}
          </code>
        )
      case 'link':
        return (
          <a
            key={idx}
            href={tok.href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            onClick={stopProp ? (e) => e.stopPropagation() : undefined}
            className="inline-flex items-center gap-0.5 font-medium text-sky-600 underline decoration-sky-500/40 underline-offset-2 hover:text-sky-500 dark:text-sky-400"
          >
            {tok.label}
            <ExternalLink className="inline size-3 shrink-0" />
          </a>
        )
      case 'external-image-link':
        return (
          <a
            key={idx}
            href={tok.href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            onClick={stopProp ? (e) => e.stopPropagation() : undefined}
            className={`${imageDisplay} items-center justify-between gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-900 no-underline transition hover:bg-amber-500/15 dark:text-amber-200`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <ShieldAlert className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="truncate">
                <strong className="font-semibold">外链图片：{tok.alt}</strong>
                <span className="block truncate text-[11px] opacity-80">
                  已禁用自动加载以防追踪像素泄露 IP · 来源 {tok.host}
                </span>
              </span>
            </span>
            <ExternalLink className="size-3.5 shrink-0 opacity-75" />
          </a>
        )
    }
  })
}

function renderInlines(inlines: InlineToken[]) {
  return renderInlineTokens(inlines)
}

export function SafeMarkdown({ content, className = '' }: { content: string; className?: string }) {
  const blocks = parseSafeMarkdown(content)
  return (
    <div className={`space-y-3 text-[14.5px] leading-relaxed text-neutral-800 dark:text-neutral-200 ${className}`}>
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'heading':
            if (block.level === 1) {
              return (
                <h2 key={idx} className="pt-1 text-base font-bold text-neutral-950 dark:text-white">
                  {block.text}
                </h2>
              )
            }
            if (block.level === 2) {
              return (
                <h3 key={idx} className="pt-1 text-[15px] font-semibold text-neutral-950 dark:text-white">
                  {block.text}
                </h3>
              )
            }
            return (
              <h4 key={idx} className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                {block.text}
              </h4>
            )
          case 'codeblock':
            return (
              <pre
                key={idx}
                className="overflow-x-auto rounded-2xl bg-neutral-950/90 p-3.5 font-mono text-xs leading-relaxed text-sky-100 ring-1 ring-white/10"
              >
                <code>{block.code}</code>
              </pre>
            )
          case 'list': {
            const ListTag = block.ordered ? 'ol' : 'ul'
            return (
              <ListTag
                key={idx}
                className={block.ordered ? 'list-decimal space-y-1.5 pl-5' : 'list-disc space-y-1.5 pl-5'}
              >
                {block.items.map((item, j) => (
                  <li key={j}>{renderInlines(item)}</li>
                ))}
              </ListTag>
            )
          }
          case 'blockquote':
            return (
              <blockquote
                key={idx}
                className="rounded-r-xl border-l-3 border-sky-500/60 bg-black/[0.03] py-2 pr-3 pl-3.5 text-neutral-700 dark:bg-white/[0.04] dark:text-neutral-300"
              >
                {renderInlines(block.inlines)}
              </blockquote>
            )
          case 'hr':
            return <hr key={idx} className="my-2 border-black/[0.08] dark:border-white/[0.1]" />
          case 'paragraph':
            return <p key={idx}>{renderInlines(block.inlines)}</p>
        }
      })}
    </div>
  )
}

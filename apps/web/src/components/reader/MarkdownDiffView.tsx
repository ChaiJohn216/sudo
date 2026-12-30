import {
  diffArticleDocuments,
  type ArticleDiffResult,
  type CodeLineDiff,
  type DiffBlock,
  type InlineDiffSegment,
  type SentenceDiffOp,
} from '@ireport/core'
import { Fragment, useMemo } from 'react'

export function InlineDiffSpans({ segments }: { segments: readonly InlineDiffSegment[] }) {
  return (
    <>
      {segments.map((seg, i) => {
        if (seg.op === 'delete') {
          return (
            <del
              key={i}
              data-diff-op="delete"
              className="rounded-[3px] bg-rose-500/18 px-0.5 text-rose-800 line-through decoration-rose-500/85 decoration-[1.5px] dark:bg-rose-500/24 dark:text-rose-200"
            >
              {seg.text}
            </del>
          )
        }
        if (seg.op === 'insert') {
          return (
            <ins
              key={i}
              data-diff-op="insert"
              className="rounded-[3px] bg-emerald-500/20 px-0.5 text-emerald-950 no-underline ring-1 ring-emerald-500/35 dark:bg-emerald-500/24 dark:text-emerald-100"
            >
              {seg.text}
            </ins>
          )
        }
        return <Fragment key={i}>{seg.text}</Fragment>
      })}
    </>
  )
}

function renderCodeDiff(lang: string, status: DiffBlock['status'], lines: readonly CodeLineDiff[]) {
  const borderClass =
    status === 'added'
      ? 'ring-emerald-500/50'
      : status === 'removed'
        ? 'ring-rose-500/50'
        : status === 'modified'
          ? 'ring-amber-500/40'
          : 'ring-white/10'
  return (
    <div className={`max-w-full overflow-hidden rounded-2xl ring-1 ${borderClass}`}>
      <div className="flex items-center justify-between border-b border-white/10 bg-neutral-900 px-3 py-1 font-mono text-[10.5px] text-neutral-400">
        <span>{lang || 'code'}</span>
        {status !== 'equal' && (
          <span
            className={
              status === 'added'
                ? 'text-emerald-400'
                : status === 'removed'
                  ? 'text-rose-400'
                  : 'text-amber-300'
            }
          >
            {status === 'added' ? '+ 新增代码块' : status === 'removed' ? '- 删除代码块' : '~ 代码变更'}
          </span>
        )}
      </div>
      <pre className="max-w-full overflow-x-auto bg-neutral-950/92 py-2 font-mono text-xs leading-relaxed text-sky-100">
        <code>
          {lines.map((l, idx) => (
            <div
              key={idx}
              className={`px-3 ${
                l.op === 'delete'
                  ? 'bg-rose-500/22 text-rose-200 line-through decoration-rose-400/80'
                  : l.op === 'insert'
                    ? 'bg-emerald-500/22 text-emerald-200'
                    : ''
              }`}
            >
              <span className="mr-2 inline-block w-3 select-none opacity-65">
                {l.op === 'delete' ? '-' : l.op === 'insert' ? '+' : ' '}
              </span>
              {l.line || ' '}
            </div>
          ))}
        </code>
      </pre>
    </div>
  )
}

function renderReadOnlyOps(ops: readonly SentenceDiffOp[]) {
  return ops.map((op, idx) => {
    const spacer = idx > 0 ? ' ' : null
    if (op.kind === 'equal') {
      return (
        <Fragment key={`eq-${idx}`}>
          {spacer}
          <span>{op.sentence.text}</span>
        </Fragment>
      )
    }
    if (op.kind === 'delete') {
      return (
        <Fragment key={`del-${idx}`}>
          {spacer}
          <del
            data-diff-op="delete"
            className="rounded-[4px] bg-rose-500/18 px-1 text-rose-800 line-through decoration-rose-500/85 decoration-[1.5px] dark:bg-rose-500/24 dark:text-rose-200"
          >
            {op.oldSentence.text}
          </del>
        </Fragment>
      )
    }
    if (op.kind === 'insert') {
      return (
        <Fragment key={`ins-${idx}`}>
          {spacer}
          <ins
            data-diff-op="insert"
            className="rounded-[4px] bg-emerald-500/20 px-1 text-emerald-950 no-underline ring-1 ring-emerald-500/35 dark:bg-emerald-500/24 dark:text-emerald-100"
          >
            {op.newSentence.text}
          </ins>
        </Fragment>
      )
    }
    return (
      <Fragment key={`rep-${idx}`}>
        {spacer}
        <span data-diff-op="replace">
          <InlineDiffSpans segments={op.inlineDiff} />
        </span>
      </Fragment>
    )
  })
}

export function DiffStatsBadges({ diff }: { diff: ArticleDiffResult }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px]">
      {diff.stats.addedSentences > 0 && (
        <span className="rounded-full bg-emerald-500/16 px-2 py-0.5 font-semibold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
          +{diff.stats.addedSentences} 新增句
        </span>
      )}
      {diff.stats.modifiedSentences > 0 && (
        <span className="rounded-full bg-amber-500/16 px-2 py-0.5 font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
          ~{diff.stats.modifiedSentences} 修改句
        </span>
      )}
      {diff.stats.deletedSentences > 0 && (
        <span className="rounded-full bg-rose-500/16 px-2 py-0.5 font-semibold text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
          -{diff.stats.deletedSentences} 删除句
        </span>
      )}
      {!diff.stats.hasChanges && (
        <span className="rounded-full bg-black/[0.06] px-2 py-0.5 text-neutral-600 dark:bg-white/[0.09] dark:text-neutral-300">
          正文无变化
        </span>
      )}
    </div>
  )
}

/**
 * Standalone read-only GitHub-style Markdown diff preview (used in WritePage diff tab and MergeRequestBoard).
 */
export function MarkdownDiffView({
  baseMarkdown,
  targetMarkdown,
  emptyLabel = '与基线版本相比暂无正文改动。',
}: {
  baseMarkdown: string
  targetMarkdown: string
  emptyLabel?: string
}) {
  const diff = useMemo(
    () => diffArticleDocuments(baseMarkdown, targetMarkdown),
    [baseMarkdown, targetMarkdown],
  )

  if (!diff.stats.hasChanges) {
    return (
      <div className="rounded-2xl bg-black/[0.04] p-4 text-center text-xs text-neutral-500 dark:bg-white/[0.05] dark:text-neutral-400">
        {emptyLabel}
      </div>
    )
  }

  return (
    <div data-markdown-diff-view="true" className="space-y-3">
      <DiffStatsBadges diff={diff} />
      <div className="space-y-3 text-[14px] leading-[1.8] text-neutral-800 dark:text-neutral-200">
        {diff.blocks.map((block, bIdx) => {
          const blockRing =
            block.status === 'added'
              ? 'rounded-r-xl border-l-3 border-emerald-500 bg-emerald-500/[0.07] py-1 pr-2.5 pl-3'
              : block.status === 'removed'
                ? 'rounded-r-xl border-l-3 border-rose-500 bg-rose-500/[0.07] py-1 pr-2.5 pl-3'
                : block.status === 'modified'
                  ? 'rounded-r-xl border-l-3 border-amber-500/80 bg-amber-500/[0.04] py-1 pr-2.5 pl-3'
                  : ''

          if (block.type === 'codeblock') {
            return <div key={bIdx}>{renderCodeDiff(block.lang, block.status, block.lines)}</div>
          }
          if (block.type === 'heading') {
            return (
              <div
                key={bIdx}
                className={`font-bold text-neutral-950 dark:text-white ${
                  block.level === 1 ? 'text-base' : 'text-[15px]'
                } ${blockRing}`}
              >
                {renderReadOnlyOps(block.ops)}
              </div>
            )
          }
          if (block.type === 'list') {
            const ListTag = block.ordered ? 'ol' : 'ul'
            return (
              <ListTag
                key={bIdx}
                className={`${block.ordered ? 'list-decimal' : 'list-disc'} space-y-1.5 pl-5 ${blockRing}`}
              >
                {block.items.map((item, iIdx) => (
                  <li key={iIdx}>{renderReadOnlyOps(item.ops)}</li>
                ))}
              </ListTag>
            )
          }
          if (block.blockquote) {
            return (
              <blockquote
                key={bIdx}
                className={`rounded-r-xl border-l-3 border-sky-500/60 bg-black/[0.03] py-1.5 pr-3 pl-3 text-neutral-700 dark:bg-white/[0.04] dark:text-neutral-300 ${blockRing}`}
              >
                {renderReadOnlyOps(block.ops)}
              </blockquote>
            )
          }
          return (
            <p key={bIdx} className={blockRing}>
              {renderReadOnlyOps(block.ops)}
            </p>
          )
        })}
      </div>
    </div>
  )
}

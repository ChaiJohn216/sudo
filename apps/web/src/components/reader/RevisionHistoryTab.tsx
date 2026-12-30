import type { ArticleState, RevisionRecord } from '@ireport/core'
import { Download, Eye, GitCommitHorizontal, GitCompareArrows, GitMerge, Link2 } from 'lucide-react'
import { GlassButton, GlassCard } from '@/components/liquid-glass'
import { formatRelativeTime, getArticleRawUrl } from '@/lib/article-api'

export interface RevisionHistoryTabProps {
  article: ArticleState
  activeRevision: RevisionRecord
  onSelectRevision: (revisionSeq: number) => void
  onInspectDiff?: (targetRevisionSeq: number, baseRevisionSeq: number) => void
}

/**
 * Displays all immutable ledger revisions of an article (newest first) and
 * allows inspecting any historical revision or jumping straight into its GitHub-style Diff.
 */
export function RevisionHistoryTab({
  article,
  activeRevision,
  onSelectRevision,
  onInspectDiff,
}: RevisionHistoryTabProps) {
  const revisions = article.revisions.slice().reverse()

  return (
    <div className="space-y-2.5">
      <p className="px-1 text-xs text-neutral-600 dark:text-neutral-400">
        共 {revisions.length} 个链上修订版本。每条读者批注都严格绑定原句哈希，可随时对比任意版本的修改 Diff。
      </p>

      {revisions.map((rev, idx) => {
        const isLatest = rev.seq === article.latest_revision_seq
        const isCurrent = rev.seq === activeRevision.seq
        const revNumber = revisions.length - idx
        const prevRev = revisions[idx + 1]

        return (
          <GlassCard key={rev.seq} surface="frosted" adaptive={false} className="space-y-2.5 rounded-[22px] p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <GitCommitHorizontal className="size-4 shrink-0 text-sky-500" />
                  <span className="font-mono text-xs font-bold text-neutral-950 dark:text-white">
                    v{revNumber} · 区块 #{rev.seq}
                  </span>
                  {isLatest && (
                    <span className="rounded-full bg-emerald-500/18 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                      最新
                    </span>
                  )}
                  {isCurrent && (
                    <span className="rounded-full bg-sky-500/18 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                      当前查看
                    </span>
                  )}
                  {rev.merged_mr_id && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-violet-500/16 px-2 py-0.5 text-[10px] font-bold text-violet-700 dark:bg-violet-500/22 dark:text-violet-300">
                      <GitMerge className="size-2.5" />
                      合并自 MR
                      {rev.contributor ? ` · @${rev.contributor.github_login}` : ''}
                    </span>
                  )}
                  {rev.sentence_carryovers && rev.sentence_carryovers.length > 0 && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/16 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-500/22 dark:text-amber-200">
                      <Link2 className="size-2.5" />
                      保留 {rev.sentence_carryovers.length} 句原评论
                    </span>
                  )}
                </div>

                <p className="text-sm font-semibold break-words text-neutral-900 dark:text-neutral-100">
                  {rev.message || '初始发布'}
                </p>

                <div className="flex flex-wrap items-center gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                  <span>{formatRelativeTime(rev.timestamp)}</span>
                  <span>·</span>
                  <span className="font-mono">{rev.event_hash.slice(0, 12)}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <GlassButton
                size="sm"
                material={isCurrent ? 'clear' : 'tinted'}
                className={isCurrent ? '' : 'bg-sky-600 text-white'}
                onClick={() => onSelectRevision(rev.seq)}
                aria-label={`查看修订版本 v${revNumber} (区块 #${rev.seq})`}
              >
                <Eye className="size-3.5" />
                <span>{isCurrent ? '回到正文查看' : '查看此版本'}</span>
              </GlassButton>

              {prevRev && onInspectDiff && (
                <GlassButton
                  size="sm"
                  onClick={() => onInspectDiff(rev.seq, prevRev.seq)}
                  aria-label={`查看 v${revNumber - 1} 到 v${revNumber} 的修改 Diff`}
                >
                  <GitCompareArrows className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>对比 Diff</span>
                </GlassButton>
              )}

              <GlassButton asChild size="sm">
                <a
                  href={getArticleRawUrl(article.article_id, rev.seq)}
                  download
                  aria-label={`下载修订版本 v${revNumber} Markdown 源码`}
                >
                  <Download className="size-3.5" />
                  <span>下载 .md</span>
                </a>
              </GlassButton>
            </div>
          </GlassCard>
        )
      })}
    </div>
  )
}

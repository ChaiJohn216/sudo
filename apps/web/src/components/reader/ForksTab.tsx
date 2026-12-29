import type { ArticleCardDto } from '@ireport/core'
import { ArrowUpRight, GitFork, MessageSquare, Star } from 'lucide-react'
import { GlassButton, GlassCard } from '@/components/liquid-glass'
import { formatRelativeTime } from '@/lib/article-api'

export interface ForksTabProps {
  source?: ArticleCardDto | null
  forks: readonly ArticleCardDto[]
  forking: boolean
  onOpenArticle: (articleId: string) => void
  onFork: () => void
}

function ArticleMiniCard({
  item,
  badge,
  onClick,
}: {
  item: ArticleCardDto
  badge?: string
  onClick: () => void
}) {
  return (
    <GlassCard className="rounded-[22px] p-0">
      <button
        type="button"
        onClick={onClick}
        aria-label={`打开文章 @${item.author.github_login} / ${item.title}`}
        className="w-full cursor-pointer space-y-2 p-4 text-left transition hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            {badge && (
              <span className="inline-block rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                {badge}
              </span>
            )}
            <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
              @{item.author.github_login}
            </p>
            <h4 className="line-clamp-2 text-sm font-bold break-words text-neutral-950 dark:text-white">
              {item.title}
            </h4>
          </div>
          <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-neutral-400" />
        </div>

        {item.summary && (
          <p className="line-clamp-2 text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
            {item.summary}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-neutral-500 dark:text-neutral-400">
          <span className="inline-flex items-center gap-1">
            <Star className="size-3 text-amber-500" />
            {item.star_count}
          </span>
          <span className="inline-flex items-center gap-1">
            <MessageSquare className="size-3 text-sky-500" />
            {item.annotation_count}
          </span>
          <span>更新于 {formatRelativeTime(item.updated_at)}</span>
        </div>
      </button>
    </GlassCard>
  )
}

export function ForksTab({
  source,
  forks,
  forking,
  onOpenArticle,
  onFork,
}: ForksTabProps) {
  return (
    <div className="space-y-3">
      {source && (
        <div className="space-y-1.5">
          <p className="px-1 text-xs font-semibold text-neutral-600 dark:text-neutral-400">
            上游源文章
          </p>
          <ArticleMiniCard
            item={source}
            badge="Fork 来源"
            onClick={() => onOpenArticle(source.article_id)}
          />
        </div>
      )}

      <div className="flex items-center justify-between gap-2 px-1">
        <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">
          衍生分支 ({forks.length})
        </span>
        <GlassButton
          size="sm"
          disabled={forking}
          onClick={onFork}
          aria-label="Fork 这篇文章"
        >
          <GitFork className="size-3.5" />
          <span>{forking ? '正在 Fork…' : '创建我的 Fork'}</span>
        </GlassButton>
      </div>

      {forks.length === 0 ? (
        <GlassCard className="rounded-[24px] p-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
          暂无衍生 Fork。你可以 Fork 此文章，基于原文补充你的版本并继续迭代。
        </GlassCard>
      ) : (
        <div className="space-y-2.5">
          {forks.map((item) => (
            <ArticleMiniCard
              key={item.article_id}
              item={item}
              onClick={() => onOpenArticle(item.article_id)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

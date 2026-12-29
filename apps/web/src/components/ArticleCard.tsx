import { formatVoteWeight } from '@ireport/core'
import { GitFork, Heart, MessageCircle, ShieldOff, ThumbsDown, ThumbsUp } from 'lucide-react'
import { useState } from 'react'
import { CoverArt } from '@/components/CoverArt'
import { GlassCard } from '@/components/liquid-glass'
import {
  buildArticleVoteAriaLabel,
  computeVoteBarPercent,
  type ArticleCardDto,
} from '@/lib/api'
import { hashSeed32, type CoverAspectRatio } from '@/lib/masonry'

const AVATAR_GRADIENTS = [
  'from-sky-500 to-indigo-600',
  'from-emerald-500 to-teal-600',
  'from-rose-500 to-amber-500',
  'from-violet-500 to-fuchsia-600',
  'from-cyan-500 to-blue-600',
] as const

function AuthorAvatar({
  login,
  avatarUrl,
}: {
  login: string
  avatarUrl?: string
}) {
  const [failed, setFailed] = useState(false)
  const initial = (login.trim()[0] ?? '#').toUpperCase()
  const grad = AVATAR_GRADIENTS[hashSeed32(login) % AVATAR_GRADIENTS.length]

  if (!avatarUrl || failed) {
    return (
      <span
        aria-hidden
        className={`flex size-4 shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${grad} font-mono text-[9px] font-bold text-white ring-1 ring-black/10 dark:ring-white/20`}
      >
        {initial}
      </span>
    )
  }

  return (
    <img
      src={avatarUrl}
      alt={login}
      loading="lazy"
      onError={() => setFailed(true)}
      className="size-4 shrink-0 rounded-full object-cover ring-1 ring-black/10 dark:ring-white/20"
    />
  )
}

export function ArticleCard({
  article,
  aspectRatio,
  currentUserId,
  onSelect,
}: {
  article: ArticleCardDto
  aspectRatio: CoverAspectRatio
  currentUserId?: number | null
  onSelect: (articleId: string) => void
}) {
  if (article.status === 'redacted') {
    return (
      <GlassCard className="rounded-[20px] p-3">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
            <ShieldOff className="size-3.5 shrink-0" />
            <span className="truncate">#{article.seq} 合规存根</span>
          </div>
          <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
            该文章已由公示维护者离线签名脱敏，原始哈希链完整保留。
          </p>
        </div>
      </GlassCard>
    )
  }

  const totalDiscussions = article.annotation_count
  const isStarred =
    currentUserId != null &&
    Array.isArray(article.starredBy) &&
    article.starredBy.includes(currentUserId)
  const upWeight = article.vote_up_weight ?? 0
  const downWeight = article.vote_down_weight ?? 0
  const upCount = article.vote_up_count ?? 0
  const downCount = article.vote_down_count ?? 0
  const greenPercent = computeVoteBarPercent(upWeight, downWeight)
  const voteAriaLabel = buildArticleVoteAriaLabel(
    upWeight,
    downWeight,
    upCount,
    downCount,
    formatVoteWeight,
  )

  return (
    <GlassCard
      role="button"
      tabIndex={0}
      aria-label={`阅读文章：${article.title}`}
      onClick={() => onSelect(article.article_id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect(article.article_id)
        }
      }}
      className="group cursor-pointer rounded-[20px] p-0 transition-transform duration-150 active:scale-[0.985]"
    >
      <div className="overflow-hidden rounded-[20px]">
        <div className="relative">
          <CoverArt
            seed={article.article_id}
            title={article.title}
            tag={article.tags[0]}
            cover={article.cover}
            aspectRatio={aspectRatio}
            compact
            className="transition-transform duration-300 group-hover:scale-[1.02]"
          />
          {article.forked_from && (
            <span className="pointer-events-none absolute top-2 right-2 inline-flex items-center gap-0.5 rounded-full bg-black/50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-white/95 ring-1 ring-white/25 backdrop-blur-md">
              <GitFork className="size-2.5" />
              Fork
            </span>
          )}
        </div>

        <div className="space-y-1.5 p-2.5">
          <h3 className="line-clamp-2 break-words text-[13px] leading-[1.38] font-semibold text-neutral-950 dark:text-white">
            {article.title}
          </h3>

          {article.tags.length > 0 && (
            <div className="flex items-center gap-1 overflow-hidden">
              {article.tags.slice(0, 2).map((tag) => (
                <span
                  key={tag}
                  className="max-w-[78px] truncate rounded-full bg-black/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-neutral-600 dark:bg-white/[0.09] dark:text-neutral-300"
                >
                  #{tag}
                </span>
              ))}
            </div>
          )}

          {/* Weighted upvote / downvote row + ratio bar */}
          <div
            aria-label={voteAriaLabel}
            className="flex items-center justify-between gap-1.5 text-[11px] tabular-nums"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="inline-flex items-center gap-0.5 font-medium text-emerald-700 dark:text-emerald-400">
                <ThumbsUp
                  className={`size-3 shrink-0 ${
                    article.viewer_vote === 'up' ? 'fill-emerald-500 text-emerald-600 dark:fill-emerald-400 dark:text-emerald-300' : ''
                  }`}
                />
                <span className="truncate">{formatVoteWeight(upWeight)}</span>
              </span>
              <span className="inline-flex items-center gap-0.5 font-medium text-rose-600 dark:text-rose-400">
                <ThumbsDown
                  className={`size-3 shrink-0 ${
                    article.viewer_vote === 'down' ? 'fill-rose-500 text-rose-600 dark:fill-rose-400 dark:text-rose-300' : ''
                  }`}
                />
                <span className="truncate">{formatVoteWeight(downWeight)}</span>
              </span>
            </div>

            <div
              aria-hidden
              className={`h-1 w-8 shrink-0 overflow-hidden rounded-full ${
                greenPercent === null
                  ? 'bg-neutral-300/80 dark:bg-white/15'
                  : 'bg-rose-500/75 dark:bg-rose-400/75'
              }`}
            >
              {greenPercent !== null && (
                <div
                  className="h-full rounded-full bg-emerald-500 dark:bg-emerald-400"
                  style={{ width: `${greenPercent}%` }}
                />
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-1.5 pt-0.5 text-[11px] text-neutral-600 dark:text-neutral-400">
            <div className="flex min-w-0 items-center gap-1.5">
              <AuthorAvatar
                login={article.author.github_login}
                avatarUrl={article.author.avatar_url}
              />
              <span className="truncate font-medium text-neutral-700 dark:text-neutral-300">
                {article.author.github_login}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-2 tabular-nums">
              <span
                className="inline-flex items-center gap-0.5"
                aria-label={`${article.star_count} 次收藏`}
              >
                <Heart
                  className={`size-3 ${
                    isStarred
                      ? 'fill-rose-500 text-rose-500'
                      : 'text-rose-500/85 dark:text-rose-400'
                  }`}
                />
                <span>{article.star_count}</span>
              </span>
              <span
                className="inline-flex items-center gap-0.5"
                aria-label={`${totalDiscussions} 条批注`}
              >
                <MessageCircle className="size-3 text-sky-600 dark:text-sky-400" />
                <span>{totalDiscussions}</span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </GlassCard>
  )
}

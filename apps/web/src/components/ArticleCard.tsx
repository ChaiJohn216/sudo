import { formatVoteWeight } from '@ireport/core'
import { GitFork, Heart, MessageCircle, ShieldOff, ThumbsDown, ThumbsUp } from 'lucide-react'
import { memo, useMemo, useState, type CSSProperties } from 'react'
import { CoverArt } from '@/components/CoverArt'
import { GlassCard } from '@/components/liquid-glass/glass-card'
import {
  buildArticleVoteAriaLabel,
  computeVoteBarPercent,
  type ArticleCardDto,
} from '@/lib/api'
import { getConfidenceBackdrop } from '@/lib/confidence-color'
import { hashSeed32, type CoverAspectRatio } from '@/lib/masonry'

const AVATAR_GRADIENTS = [
  'from-sky-500 to-indigo-600',
  'from-emerald-500 to-teal-600',
  'from-rose-500 to-amber-500',
  'from-violet-500 to-fuchsia-600',
  'from-cyan-500 to-blue-600',
] as const

// Translucent CSS fallback so the backside confidence aura still breathes through if WebGL2 is unavailable
const CARD_FALLBACK_STYLE = {
  '--glass-card-tint': '76%',
  '--glass-card-tint-dark': '58%',
} as CSSProperties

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

export const ArticleCard = memo(function ArticleCard({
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
  const upWeight = article.vote_up_weight ?? 0
  const downWeight = article.vote_down_weight ?? 0
  const upCount = article.vote_up_count ?? 0
  const downCount = article.vote_down_count ?? 0

  const confidence = useMemo(
    () => getConfidenceBackdrop(upWeight, downWeight),
    [upWeight, downWeight],
  )

  if (article.status === 'redacted') {
    return (
      <GlassCard surface="frosted" adaptive={false} className="rounded-[22px] p-3">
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
  const greenPercent = computeVoteBarPercent(upWeight, downWeight)
  const voteAriaLabel = buildArticleVoteAriaLabel(
    upWeight,
    downWeight,
    upCount,
    downCount,
    formatVoteWeight,
  )

  return (
    <div className="relative rounded-[22px]">
      {/* Liquid Glass backside confidence aura: warning crimson (downvoted) -> terminal green (upvoted) */}
      <div
        aria-hidden
        data-confidence-backdrop="true"
        data-confidence-level={confidence.level}
        data-confidence-hue={confidence.hue ?? 'neutral'}
        className="sudo-confidence-backdrop pointer-events-none absolute inset-0 rounded-[22px]"
        style={confidence.style}
      />

      <GlassCard
        role="button"
        tabIndex={0}
        surface="frosted"
        tintAmount={0.5}
        adaptive={false}
        style={CARD_FALLBACK_STYLE}
        aria-label={`阅读文章：${article.title}`}
        onClick={() => onSelect(article.article_id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onSelect(article.article_id)
          }
        }}
        className="group cursor-pointer rounded-[22px] p-0 active:opacity-95"
      >
        <div className="overflow-hidden rounded-[22px]">
          {/* Inset rounded cover frame so liquid glass rim wraps cleanly around all four sides */}
          <div className="p-1.5 pb-0">
            <div className="overflow-hidden rounded-[16px] ring-1 ring-black/[0.08] dark:ring-white/[0.1]">
              <CoverArt
                seed={article.article_id}
                title={article.title}
                tag={article.tags[0]}
                cover={article.cover}
                aspectRatio={aspectRatio}
                compact
              />
            </div>
          </div>

          <div className="space-y-1.5 px-2.5 pt-2 pb-2.5">
            <h3 className="line-clamp-2 break-words text-[13px] leading-[1.38] font-semibold text-neutral-950 dark:text-white">
              {article.title}
            </h3>

            {(article.forked_from || article.tags.length > 0) && (
              <div className="flex items-center gap-1 overflow-hidden">
                {article.forked_from && (
                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-neutral-900/80 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-white dark:bg-white/16 dark:text-white">
                    <GitFork className="size-2.5" />
                    Fork
                  </span>
                )}
                {article.tags.slice(0, 2).map((tag) => (
                  <span
                    key={tag}
                    className="max-w-[78px] truncate rounded-full bg-black/[0.055] px-1.5 py-0.5 text-[10px] font-medium text-neutral-700 dark:bg-white/[0.09] dark:text-neutral-200"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            )}

            {/* Weighted upvote / downvote row + confidence ratio bar */}
            <div
              aria-label={voteAriaLabel}
              className="flex items-center justify-between gap-1.5 pt-0.5 text-[11px] tabular-nums"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="inline-flex items-center gap-0.5 font-semibold text-emerald-700 dark:text-[#00e676]">
                  <ThumbsUp
                    className={`size-3 shrink-0 ${
                      article.viewer_vote === 'up'
                        ? 'fill-emerald-600 text-emerald-700 dark:fill-[#00e676] dark:text-[#00e676]'
                        : ''
                    }`}
                  />
                  <span className="truncate">{formatVoteWeight(upWeight)}</span>
                </span>
                <span className="inline-flex items-center gap-0.5 font-semibold text-rose-600 dark:text-rose-400">
                  <ThumbsDown
                    className={`size-3 shrink-0 ${
                      article.viewer_vote === 'down'
                        ? 'fill-rose-600 text-rose-600 dark:fill-rose-400 dark:text-rose-300'
                        : ''
                    }`}
                  />
                  <span className="truncate">{formatVoteWeight(downWeight)}</span>
                </span>
              </div>

              <div
                aria-hidden
                className={`h-1.5 w-8 shrink-0 overflow-hidden rounded-full ${
                  greenPercent === null
                    ? 'bg-neutral-400/45 dark:bg-white/18'
                    : 'bg-rose-500/85 dark:bg-rose-500/85'
                }`}
              >
                {greenPercent !== null && (
                  <div
                    className="h-full rounded-full bg-[#00c853] dark:bg-[#00e676]"
                    style={{ width: `${greenPercent}%` }}
                  />
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-1.5 pt-0.5 text-[11px] text-neutral-600 dark:text-neutral-300">
              <div className="flex min-w-0 items-center gap-1.5">
                <AuthorAvatar
                  login={article.author.github_login}
                  avatarUrl={article.author.avatar_url}
                />
                <span className="truncate font-medium text-neutral-800 dark:text-neutral-200">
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
    </div>
  )
})

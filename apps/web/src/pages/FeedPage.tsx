import { PenSquare, RefreshCw, Search, Tag } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArticleCard } from '@/components/ArticleCard'
import { GlassButton } from '@/components/liquid-glass/glass-button'
import { GlassCard } from '@/components/liquid-glass/glass-card'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { GlassTabs } from '@/components/liquid-glass/glass-tabs'
import { api, type ArticleCardDto, type FeedTab } from '@/lib/api'
import { distributeMasonry } from '@/lib/masonry'

const TAB_OPTIONS: Array<{ value: FeedTab; label: string }> = [
  { value: 'recommend', label: '推荐' },
  { value: 'latest', label: '最新' },
  { value: 'hot', label: '热议' },
]

const FALLBACK_TAGS = ['AI', '开源', '架构', 'Rust', '安全', '前端'] as const

export function FeedPage({
  refreshSignal,
  currentUserId,
  onSelectArticle,
  onWriteClick,
}: {
  refreshSignal: number
  currentUserId?: number | null
  onSelectArticle: (articleId: string) => void
  onWriteClick: () => void
}) {
  const [tab, setTab] = useState<FeedTab>('recommend')
  const [selectedTag, setSelectedTag] = useState<string>('')
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [items, setItems] = useState<ArticleCardDto[]>([])
  const [discoveredTags, setDiscoveredTags] = useState<string[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const requestIdRef = useRef(0)

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQuery(query.trim()), 220)
    return () => clearTimeout(id)
  }, [query])

  const loadFeed = useCallback(
    async (targetPage: number, append: boolean) => {
      const reqId = ++requestIdRef.current
      setLoading(true)
      setError(null)
      try {
        const res = await api.listArticles({
          tab,
          q: debouncedQuery || undefined,
          tag: selectedTag || undefined,
          page: targetPage,
          limit: 16,
        })
        if (reqId !== requestIdRef.current) return
        setItems((prev) => (append ? [...prev, ...res.items] : res.items))
        setTotal(res.total)
        setHasMore(res.hasMore)
        setPage(res.page ?? targetPage)

        // Prefer server-computed availableTags across the entire ledger; fall back to item tags
        if (Array.isArray(res.availableTags) && res.availableTags.length > 0) {
          setDiscoveredTags(res.availableTags.slice(0, 12))
        } else if (!selectedTag && !debouncedQuery && targetPage === 1) {
          const counts = new Map<string, number>()
          for (const t of res.tags ?? []) {
            if (t.trim()) counts.set(t.trim(), (counts.get(t.trim()) ?? 0) + 1)
          }
          for (const art of res.items) {
            for (const t of art.tags ?? []) {
              if (t.trim()) counts.set(t.trim(), (counts.get(t.trim()) ?? 0) + 1)
            }
          }
          const sorted = [...counts.entries()]
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .map(([t]) => t)
            .slice(0, 12)
          if (sorted.length > 0) {
            setDiscoveredTags(sorted)
          }
        }
      } catch (err) {
        if (reqId !== requestIdRef.current) return
        setError(err instanceof Error ? err.message : '加载文章流失败')
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false)
        }
      }
    },
    [tab, selectedTag, debouncedQuery],
  )

  useEffect(() => {
    void loadFeed(1, false)
  }, [loadFeed, refreshSignal])

  const tagPills = useMemo(() => {
    const base = discoveredTags.length > 0 ? discoveredTags : [...FALLBACK_TAGS]
    if (selectedTag && !base.includes(selectedTag)) {
      return [selectedTag, ...base]
    }
    return base
  }, [discoveredTags, selectedTag])

  const columns = useMemo(() => distributeMasonry(items), [items])

  return (
    <div className="space-y-3.5">
      {/* Top tabs + Search + Tag pills */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <GlassTabs<FeedTab>
            aria-label="文章排序维度"
            size="sm"
            value={tab}
            onValueChange={setTab}
            options={TAB_OPTIONS}
            className="max-w-full"
          />

          <button
            type="button"
            aria-label="刷新文章流"
            onClick={() => void loadFeed(1, false)}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-white/55 px-2.5 text-xs font-medium text-neutral-700 ring-1 ring-black/[0.08] backdrop-blur-md transition hover:bg-white/80 dark:bg-white/[0.08] dark:text-neutral-200 dark:ring-white/[0.12] dark:hover:bg-white/[0.14]"
          >
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>刷新</span>
          </button>
        </div>

        <GlassInput
          value={query}
          onValueChange={setQuery}
          placeholder="搜索文章标题、标签或作者..."
          aria-label="搜索文章"
          clearLabel="清空搜索"
          start={<Search className="size-4 opacity-60" />}
          className="w-full"
        />

        {/* Horizontal tag pill bar (scrolls internally, zero document horizontal overflow) */}
        <div
          role="region"
          aria-label="标签筛选"
          className="flex max-w-full items-center gap-1.5 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <button
            type="button"
            aria-pressed={selectedTag === ''}
            onClick={() => setSelectedTag('')}
            className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-medium transition ${
              selectedTag === ''
                ? 'bg-neutral-900 text-white shadow-sm dark:bg-white dark:text-neutral-950'
                : 'bg-white/60 text-neutral-700 ring-1 ring-black/[0.08] hover:bg-white/85 dark:bg-white/[0.08] dark:text-neutral-200 dark:ring-white/[0.12]'
            }`}
          >
            <Tag className="size-3" />
            <span>全部</span>
          </button>

          {tagPills.map((tag) => {
            const active = selectedTag === tag
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedTag(active ? '' : tag)}
                className={`inline-flex h-7 shrink-0 items-center rounded-full px-3 text-xs font-medium transition ${
                  active
                    ? 'bg-emerald-600 text-white shadow-sm dark:bg-emerald-500 dark:text-neutral-950'
                    : 'bg-white/60 text-neutral-700 ring-1 ring-black/[0.08] hover:bg-white/85 dark:bg-white/[0.08] dark:text-neutral-200 dark:ring-white/[0.12]'
                }`}
              >
                #{tag}
              </button>
            )
          })}
        </div>
      </div>

      {/* Meta strip */}
      <div className="flex items-center justify-between px-1 text-[11.5px] text-neutral-600 dark:text-neutral-400">
        <span>
          共 {total} 篇链上文章
          {selectedTag ? ` · #${selectedTag}` : ''}
        </span>
        <span className="font-mono text-[10.5px] opacity-75">
          {tab === 'recommend' ? '综合推荐' : tab === 'hot' ? '热议优先' : '最新发布'}
        </span>
      </div>

      {/* Error */}
      {error && (
        <GlassCard surface="frosted" adaptive={false} className="rounded-[22px] p-4 text-center text-xs text-rose-600 dark:text-rose-400">
          {error}
        </GlassCard>
      )}

      {/* Initial loading skeleton */}
      {loading && items.length === 0 ? (
        <div className="grid grid-cols-2 items-start gap-2.5" aria-label="加载文章中">
          {[0, 1].map((col) => (
            <div key={col} className="flex min-w-0 flex-col gap-2.5">
              {[0, 1].map((row) => (
                <GlassCard key={row} surface="frosted" adaptive={false} className="rounded-[20px] p-0">
                  <div className="animate-pulse overflow-hidden rounded-[20px]">
                    <div
                      className={`w-full bg-black/[0.08] dark:bg-white/[0.08] ${
                        (col + row) % 2 === 0 ? 'aspect-[3/4]' : 'aspect-square'
                      }`}
                    />
                    <div className="space-y-2 p-2.5">
                      <div className="h-3.5 w-4/5 rounded bg-black/[0.08] dark:bg-white/[0.1]" />
                      <div className="h-3 w-1/2 rounded bg-black/[0.06] dark:bg-white/[0.08]" />
                    </div>
                  </div>
                </GlassCard>
              ))}
            </div>
          ))}
        </div>
      ) : !loading && items.length === 0 ? (
        <GlassCard surface="frosted" adaptive={false} className="space-y-3 rounded-[26px] p-7 text-center">
          <p className="text-sm font-semibold text-neutral-900 dark:text-white">
            暂无符合条件的链上文章
          </p>
          <p className="text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
            {selectedTag || debouncedQuery
              ? '试试清空搜索词或切换标签，看看社区正在热议哪些技术文章。'
              : '成为第一个在 #Sudo 发布可逐句评议、可 Fork 技术文章的作者吧。'}
          </p>
          <div className="flex justify-center gap-2 pt-1">
            {(selectedTag || debouncedQuery) && (
              <GlassButton
                size="sm"
                onClick={() => {
                  setSelectedTag('')
                  setQuery('')
                }}
              >
                清空筛选
              </GlassButton>
            )}
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-neutral-900 text-white dark:bg-white dark:text-neutral-950"
              onClick={onWriteClick}
            >
              <PenSquare className="size-3.5" />
              <span>去写文章</span>
            </GlassButton>
          </div>
        </GlassCard>
      ) : (
        /* Xiaohongshu 2-column balanced masonry */
        <div className="grid grid-cols-2 items-start gap-2.5">
          <div className="flex min-w-0 flex-col gap-2.5">
            {columns.left.map((placed) => (
              <ArticleCard
                key={placed.item.article_id}
                article={placed.item}
                aspectRatio={placed.aspectRatio}
                currentUserId={currentUserId}
                onSelect={onSelectArticle}
              />
            ))}
          </div>

          <div className="flex min-w-0 flex-col gap-2.5">
            {columns.right.map((placed) => (
              <ArticleCard
                key={placed.item.article_id}
                article={placed.item}
                aspectRatio={placed.aspectRatio}
                currentUserId={currentUserId}
                onSelect={onSelectArticle}
              />
            ))}
          </div>
        </div>
      )}

      {/* Pagination */}
      {hasMore && (
        <div className="flex justify-center pt-1">
          <GlassButton
            size="sm"
            disabled={loading}
            aria-label="加载更多文章"
            onClick={() => void loadFeed(page + 1, true)}
          >
            {loading ? '加载中...' : '加载更多文章'}
          </GlassButton>
        </div>
      )}
    </div>
  )
}

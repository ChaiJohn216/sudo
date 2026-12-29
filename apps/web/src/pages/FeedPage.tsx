import type { ReportCategory } from '@ireport/core'
import { RefreshCw, Search, SlidersHorizontal } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { GlassButton, GlassCard, GlassTabs } from '@/components/liquid-glass'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { ReportCard } from '@/components/ReportCard'
import { CATEGORY_LABELS, api, type ReportWithDisputes } from '@/lib/api'

type FeedTab = 'all' | 'high_confidence' | 'contested' | 'latest'

const TAB_OPTIONS: Array<{ value: FeedTab; label: string }> = [
  { value: 'all', label: '综合' },
  { value: 'high_confidence', label: '高置信' },
  { value: 'contested', label: '争议中' },
  { value: 'latest', label: '最新' },
]

const CATEGORY_OPTIONS = [
  { value: 'all', label: '全部分类' },
  ...(Object.keys(CATEGORY_LABELS) as ReportCategory[]).map((k) => ({
    value: k,
    label: CATEGORY_LABELS[k],
  })),
]

export function FeedPage({
  refreshSignal,
  onSelectReport,
}: {
  refreshSignal: number
  onSelectReport: (reportId: string) => void
}) {
  const [tab, setTab] = useState<FeedTab>('all')
  const [category, setCategory] = useState<string>('all')
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [items, setItems] = useState<ReportWithDisputes[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQuery(query.trim()), 220)
    return () => clearTimeout(id)
  }, [query])

  const loadFeed = useCallback(
    async (targetPage: number, append: boolean) => {
      setLoading(true)
      setError(null)
      try {
        const res = await api.listReports({
          tab,
          category,
          q: debouncedQuery,
          page: targetPage,
          limit: 15,
        })
        setItems((prev) => (append ? [...prev, ...res.items] : res.items))
        setTotal(res.total)
        setHasMore(res.hasMore)
        setPage(res.page)
      } catch (err) {
        setError(err instanceof Error ? err.message : '加载报告流失败')
      } finally {
        setLoading(false)
      }
    },
    [tab, category, debouncedQuery],
  )

  useEffect(() => {
    void loadFeed(1, false)
  }, [loadFeed, refreshSignal])

  return (
    <div className="space-y-4">
      {/* Search + Category Filter */}
      <div className="space-y-2.5">
        <GlassInput
          value={query}
          onValueChange={setQuery}
          placeholder="搜索报告标题、对象名或区块哈希..."
          aria-label="搜索报告"
          clearLabel="清空搜索"
          start={<Search className="size-4 opacity-60" />}
          className="w-full"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <GlassTabs<FeedTab>
            aria-label="报告筛选维度"
            size="sm"
            value={tab}
            onValueChange={setTab}
            options={TAB_OPTIONS}
            className="max-w-full"
          />

          <div className="flex items-center gap-1.5">
            <SlidersHorizontal className="size-3.5 text-neutral-500" />
            <GlassSelect
              label=""
              value={category}
              onValueChange={(v) => setCategory(v ?? 'all')}
              options={CATEGORY_OPTIONS}
              className="w-[126px]"
            />
          </div>
        </div>
      </div>

      {/* Results meta */}
      <div className="flex items-center justify-between px-1 text-xs text-neutral-600 dark:text-neutral-400">
        <span>共 {total} 条链上报告 · 按开源算法实时排序</span>
        <button
          type="button"
          onClick={() => void loadFeed(1, false)}
          className="inline-flex items-center gap-1 font-medium text-sky-700 hover:underline dark:text-sky-400"
        >
          <RefreshCw className={`size-3 ${loading ? 'animate-spin' : ''}`} />
          刷新
        </button>
      </div>

      {/* Error */}
      {error && (
        <GlassCard className="rounded-[24px] p-4 text-center text-xs text-rose-600 dark:text-rose-400">
          {error}
        </GlassCard>
      )}

      {/* List */}
      {!loading && items.length === 0 ? (
        <GlassCard className="rounded-[26px] p-8 text-center">
          <p className="text-sm font-semibold text-neutral-900 dark:text-white">
            暂无符合条件的链上报告
          </p>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            你可以切换筛选条件，或前往底部「发布」页提交第一条不可篡改的公开报告。
          </p>
        </GlassCard>
      ) : (
        <div className="space-y-3.5">
          {items.map((report) => (
            <ReportCard key={report.report_id} report={report} onSelect={onSelectReport} />
          ))}
        </div>
      )}

      {hasMore && (
        <div className="flex justify-center pt-1">
          <GlassButton
            size="sm"
            onClick={() => void loadFeed(page + 1, true)}
            disabled={loading}
          >
            {loading ? '加载中...' : '加载更多区块报告'}
          </GlassButton>
        </div>
      )}
    </div>
  )
}

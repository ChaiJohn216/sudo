import {
  eventFilePath,
  type ActorSnapshot,
  type AddendumKind,
  type DisputeState,
  type ReportState,
  type VoteStance,
} from '@ireport/core'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileCheck2,
  HelpCircle,
  MessageSquarePlus,
  Scale,
  Share2,
  ShieldOff,
  XCircle,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import {
  GlassActionButton,
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassCard,
} from '@/components/liquid-glass'
import {
  GlassAccordion,
  GlassAccordionContent,
  GlassAccordionItem,
  GlassAccordionTrigger,
} from '@/components/liquid-glass/glass-accordion'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { toast } from '@/components/liquid-glass/glass-toast'
import { ConfidenceMeter } from '@/components/ConfidenceMeter'
import { DisputeDialog } from '@/components/DisputeDialog'
import { SafeMarkdown } from '@/components/SafeMarkdown'
import {
  ADDENDUM_KIND_LABELS,
  CATEGORY_LABELS,
  STATUS_META,
  api,
  formatRelativeTime,
  type RepoInfoDto,
} from '@/lib/api'

function isSafeHttpUrl(raw: string | undefined): boolean {
  if (!raw) return false
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

const STANCE_CONFIG: Array<{
  value: VoteStance
  label: string
  activeClass: string
  icon: typeof CheckCircle2
}> = [
  {
    value: 'credible',
    label: '真实可信',
    activeClass: 'bg-emerald-600 text-white',
    icon: CheckCircle2,
  },
  {
    value: 'uncertain',
    label: '存疑观望',
    activeClass: 'bg-amber-500 text-white',
    icon: HelpCircle,
  },
  {
    value: 'disputed',
    label: '不实 / 误导',
    activeClass: 'bg-rose-600 text-white',
    icon: XCircle,
  },
]

export function ReportDetailPage({
  reportId,
  currentUser,
  onBack,
  onNeedLogin,
  onLedgerChanged,
}: {
  reportId: string
  currentUser: ActorSnapshot | null
  onBack: () => void
  onNeedLogin: () => void
  onLedgerChanged: () => void
}) {
  const [report, setReport] = useState<ReportState | null>(null)
  const [disputes, setDisputes] = useState<DisputeState[]>([])
  const [repo, setRepo] = useState<RepoInfoDto | null>(null)
  const [weightPolicyLabel, setWeightPolicyLabel] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [stance, setStance] = useState<VoteStance>('credible')
  const [voteReason, setVoteReason] = useState('')
  const [voteResetKey, setVoteResetKey] = useState(0)

  const [showAddendum, setShowAddendum] = useState(false)
  const [addKind, setAddKind] = useState<AddendumKind>('community_evidence')
  const [addBody, setAddBody] = useState('')
  const [addUrl, setAddUrl] = useState('')
  const [addLabel, setAddLabel] = useState('')

  const [disputeDialogOpen, setDisputeDialogOpen] = useState(false)

  const isAuthor = currentUser?.github_id === report?.author.github_id
  useEffect(() => {
    if (!isAuthor && addKind === 'author_update') {
      setAddKind('community_evidence')
    }
  }, [isAuthor, addKind])

  const loadDetail = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.getReport(reportId)
      setReport(res.report)
      setDisputes(res.disputes)
      setRepo(res.repo)
      setWeightPolicyLabel(res.weightPolicy.label)
      if (currentUser && res.report.votesByUser[currentUser.github_id]) {
        setStance(res.report.votesByUser[currentUser.github_id].stance)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载报告失败')
    } finally {
      setLoading(false)
    }
  }, [reportId, currentUser])

  useEffect(() => {
    void loadDetail()
  }, [loadDetail])

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value)
      toast.success(`已复制${label}`)
    } catch {
      toast.error('剪贴板复制失败')
    }
  }

  const handleCastVote = async () => {
    if (!currentUser) {
      onNeedLogin()
      throw new Error('请先登录 GitHub 账号')
    }
    const res = await api.castVote(reportId, {
      stance,
      reason: voteReason.trim() || undefined,
    })
    toast.success(`投票已永久上链 · 区块 #${res.seq}`, {
      description: `哈希 ${res.event_hash.slice(0, 12)}…`,
    })
    setVoteReason('')
    setVoteResetKey((k) => k + 1)
    onLedgerChanged()
    await loadDetail()
  }

  const handleAddAddendum = async () => {
    if (!currentUser) {
      onNeedLogin()
      throw new Error('请先登录')
    }
    const evidence = addUrl.trim()
      ? [{ label: addLabel.trim() || '补充外链证据', url: addUrl.trim() }]
      : []
    const res = await api.addAddendum(reportId, {
      kind: addKind,
      body_md: addBody.trim(),
      evidence,
    })
    toast.success(`补充证据已追加上链 · 区块 #${res.seq}`)
    setAddBody('')
    setAddUrl('')
    setAddLabel('')
    setShowAddendum(false)
    onLedgerChanged()
    await loadDetail()
  }

  if (loading && !report) {
    return (
      <GlassCard className="rounded-[26px] p-6 text-center text-xs text-neutral-500">
        正在从链上账本加载报告详情...
      </GlassCard>
    )
  }

  if (error || !report) {
    return (
      <GlassCard className="space-y-3 rounded-[26px] p-6 text-center">
        <p className="text-sm text-rose-600 dark:text-rose-400">{error ?? '报告不存在'}</p>
        <GlassButton size="sm" onClick={onBack}>
          返回报告广场
        </GlassButton>
      </GlassCard>
    )
  }

  const meta = STATUS_META[report.status]
  const myVote = currentUser ? report.votesByUser[currentUser.github_id] : undefined
  const githubFileUrl =
    repo?.repoUrl ? `${repo.repoUrl}/blob/${repo.branch}/${eventFilePath(report.seq)}` : undefined
  const addendumOptions = (
    isAuthor
      ? (['author_update', 'community_evidence', 'counter_evidence'] as AddendumKind[])
      : (['community_evidence', 'counter_evidence'] as AddendumKind[])
  ).map((k) => ({ value: k, label: ADDENDUM_KIND_LABELS[k] }))

  return (
    <div className="space-y-4">
      {/* Sticky action bar */}
      <div className="flex items-center justify-between gap-2">
        <GlassButtonGroup aria-label="报告导航与分享" size="sm">
          <GlassButtonGroupItem onClick={onBack} aria-label="返回广场">
            <ArrowLeft className="size-4" />
            <span>返回</span>
          </GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem
            onClick={() => void copyText(window.location.href, '报告链接')}
            aria-label="分享链接"
          >
            <Share2 className="size-3.5" />
          </GlassButtonGroupItem>
          {githubFileUrl && (
            <GlassButtonGroupItem asChild>
              <a
                href={githubFileUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="查看 GitHub 原始区块文件"
              >
                <ExternalLink className="size-3.5" />
              </a>
            </GlassButtonGroupItem>
          )}
        </GlassButtonGroup>

        <GlassButton
          size="sm"
          onClick={() => setDisputeDialogOpen(true)}
          className="text-xs font-semibold"
        >
          <Scale className="size-3.5 text-amber-500" />
          <span>合议 ({disputes.length})</span>
        </GlassButton>
      </div>

      {/* Collapsed / Redacted transparent banner */}
      {report.status === 'redacted' && (
        <GlassCard className="rounded-[24px] p-4">
          <div className="flex items-start gap-2.5 text-xs text-neutral-700 dark:text-neutral-200">
            <ShieldOff className="mt-0.5 size-4 shrink-0 text-neutral-500" />
            <div className="space-y-1">
              <p className="font-semibold">
                本报告已完成双层透明合规脱敏（存根区块 #{report.tombstone?.tombstone_seq}）
              </p>
              <p className="opacity-80">{report.tombstone?.public_note}</p>
            </div>
          </div>
        </GlassCard>
      )}

      {report.status === 'collapsed' && (
        <GlassCard className="rounded-[24px] p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2 text-xs text-orange-800 dark:text-orange-200">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-orange-500" />
              <div>
                <p className="font-semibold">当前处于社区合议折叠态（可随时通过驳回票平反）</p>
                <p className="mt-0.5 opacity-85">
                  原文与区块哈希均完整保留，点击右上角「合议」可查看或投票恢复展示。
                </p>
              </div>
            </div>
          </div>
        </GlassCard>
      )}

      {/* Main report body card */}
      <GlassCard className="space-y-4 rounded-[28px] p-5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${meta.badgeClass}`}
          >
            {meta.label}
          </span>
          <span className="rounded-full bg-black/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-neutral-700 dark:bg-white/[0.1] dark:text-neutral-200">
            {CATEGORY_LABELS[report.category]}
          </span>
          <span className="rounded-full bg-indigo-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
            对象：{report.subject}
          </span>
        </div>

        <h1 className="text-lg leading-snug font-bold text-neutral-950 dark:text-white">
          {report.title}
        </h1>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500 dark:text-neutral-400">
          <div className="flex items-center gap-2">
            <img
              src={report.author.avatar_url}
              alt={report.author.github_login}
              className="size-6 rounded-full ring-1 ring-black/10 dark:ring-white/20"
            />
            <span className="font-semibold text-neutral-800 dark:text-neutral-100">
              @{report.author.github_login}
            </span>
            <span>·</span>
            <span>{formatRelativeTime(report.timestamp)}</span>
          </div>

          <button
            type="button"
            onClick={() => void copyText(report.event_hash, '区块 SHA-256 哈希')}
            className="inline-flex items-center gap-1 rounded-full bg-black/[0.06] px-2.5 py-1 font-mono text-[11px] text-neutral-700 transition hover:bg-black/[0.1] dark:bg-white/[0.09] dark:text-neutral-200"
          >
            #{report.seq} · {report.event_hash.slice(0, 10)}
            <Copy className="size-3 opacity-70" />
          </button>
        </div>

        <div className="rounded-2xl bg-black/[0.04] p-3 text-xs leading-relaxed font-medium text-neutral-700 dark:bg-white/[0.05] dark:text-neutral-200">
          {report.summary}
        </div>

        <SafeMarkdown content={report.body_md} />

        {/* Structured Evidence Accordion */}
        {report.evidence.length > 0 && (
          <div className="pt-1">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-200">
              <FileCheck2 className="size-3.5 text-emerald-500" />
              链上固定证据（{report.evidence.length} 条）
            </p>
            <GlassAccordion variant="tiles" defaultValue={['ev-0']}>
              {report.evidence.map((ev, idx) => (
                <GlassAccordionItem key={idx} value={`ev-${idx}`}>
                  <GlassAccordionTrigger className="text-xs font-medium">
                    {ev.label}
                  </GlassAccordionTrigger>
                  <GlassAccordionContent className="space-y-2 text-xs">
                    {ev.note && (
                      <p className="text-neutral-600 dark:text-neutral-300">{ev.note}</p>
                    )}
                    {ev.sha256 && (
                      <div className="space-y-1">
                        <span className="text-[11px] text-neutral-500">
                          本地文件 SHA-256 指纹{ev.filename ? ` (${ev.filename})` : ''}：
                        </span>
                        <button
                          type="button"
                          onClick={() => void copyText(ev.sha256!, '证据 SHA-256 指纹')}
                          className="flex w-full items-center justify-between gap-2 rounded-xl bg-black/[0.06] px-2.5 py-1.5 font-mono text-[11px] break-all text-neutral-800 dark:bg-white/[0.08] dark:text-sky-300"
                        >
                          <span className="truncate">{ev.sha256}</span>
                          <Copy className="size-3.5 shrink-0 opacity-70" />
                        </button>
                      </div>
                    )}
                    {isSafeHttpUrl(ev.url) && (
                      <a
                        href={ev.url}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="inline-flex items-center gap-1 font-medium text-sky-600 hover:underline dark:text-sky-400"
                      >
                        打开外部证据链接
                        <ExternalLink className="size-3" />
                      </a>
                    )}
                  </GlassAccordionContent>
                </GlassAccordionItem>
              ))}
            </GlassAccordion>
          </div>
        )}
      </GlassCard>

      {/* Community Confidence & Voting Card */}
      <GlassCard className="space-y-4 rounded-[28px] p-5">
        <ConfidenceMeter
          confidence={report.confidence}
          status={report.status}
          weightPolicyLabel={weightPolicyLabel}
        />

        {report.status !== 'redacted' && (
          <div className="space-y-3 border-t border-black/[0.07] pt-3.5 dark:border-white/[0.09]">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-neutral-900 dark:text-white">
                {myVote ? '更新你的社区置信度投票' : '参与社区置信度投票'}
              </span>
              {myVote && (
                <span className="text-[11px] text-sky-600 dark:text-sky-400">
                  已投：{STANCE_CONFIG.find((s) => s.value === myVote.stance)?.label}（改票全程留痕）
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              {STANCE_CONFIG.map((opt) => {
                const Icon = opt.icon
                const active = stance === opt.value
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setStance(opt.value)}
                    className={`flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2 text-xs font-semibold transition ${
                      active
                        ? `${opt.activeClass} shadow-sm`
                        : 'bg-black/[0.05] text-neutral-700 hover:bg-black/[0.09] dark:bg-white/[0.08] dark:text-neutral-200'
                    }`}
                  >
                    <Icon className="size-4" />
                    <span>{opt.label}</span>
                  </button>
                )
              })}
            </div>

            <GlassInput
              value={voteReason}
              onValueChange={setVoteReason}
              placeholder="可选：写下复现结论、佐证或质疑理由（公开上链）..."
              aria-label="投票理由"
              clearLabel="清空理由"
              className="w-full"
            />

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                当前权重：1.0x（GitHub 身份已锚定）
              </span>
              <GlassActionButton
                aria-label={myVote ? '更新链上投票' : '提交投票上链'}
                material="tinted"
                className="bg-sky-600 text-white dark:bg-sky-500"
                pendingLabel="写入 GitHub 链..."
                successLabel="已落链存证"
                errorLabel="提交失败"
                resetKey={voteResetKey}
                resetAfter={1800}
                onAction={handleCastVote}
                onActionError={(err) => {
                  toast.error(err instanceof Error ? err.message : '投票提交失败')
                }}
              >
                {myVote ? '更新链上投票' : '提交投票上链'}
              </GlassActionButton>
            </div>
          </div>
        )}
      </GlassCard>

      {/* Addenda & Evidence Timeline */}
      <GlassCard className="space-y-4 rounded-[28px] p-5">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-neutral-950 dark:text-white">
            <MessageSquarePlus className="size-4 text-sky-500" />
            只增不减证据补充（{report.addenda.length}）
          </h2>
          {report.status !== 'redacted' && (
            <GlassButton
              size="sm"
              onClick={() => {
                if (!currentUser) {
                  onNeedLogin()
                  return
                }
                setShowAddendum((v) => !v)
              }}
            >
              {showAddendum ? '收起' : '追加佐证 / 反证'}
            </GlassButton>
          )}
        </div>

        {showAddendum && (
          <div className="space-y-3 rounded-2xl bg-black/[0.04] p-3.5 dark:bg-white/[0.05]">
            <GlassSelect
              label="补充性质"
              value={addKind}
              onValueChange={(v) => {
                if (v) setAddKind(v as AddendumKind)
              }}
              options={addendumOptions}
            />
            <textarea
              rows={3}
              value={addBody}
              onChange={(e) => setAddBody(e.target.value)}
              placeholder="输入补充事实、复现日志或反证说明（至少 10 字，不可编辑或静默删除）..."
              className="w-full rounded-2xl border border-black/10 bg-white/80 p-3 text-xs text-neutral-900 outline-none focus:ring-2 focus:ring-sky-500 dark:border-white/15 dark:bg-neutral-900/80 dark:text-white"
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <GlassInput
                size="sm"
                value={addLabel}
                onValueChange={setAddLabel}
                placeholder="可选：证据标签"
                clearLabel="清空"
              />
              <GlassInput
                size="sm"
                value={addUrl}
                onValueChange={setAddUrl}
                placeholder="可选：https:// 证据链接"
                clearLabel="清空"
              />
            </div>
            <div className="flex justify-end">
              <GlassActionButton
                aria-label="追加至区块链账本"
                size="sm"
                material="tinted"
                className="bg-indigo-600 text-white"
                pendingLabel="追加上链..."
                successLabel="已追加"
                resetAfter={1400}
                onAction={handleAddAddendum}
                onActionError={(err) =>
                  toast.error(err instanceof Error ? err.message : '追加失败')
                }
              >
                追加至区块链账本
              </GlassActionButton>
            </div>
          </div>
        )}

        {report.addenda.length === 0 ? (
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            暂无补充证据，任何 GitHub 极客均可提交佐证或反证。
          </p>
        ) : (
          <div className="space-y-3">
            {report.addenda.map((a) => (
              <div
                key={a.seq}
                className="space-y-2 rounded-2xl border border-black/[0.06] bg-white/50 p-3.5 dark:border-white/[0.08] dark:bg-white/[0.04]"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-full bg-sky-500/15 px-2 py-0.5 font-semibold text-sky-700 dark:text-sky-300">
                      {ADDENDUM_KIND_LABELS[a.kind]}
                    </span>
                    <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                      @{a.actor.github_login}
                    </span>
                    <span className="text-neutral-500">· {formatRelativeTime(a.timestamp)}</span>
                  </div>
                  <span className="font-mono text-neutral-500">#{a.seq}</span>
                </div>
                <SafeMarkdown content={a.body_md} className="text-xs" />
                {a.evidence.map((ev, i) => (
                  <div key={i} className="rounded-xl bg-black/[0.04] px-2.5 py-1.5 text-[11px] dark:bg-white/[0.06]">
                    <span className="font-medium">{ev.label}</span>
                    {ev.sha256 && (
                      <span className="ml-2 font-mono text-neutral-500">
                        sha256:{ev.sha256.slice(0, 12)}…
                      </span>
                    )}
                    {isSafeHttpUrl(ev.url) && (
                      <a
                        href={ev.url}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="ml-2 text-sky-600 underline dark:text-sky-400"
                      >
                        链接
                      </a>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      {/* Transparent Vote Audit Log */}
      <GlassCard className="space-y-3 rounded-[28px] p-5">
        <h2 className="text-sm font-bold text-neutral-950 dark:text-white">
          公开投票审计流水（共 {report.voteHistory.length} 次上链记录）
        </h2>
        {report.voteHistory.length === 0 ? (
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            尚无社区投票记录，成为第一个独立核验者吧。
          </p>
        ) : (
          <div className="space-y-2.5">
            {[...report.voteHistory].reverse().map((v) => {
              const cfg = STANCE_CONFIG.find((s) => s.value === v.stance)
              return (
                <div
                  key={v.seq}
                  className="flex items-start gap-2.5 rounded-2xl bg-black/[0.035] p-3 text-xs dark:bg-white/[0.04]"
                >
                  <img
                    src={v.actor.avatar_url}
                    alt={v.actor.github_login}
                    className="mt-0.5 size-6 shrink-0 rounded-full"
                    loading="lazy"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-semibold text-neutral-900 dark:text-white">
                        @{v.actor.github_login}
                        <span className="ml-1.5 font-normal text-neutral-500">
                          权重 {v.weight.toFixed(1)}x
                        </span>
                      </span>
                      <span className="font-mono text-[10.5px] text-neutral-500">
                        #{v.seq} · {v.event_hash.slice(0, 8)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                          v.stance === 'credible'
                            ? 'bg-emerald-500/18 text-emerald-700 dark:text-emerald-300'
                            : v.stance === 'uncertain'
                              ? 'bg-amber-500/18 text-amber-800 dark:text-amber-300'
                              : 'bg-rose-500/18 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {cfg?.label ?? v.stance}
                      </span>
                      <span className="text-[11px] text-neutral-500">
                        {formatRelativeTime(v.timestamp)}
                      </span>
                    </div>
                    {v.reason && (
                      <p className="leading-relaxed text-neutral-700 dark:text-neutral-300">
                        {v.reason}
                      </p>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </GlassCard>

      <DisputeDialog
        open={disputeDialogOpen}
        onOpenChange={setDisputeDialogOpen}
        reportId={report.report_id}
        reportAuthorId={report.author.github_id}
        disputes={disputes}
        currentUser={currentUser}
        onNeedLogin={onNeedLogin}
        onMutated={async () => {
          onLedgerChanged()
          await loadDetail()
        }}
      />
    </div>
  )
}

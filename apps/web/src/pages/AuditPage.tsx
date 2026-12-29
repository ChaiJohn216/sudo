import { getEntryEffectiveHash, isRedactedStub } from '@ireport/core'
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  GitFork,
  Globe,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { GlassActionButton, GlassButton, GlassCard, GlassCounter } from '@/components/liquid-glass'
import {
  GlassAccordion,
  GlassAccordionContent,
  GlassAccordionItem,
  GlassAccordionTrigger,
} from '@/components/liquid-glass/glass-accordion'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { toast } from '@/components/liquid-glass/glass-toast'
import { api, type ChainStatusResponse } from '@/lib/api'
import {
  parseGitHubRepoInput,
  verifyFromExportedLedger,
  verifyFromRawGitHub,
  type BrowserAuditResult,
} from '@/lib/raw-verifier'

export function AuditPage({ refreshSignal }: { refreshSignal: number }) {
  const [status, setStatus] = useState<ChainStatusResponse | null>(null)
  const [audit, setAudit] = useState<BrowserAuditResult | null>(null)
  const [customRepo, setCustomRepo] = useState('')
  const [loadingStatus, setLoadingStatus] = useState(true)

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true)
    try {
      const res = await api.getChainStatus()
      setStatus(res)
      if (res.repo.owner && res.repo.repo) {
        const defaultTarget =
          res.repo.branch && res.repo.branch !== 'main'
            ? `${res.repo.owner}/${res.repo.repo}/${res.repo.branch}`
            : `${res.repo.owner}/${res.repo.repo}`
        setCustomRepo((prev) => prev || defaultTarget)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '读取链状态失败')
    } finally {
      setLoadingStatus(false)
    }
  }, [])

  useEffect(() => {
    void loadStatus()
  }, [loadStatus, refreshSignal])

  const runBrowserAudit = async () => {
    const trimmedInput = customRepo.trim()
    const parsedTarget = trimmedInput ? parseGitHubRepoInput(trimmedInput) : null

    // If user typed a custom GitHub repo/Fork (or server is in GitHub mode), verify directly from raw.githubusercontent.com
    // Backend export is fetched independently inside try/catch so verification STILL works even if backend is down!
    if (trimmedInput) {
      if (!parsedTarget) {
        throw new Error('仓库格式无效，请输入 owner/repo 或 GitHub 仓库链接')
      }
      let backendRollingRoot: string | undefined
      try {
        const exported = await api.exportLedger()
        backendRollingRoot = exported.head.rolling_root
      } catch {
        backendRollingRoot = undefined
      }
      const res = await verifyFromRawGitHub(parsedTarget, {
        expectedBackendRollingRoot: backendRollingRoot,
      })
      setAudit(res)
      if (res.verification.status === 'TAMPER_DETECTED') {
        throw new Error('检测到哈希链断裂或未授权篡改！')
      }
      if (res.backendMatch === false) {
        throw new Error('警告：GitHub 原始账本完整，但与当前服务器返回的链头不一致！')
      }
      toast.success(`直连 GitHub 验算通过 · 共 ${res.verification.verifiedCount} 个区块`)
      return
    }

    // Default local node / exported ledger verification via browser Web Crypto
    const exported = await api.exportLedger()
    const res = await verifyFromExportedLedger({
      genesis: exported.genesis,
      head: exported.head,
      entries: exported.entries,
      sourceLabel:
        exported.repo.mode === 'github' && exported.repo.owner && exported.repo.repo
          ? `${exported.repo.owner}/${exported.repo.repo} (经导出核验)`
          : '本地 Git 账本仓库（浏览器 Web Crypto 独立重算）',
    })
    setAudit(res)
    if (res.verification.status === 'TAMPER_DETECTED') {
      throw new Error('校验失败：发现哈希断裂或篡改！')
    }
    toast.success(`浏览器独立校验通过 · 共 ${res.verification.verifiedCount} 个区块`)
  }

  const copyHash = async (val: string, label: string) => {
    try {
      await navigator.clipboard.writeText(val)
      toast.success(`已复制${label}`)
    } catch {
      toast.error('复制失败')
    }
  }

  const forkUrl = status?.repo.repoUrl ? `${status.repo.repoUrl}/fork` : undefined
  const activeVerification = audit?.verification ?? status?.verification
  const isTampered = activeVerification?.status === 'TAMPER_DETECTED'
  const hasTombstones = activeVerification?.status === 'VERIFIED_WITH_TOMBSTONES'

  return (
    <div className="space-y-4">
      {/* Chain Integrity Hero Card */}
      <GlassCard className="space-y-4 rounded-[28px] p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-neutral-950 dark:text-white">
              {isTampered ? (
                <ShieldAlert className="size-5 text-rose-500" />
              ) : (
                <ShieldCheck className="size-5 text-emerald-500" />
              )}
              #Sudo 链上透明审计与独立验算
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
              所有文章、修订、逐句评议与互动均按 SHA-256 链式哈希提交到公开 Git 仓库。你可以直接在手机浏览器内独立重算全链，无需信任服务器。
            </p>
          </div>
        </div>

        {/* Key metrics */}
        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="rounded-2xl bg-black/[0.045] p-3 dark:bg-white/[0.06]">
            <div className="text-xl font-bold text-neutral-950 dark:text-white">
              <GlassCounter value={status?.stats.totalEvents ?? 0} />
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
              区块事件数
            </div>
          </div>
          <div className="rounded-2xl bg-black/[0.045] p-3 dark:bg-white/[0.06]">
            <div className="text-xl font-bold text-neutral-950 dark:text-white">
              <GlassCounter value={status?.stats.totalArticles ?? status?.stats.totalReports ?? 0} />
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
              链上文章
            </div>
          </div>
          <div className="rounded-2xl bg-black/[0.045] p-3 dark:bg-white/[0.06]">
            <div className="text-xl font-bold text-neutral-950 dark:text-white">
              <GlassCounter value={status?.stats.totalAnnotations ?? status?.stats.totalDisputes ?? 0} />
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
              逐句评议
            </div>
          </div>
        </div>

        {/* Anchor hashes */}
        {status && (
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-black/[0.04] px-3 py-2 dark:bg-white/[0.05]">
              <span className="shrink-0 text-neutral-500">创世哈希</span>
              <button
                type="button"
                onClick={() => void copyHash(status.verification.genesisHash, '创世哈希')}
                className="inline-flex min-w-0 items-center gap-1 font-mono text-[11px] text-neutral-800 dark:text-sky-300"
              >
                <span className="truncate">{status.verification.genesisHash.slice(0, 18)}…</span>
                <Copy className="size-3 shrink-0 opacity-70" />
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-black/[0.04] px-3 py-2 dark:bg-white/[0.05]">
              <span className="shrink-0 text-neutral-500">滚动根哈希</span>
              <button
                type="button"
                onClick={() => void copyHash(status.head.rolling_root, '滚动根哈希')}
                className="inline-flex min-w-0 items-center gap-1 font-mono text-[11px] text-neutral-800 dark:text-emerald-300"
              >
                <span className="truncate">{status.head.rolling_root.slice(0, 18)}…</span>
                <Copy className="size-3 shrink-0 opacity-70" />
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-black/[0.04] px-3 py-2 dark:bg-white/[0.05]">
              <span className="shrink-0 text-neutral-500">Git HEAD</span>
              <span className="font-mono text-[11px] text-neutral-700 dark:text-neutral-300">
                {status.commitSha.slice(0, 12)} ({status.repo.mode})
              </span>
            </div>
          </div>
        )}

        {/* Fork & Direct GitHub Raw Verify input */}
        <div className="space-y-2.5 border-t border-black/[0.06] pt-3.5 dark:border-white/[0.08]">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-neutral-800 dark:text-neutral-200">
            <Globe className="size-3.5 text-sky-500" />
            直连 GitHub 账本或任意社区 Fork 验算（可选）
          </label>
          <GlassInput
            size="sm"
            value={customRepo}
            onValueChange={setCustomRepo}
            placeholder="留空验算本节点，或填 owner/repo"
            aria-label="GitHub 账本或 Fork 仓库地址"
            clearLabel="清空"
            className="w-full"
          />

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <GlassActionButton
              aria-label="立即独立校验全链"
              material="tinted"
              className="bg-emerald-600 font-semibold text-white"
              pendingLabel="Web Crypto 逐块验算中..."
              successLabel="全链校验通过 ✓"
              errorLabel="检测到异常"
              resetAfter={1600}
              onAction={runBrowserAudit}
              onActionError={(err) =>
                toast.error(err instanceof Error ? err.message : '浏览器校验出错')
              }
            >
              立即独立校验全链
            </GlassActionButton>

            {forkUrl && (
              <GlassButton asChild size="sm">
                <a href={forkUrl} target="_blank" rel="noopener noreferrer">
                  <GitFork className="size-3.5" />
                  <span>Fork 镜像备份</span>
                </a>
              </GlassButton>
            )}

            {status?.repo.repoUrl && (
              <GlassButton asChild size="sm">
                <a href={status.repo.repoUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="size-3.5" />
                  <span>查看源仓库</span>
                </a>
              </GlassButton>
            )}
          </div>
        </div>
      </GlassCard>

      {/* Live Browser Verification Verdict */}
      {audit && (
        <GlassCard className="space-y-3 rounded-[28px] p-5">
          <div className="flex items-center gap-2">
            {audit.verification.status === 'TAMPER_DETECTED' ? (
              <ShieldAlert className="size-5 text-rose-500" />
            ) : (
              <CheckCircle2 className="size-5 text-emerald-500" />
            )}
            <div>
              <h2 className="text-sm font-bold text-neutral-950 dark:text-white">
                {audit.verification.status === 'VERIFIED'
                  ? '全链校验通过（零篡改、零断链）'
                  : audit.verification.status === 'VERIFIED_WITH_TOMBSTONES'
                    ? `已合规脱敏 · 链结构完整（含 ${audit.verification.redactedSeqs.length} 条公开存根）`
                    : '告警：检测到哈希链篡改或签名异常！'}
              </h2>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                数据来源：{audit.sourceLabel}
              </p>
            </div>
          </div>

          {audit.backendMatch !== null && (
            <div
              className={`rounded-2xl px-3 py-2 text-xs font-medium ${
                audit.backendMatch
                  ? 'bg-emerald-500/12 text-emerald-800 dark:text-emerald-300'
                  : 'bg-rose-500/15 text-rose-800 dark:text-rose-300'
              }`}
            >
              {audit.backendMatch
                ? '交叉比对通过：当前服务器 Rolling Root 与 GitHub 原始账本完全一致。'
                : '警告：当前服务器返回的 Rolling Root 与 GitHub 原始账本不匹配！'}
            </div>
          )}

          {audit.verification.errors.length > 0 && (
            <div className="space-y-1.5 rounded-2xl bg-rose-500/12 p-3 text-xs text-rose-700 dark:text-rose-300">
              {audit.verification.errors.map((e, i) => (
                <p key={i}>
                  [{e.code}] {e.message}
                </p>
              ))}
            </div>
          )}

          {/* Block Explorer Accordion */}
          {audit.entries.length > 0 && (
            <div className="pt-1">
              <p className="mb-2 text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                区块事件浏览器（最近 {Math.min(12, audit.entries.length)} 条，点击展开原始哈希）
              </p>
              <GlassAccordion variant="tiles">
                {[...audit.entries]
                  .reverse()
                  .slice(0, 12)
                  .map((entry) => {
                    const hash = getEntryEffectiveHash(entry)
                    return (
                      <GlassAccordionItem key={entry.seq} value={`blk-${entry.seq}`}>
                        <GlassAccordionTrigger className="font-mono text-[11.5px]">
                          #{String(entry.seq).padStart(4, '0')} · {entry.type} · @{entry.actor.github_login}
                          {isRedactedStub(entry) ? ' [合规存根]' : ''}
                        </GlassAccordionTrigger>
                        <GlassAccordionContent className="space-y-1.5 font-mono text-[11px]">
                          <p className="break-all text-neutral-600 dark:text-neutral-300">
                            <span className="text-neutral-400">prev:</span> {entry.prev_hash}
                          </p>
                          <p className="break-all text-sky-700 dark:text-sky-300">
                            <span className="text-neutral-400">hash:</span> {hash}
                          </p>
                          <p className="text-neutral-500">time: {entry.timestamp}</p>
                        </GlassAccordionContent>
                      </GlassAccordionItem>
                    )
                  })}
              </GlassAccordion>
            </div>
          )}
        </GlassCard>
      )}

      {!loadingStatus && hasTombstones && !audit && (
        <GlassCard className="rounded-[24px] p-4 text-xs text-neutral-600 dark:text-neutral-300">
          当前账本包含 {activeVerification?.redactedSeqs.length} 条经公示维护者离线 Ed25519 签名的公开合规存根，链结构完整。
        </GlassCard>
      )}
    </div>
  )
}

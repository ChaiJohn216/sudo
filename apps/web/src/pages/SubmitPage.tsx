import type { ActorSnapshot, EvidenceItem, ReportCategory } from '@ireport/core'
import { FileKey2, Link2, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { GlassButton, GlassCard, GlassSlideToConfirm } from '@/components/liquid-glass'
import { Checkbox } from '@/components/liquid-glass/controls/Checkbox'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import { toast } from '@/components/liquid-glass/glass-toast'
import { SafeMarkdown } from '@/components/SafeMarkdown'
import { CATEGORY_LABELS, api } from '@/lib/api'
import { hashFileSha256 } from '@/lib/sha256-file'

const CATEGORY_OPTIONS = (Object.keys(CATEGORY_LABELS) as ReportCategory[]).map((k) => ({
  value: k,
  label: CATEGORY_LABELS[k],
}))

export function SubmitPage({
  currentUser,
  onNeedLogin,
  onCreated,
}: {
  currentUser: ActorSnapshot | null
  onNeedLogin: () => void
  onCreated: (reportId: string) => void
}) {
  const [subject, setSubject] = useState('')
  const [category, setCategory] = useState<ReportCategory>('ai-service')
  const [title, setTitle] = useState('')
  const [summary, setSummary] = useState('')
  const [bodyMd, setBodyMd] = useState('')
  const [previewMode, setPreviewMode] = useState(false)

  const [evidence, setEvidence] = useState<EvidenceItem[]>([])
  const [evLabel, setEvLabel] = useState('')
  const [evUrl, setEvUrl] = useState('')
  const [evNote, setEvNote] = useState('')
  const [hashingFile, setHashingFile] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [complianceChecked, setComplianceChecked] = useState(false)

  const handleAddLinkEvidence = () => {
    const label = evLabel.trim()
    const rawUrl = evUrl.trim()
    if (!label || !rawUrl) {
      toast.error('请填写证据标题与合法的 https:// 链接')
      return
    }
    try {
      const parsed = new URL(rawUrl)
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        toast.error('证据链接仅支持 http:// 或 https:// 协议')
        return
      }
    } catch {
      toast.error('请输入合法的完整链接（如 https://github.com/...）')
      return
    }
    setEvidence((prev) => [
      ...prev,
      { label, url: rawUrl, note: evNote.trim() || undefined },
    ])
    setEvLabel('')
    setEvUrl('')
    setEvNote('')
    toast.success('已添加外链证据')
  }

  const handlePickLocalFile = async (file: File | undefined) => {
    if (!file) return
    setHashingFile(true)
    try {
      const hashed = await hashFileSha256(file)
      setEvidence((prev) => [
        ...prev,
        {
          label: `本地文件存证：${hashed.filename}`,
          filename: hashed.filename,
          sha256: hashed.sha256,
          note: `纯本地浏览器计算 SHA-256（原文件未上传，大小 ${(hashed.sizeBytes / 1024).toFixed(1)} KB）`,
        },
      ])
      toast.success('本地文件 SHA-256 指纹已生成（原文件绝不上传）')
    } catch {
      toast.error('计算文件指纹失败')
    } finally {
      setHashingFile(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleConfirmPublish = async () => {
    if (!currentUser) {
      onNeedLogin()
      throw new Error('请先登录 GitHub 账号')
    }
    if (!complianceChecked) {
      toast.error('请先勾选合规与不可删改确认项')
      throw new Error('未确认合规声明')
    }
    if (subject.trim().length < 2 || title.trim().length < 5 || summary.trim().length < 10 || bodyMd.trim().length < 20) {
      toast.error('请补全对象名(≥2字)、标题(≥5字)、摘要(≥10字)与正文(≥20字)')
      throw new Error('表单字数不足')
    }

    const res = await api.createReport({
      subject: subject.trim(),
      category,
      title: title.trim(),
      summary: summary.trim(),
      body_md: bodyMd.trim(),
      evidence,
    })

    toast.success(`报告已永久写入区块 #${res.seq}`, {
      description: `SHA-256: ${res.event_hash.slice(0, 14)}…`,
    })
    setSubject('')
    setTitle('')
    setSummary('')
    setBodyMd('')
    setEvidence([])
    setComplianceChecked(false)
    onCreated(res.report.report_id)
  }

  return (
    <div className="space-y-4">
      <GlassCard className="space-y-4 rounded-[28px] p-5">
        <div>
          <h1 className="text-lg font-bold text-neutral-950 dark:text-white">
            发布不可篡改公开报告
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
            提交后会实时计算 SHA-256 并锚定写入公开 GitHub 链式账本。发布后无法静默删改，后续仅支持公开追加补充说明。
          </p>
        </div>

        {!currentUser && (
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-sky-500/12 p-3 text-xs text-sky-900 dark:text-sky-200">
            <span>发布上链需先连接 GitHub 身份</span>
            <GlassButton size="sm" onClick={onNeedLogin}>
              立即登录
            </GlassButton>
          </div>
        )}

        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                被报告对象 / 产品 / 仓库名
              </label>
              <GlassInput
                value={subject}
                onValueChange={setSubject}
                placeholder="如：Acme AI API / 某开源库"
                clearLabel="清空"
                className="w-full"
              />
            </div>

            <div className="space-y-1">
              <GlassSelect
                label="领域分类"
                value={category}
                onValueChange={(v) => {
                  if (v) setCategory(v as ReportCategory)
                }}
                options={CATEGORY_OPTIONS}
                className="w-full"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
              报告标题（客观准确，5–120 字）
            </label>
            <GlassInput
              value={title}
              onValueChange={setTitle}
              placeholder="一句话概括核心发现与可复现现象..."
              clearLabel="清空"
              className="w-full"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
              核心摘要（10–280 字，展示在广场卡片）
            </label>
            <textarea
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="简述复现条件、时间范围与关键指标变化..."
              className="w-full rounded-2xl border border-black/10 bg-white/75 p-3 text-xs text-neutral-900 outline-none focus:ring-2 focus:ring-sky-500 dark:border-white/15 dark:bg-neutral-900/75 dark:text-white"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                详细报告正文（支持安全 Markdown，≥ 20 字）
              </label>
              <button
                type="button"
                onClick={() => setPreviewMode((p) => !p)}
                className="text-xs font-semibold text-sky-600 hover:underline dark:text-sky-400"
              >
                {previewMode ? '返回编辑' : '预览效果'}
              </button>
            </div>
            {previewMode ? (
              <div className="min-h-[140px] rounded-2xl border border-black/10 bg-white/60 p-3.5 dark:border-white/10 dark:bg-white/[0.04]">
                <SafeMarkdown content={bodyMd || '*暂无正文内容*'} />
              </div>
            ) : (
              <textarea
                rows={6}
                value={bodyMd}
                onChange={(e) => setBodyMd(e.target.value)}
                placeholder="建议包含：复现步骤、时间窗口、测试脚本/日志片段。注：为防追踪像素泄露读者 IP，外链图片会自动转为安全跳转卡片。"
                className="w-full rounded-2xl border border-black/10 bg-white/75 p-3 font-mono text-xs leading-relaxed text-neutral-900 outline-none focus:ring-2 focus:ring-sky-500 dark:border-white/15 dark:bg-neutral-900/75 dark:text-white"
              />
            )}
          </div>
        </div>
      </GlassCard>

      {/* Evidence & Local SHA-256 Fingerprinting Card */}
      <GlassCard className="space-y-3.5 rounded-[28px] p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-neutral-950 dark:text-white">
            <FileKey2 className="size-4 text-emerald-500" />
            证据存证（外链 + 本地文件 SHA-256）
          </h2>
          <span className="text-[11px] text-neutral-500">{evidence.length}/10</span>
        </div>

        {/* Pure client-side SHA-256 hasher */}
        <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs">
          <p className="font-semibold text-emerald-900 dark:text-emerald-200">
            本地截图 / 日志零上传指纹存证
          </p>
          <p className="mt-0.5 text-[11.5px] text-emerald-800/85 dark:text-emerald-300/85">
            选取截图、录屏或原始 JSONL 日志，仅在你的手机浏览器本地计算 SHA-256 上链，证明发布时刻该证据真实存在且不占用 GitHub 仓库空间。
          </p>
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={(e) => void handlePickLocalFile(e.target.files?.[0])}
          />
          <div className="mt-2.5">
            <GlassButton
              size="sm"
              disabled={hashingFile || evidence.length >= 10}
              onClick={() => fileInputRef.current?.click()}
            >
              <FileKey2 className="size-3.5" />
              <span>{hashingFile ? '正在本地计算 SHA-256...' : '选择本地文件生成 SHA-256 指纹'}</span>
            </GlassButton>
          </div>
        </div>

        {/* External link adder (stacked cleanly so zero overflow on 390px viewports) */}
        <div className="space-y-2.5 rounded-2xl border border-black/[0.06] bg-white/60 p-3 dark:border-white/[0.08] dark:bg-white/[0.04]">
          <div className="flex items-center gap-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-300">
            <Link2 className="size-3.5 shrink-0" />
            <span>添加外部证据链接（如复现仓库 / 网页存档）</span>
          </div>
          <GlassInput
            size="sm"
            value={evLabel}
            onValueChange={setEvLabel}
            placeholder="证据说明（如：复现脚本）"
            aria-label="证据说明"
            clearLabel="清空"
            className="w-full min-w-0"
          />
          <GlassInput
            size="sm"
            value={evUrl}
            onValueChange={setEvUrl}
            placeholder="https://github.com/..."
            aria-label="外部证据链接"
            clearLabel="清空"
            className="w-full min-w-0"
          />
          <GlassInput
            size="sm"
            value={evNote}
            onValueChange={setEvNote}
            placeholder="可选备注说明"
            aria-label="证据备注"
            clearLabel="清空"
            className="w-full min-w-0"
          />
          <div className="flex justify-end pt-0.5">
            <GlassButton
              size="sm"
              aria-label="添加外链证据"
              disabled={evidence.length >= 10}
              onClick={handleAddLinkEvidence}
            >
              <Plus className="size-3.5" />
              <span>添加外链证据</span>
            </GlassButton>
          </div>
        </div>

        {evidence.length > 0 && (
          <div className="space-y-2">
            {evidence.map((item, idx) => (
              <div
                key={idx}
                className="flex items-start justify-between gap-2 rounded-2xl border border-black/[0.07] bg-white/60 px-3 py-2.5 text-xs dark:border-white/[0.09] dark:bg-white/[0.05]"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="font-semibold text-neutral-900 dark:text-white">{item.label}</p>
                  {item.url && (
                    <p className="truncate text-[11px] text-sky-600 dark:text-sky-400">
                      {item.url}
                    </p>
                  )}
                  {item.sha256 && (
                    <p className="truncate font-mono text-[10.5px] text-emerald-700 dark:text-emerald-300">
                      SHA-256: {item.sha256}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  aria-label="删除证据"
                  onClick={() => setEvidence((prev) => prev.filter((_, i) => i !== idx))}
                  className="p-1 text-neutral-400 hover:text-rose-500"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      {/* Compliance consent & Slide-to-Confirm */}
      <GlassCard className="space-y-4 rounded-[28px] p-5">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-sky-500" />
          <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
            为遵守 GitHub 社区规则并确保账本长期存活，请勿发布他人身份证号、家庭住址、私人手机号或未脱敏私钥等个人隐私信息（PII）。
          </p>
        </div>

        <Checkbox
          checked={complianceChecked}
          onChange={setComplianceChecked}
          label="我已确认内容不含个人隐私（PII）及违法信息"
          description="理解本报告一经滑动提交将永久写入哈希链，无法由平台静默删除或篡改。"
        />

        <GlassSlideToConfirm
          hint
          resetAfter={1800}
          className="bg-black/[0.07] text-neutral-900 dark:bg-white/[0.1] dark:text-white"
          fillClassName="bg-sky-600 text-white"
          pendingLabel="正在计算哈希并提交 GitHub..."
          successLabel="已永久上链存证 ✓"
          errorLabel="提交未通过，请检查提示"
          onConfirm={handleConfirmPublish}
          onConfirmError={(err) => {
            toast.error(err instanceof Error ? err.message : '提交上链失败')
          }}
        >
          向右滑动 · 永久写入 GitHub 链账本
        </GlassSlideToConfirm>
      </GlassCard>
    </div>
  )
}

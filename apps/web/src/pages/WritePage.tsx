import type { ActorSnapshot } from '@ireport/core'
import {
  ArrowLeft,
  Eye,
  GitCommitHorizontal,
  Palette,
  PenLine,
  Plus,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  COVER_EMOJI_PRESETS,
  COVER_LAYOUTS,
  COVER_PALETTES,
  CoverArt,
  type CoverConfig,
  type CoverLayout,
  type CoverPalette,
} from '@/components/CoverArt'
import { GlassButton, GlassCard, GlassSlideToConfirm, GlassTabs } from '@/components/liquid-glass'
import { Checkbox } from '@/components/liquid-glass/controls/Checkbox'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { toast } from '@/components/liquid-glass/glass-toast'
import { SafeMarkdown } from '@/components/SafeMarkdown'
import { api, type ArticleCardDto, type ArticleState } from '@/lib/api'

const QUICK_TAGS = ['AI', '开源', '架构', 'Rust', '安全', '前端', '工程实践', '随笔'] as const

type EditorMode = 'edit' | 'preview'

const EDITOR_MODE_OPTIONS: Array<{ value: EditorMode; label: string }> = [
  { value: 'edit', label: 'Markdown 编辑' },
  { value: 'preview', label: '实时预览' },
]

function takeUpToTwoGraphemes(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const seg = new Intl.Segmenter('zh', { granularity: 'grapheme' })
    return [...seg.segment(trimmed)]
      .slice(0, 2)
      .map((s) => s.segment)
      .join('')
  }
  return Array.from(trimmed).slice(0, 2).join('')
}

export function WritePage({
  currentUser,
  editArticleId,
  onNeedLogin,
  onPublished,
  onCancelEdit,
}: {
  currentUser: ActorSnapshot | null
  editArticleId?: string | null
  onNeedLogin: () => void
  onPublished: (articleId: string) => void
  onCancelEdit?: (articleId: string) => void
}) {
  const isEditMode = Boolean(editArticleId)

  const [title, setTitle] = useState('')
  const [summary, setSummary] = useState('')
  const [bodyMd, setBodyMd] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [tagInput, setTagInput] = useState('')
  const [palette, setPalette] = useState<CoverPalette>('aurora')
  const [layout, setLayout] = useState<CoverLayout>('title')
  const [emoji, setEmoji] = useState<string>('⚡')
  const [commitMessage, setCommitMessage] = useState('')
  const [editorMode, setEditorMode] = useState<EditorMode>('edit')
  const [complianceChecked, setComplianceChecked] = useState(false)

  const [loadingOriginal, setLoadingOriginal] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [originalArticle, setOriginalArticle] = useState<ArticleCardDto | ArticleState | null>(null)

  useEffect(() => {
    if (!editArticleId) {
      setOriginalArticle(null)
      setLoadError(null)
      setLoadingOriginal(false)
      return
    }

    let cancelled = false
    setLoadingOriginal(true)
    setLoadError(null)
    void api
      .getArticle(editArticleId)
      .then((res) => {
        if (cancelled) return
        setOriginalArticle(res.article)
        setTitle(res.revision.title ?? res.article.title)
        setSummary(res.revision.summary ?? res.article.summary ?? '')
        setBodyMd(res.revision.body_md)
        setTags(res.article.tags ?? [])
        if (res.article.cover) {
          setPalette(res.article.cover.palette)
          setLayout(res.article.cover.layout)
          setEmoji(res.article.cover.emoji ?? '')
        }
        setCommitMessage('')
      })
      .catch((err) => {
        if (cancelled) return
        setLoadError(err instanceof Error ? err.message : '加载待修订文章失败')
      })
      .finally(() => {
        if (!cancelled) setLoadingOriginal(false)
      })

    return () => {
      cancelled = true
    }
  }, [editArticleId])

  const coverConfig: CoverConfig = {
    palette,
    layout,
    ...(emoji.trim() ? { emoji: takeUpToTwoGraphemes(emoji) } : {}),
  }

  const isAuthorMismatch =
    isEditMode &&
    originalArticle !== null &&
    currentUser !== null &&
    originalArticle.author.github_id !== currentUser.github_id

  const addTag = (raw: string) => {
    const clean = raw.trim().replace(/^#+/, '').slice(0, 20)
    if (!clean) return
    if (tags.includes(clean)) {
      setTagInput('')
      return
    }
    if (tags.length >= 5) {
      toast.error('最多添加 5 个标签')
      return
    }
    setTags((prev) => [...prev, clean])
    setTagInput('')
  }

  const removeTag = (target: string) => {
    setTags((prev) => prev.filter((t) => t !== target))
  }

  const handleConfirmPublish = async () => {
    if (!currentUser) {
      onNeedLogin()
      throw new Error('请先登录 GitHub 账号')
    }
    if (isAuthorMismatch) {
      toast.error('仅原作者可修订此文章，请返回文章页点击 Fork')
      throw new Error('无修订权限')
    }
    if (!complianceChecked) {
      toast.error('请先勾选合规与链上公开声明')
      throw new Error('未确认合规声明')
    }

    const cleanTitle = title.trim()
    const cleanSummary = summary.trim()
    const cleanBody = bodyMd.trim()

    if (cleanTitle.length < 2 || cleanTitle.length > 120) {
      toast.error('标题需在 2–120 字之间')
      throw new Error('标题字数不符合规范')
    }
    if (cleanSummary.length > 280) {
      toast.error('摘要最多 280 字')
      throw new Error('摘要超长')
    }
    if (cleanBody.length < 20 || cleanBody.length > 20000) {
      toast.error('正文需在 20–20000 字之间')
      throw new Error('正文字数不符合规范')
    }

    if (isEditMode && editArticleId) {
      const cleanMessage = commitMessage.trim()
      if (cleanMessage.length < 1 || cleanMessage.length > 120) {
        toast.error('请填写 1–120 字的修订说明（Commit Message）')
        throw new Error('缺少修订说明')
      }

      const res = await api.reviseArticle(editArticleId, {
        title: cleanTitle,
        summary: cleanSummary,
        body_md: cleanBody,
        message: cleanMessage,
      })

      toast.success(`新修订已写入区块 #${res.seq}`, {
        description: `SHA-256: ${res.event_hash.slice(0, 14)}…`,
      })
      setCommitMessage('')
      setComplianceChecked(false)
      onPublished(editArticleId)
      return
    }

    const res = await api.createArticle({
      title: cleanTitle,
      summary: cleanSummary,
      body_md: cleanBody,
      tags,
      cover: coverConfig,
    })

    const createdId = res.article?.article_id ?? res.article_id
    toast.success(`文章已永久写入区块 #${res.seq}`, {
      description: `SHA-256: ${res.event_hash.slice(0, 14)}…`,
    })
    setTitle('')
    setSummary('')
    setBodyMd('')
    setTags([])
    setTagInput('')
    setComplianceChecked(false)
    if (createdId) {
      onPublished(createdId)
    }
  }

  return (
    <div className="space-y-4">
      {/* Header & Edit-mode banner */}
      <GlassCard className="space-y-4 rounded-[28px] p-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-neutral-950 dark:text-white">
              {isEditMode ? (
                <>
                  <GitCommitHorizontal className="size-5 text-emerald-500" />
                  修订链上文章
                </>
              ) : (
                <>
                  <PenLine className="size-5 text-sky-500" />
                  撰写 Markdown 文章
                </>
              )}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
              {isEditMode
                ? `正在为 ${editArticleId} 提交新修订版本。未修改的句子将按内容哈希自动保留全部社区评议。`
                : '每篇文章均以 SHA-256 链式哈希公开存证，支持读者逐句高亮表态、提 Issue、讨论与 Fork 派生。'}
            </p>
          </div>
          {isEditMode && editArticleId && onCancelEdit && (
            <GlassButton
              size="sm"
              aria-label="返回文章"
              onClick={() => onCancelEdit(editArticleId)}
            >
              <ArrowLeft className="size-3.5" />
              <span>返回</span>
            </GlassButton>
          )}
        </div>

        {!currentUser && (
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-sky-500/12 p-3 text-xs text-sky-900 dark:text-sky-200">
            <span>发布上链需先连接 GitHub 极客身份</span>
            <GlassButton size="sm" onClick={onNeedLogin}>
              立即登录
            </GlassButton>
          </div>
        )}

        {loadingOriginal && (
          <div className="rounded-2xl bg-black/[0.04] p-3 text-xs text-neutral-600 dark:bg-white/[0.06] dark:text-neutral-300">
            正在加载最新修订版本...
          </div>
        )}

        {loadError && (
          <div className="rounded-2xl bg-rose-500/12 p-3 text-xs text-rose-700 dark:text-rose-300">
            {loadError}
          </div>
        )}

        {isAuthorMismatch && originalArticle && (
          <div className="rounded-2xl bg-amber-500/15 p-3 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
            仅原作者 <strong>@{originalArticle.author.github_login}</strong> 可以直接修订此文章。你可以返回文章页点击 <strong>Fork</strong> 创建自己的派生版本。
          </div>
        )}

        {/* Title & Summary */}
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label className="font-semibold text-neutral-800 dark:text-neutral-200">
                文章标题 <span className="text-rose-500">*</span>
              </label>
              <span className="font-mono text-[11px] text-neutral-500">
                {title.trim().length}/120
              </span>
            </div>
            <GlassInput
              value={title}
              onValueChange={setTitle}
              placeholder="例如：为什么我把团队文档迁到了哈希链 Markdown"
              aria-label="文章标题"
              clearLabel="清空标题"
              maxLength={120}
              className="w-full"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="sudo-write-summary"
                className="font-semibold text-neutral-800 dark:text-neutral-200"
              >
                一句话摘要（可选）
              </label>
              <span className="font-mono text-[11px] text-neutral-500">
                {summary.trim().length}/280
              </span>
            </div>
            <textarea
              id="sudo-write-summary"
              rows={2}
              maxLength={280}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="概括文章核心观点，方便读者在搜索与转发中快速理解..."
              className="w-full resize-none rounded-2xl border border-black/[0.09] bg-white/70 px-3.5 py-2.5 text-sm text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-sky-500/70 focus:ring-2 focus:ring-sky-500/20 dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-white dark:placeholder:text-neutral-500"
            />
          </div>

          {/* Commit Message in Edit Mode */}
          {isEditMode && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label className="font-semibold text-emerald-700 dark:text-emerald-300">
                  修订说明（Commit Message）<span className="text-rose-500">*</span>
                </label>
                <span className="font-mono text-[11px] text-neutral-500">
                  {commitMessage.trim().length}/120
                </span>
              </div>
              <GlassInput
                value={commitMessage}
                onValueChange={setCommitMessage}
                placeholder="例如：修正基准数据表格并补充第 3 节引用"
                aria-label="修订说明"
                clearLabel="清空修订说明"
                maxLength={120}
                className="w-full"
              />
            </div>
          )}

          {/* Tags */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                主题标签（最多 5 个）
              </span>
              <span className="font-mono text-[11px] text-neutral-500">{tags.length}/5</span>
            </div>

            {tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-500/16 px-2.5 py-1 text-xs font-medium text-emerald-800 ring-1 ring-emerald-500/30 dark:text-emerald-200"
                  >
                    #{tag}
                    {!isEditMode && (
                      <button
                        type="button"
                        aria-label={`移除标签 ${tag}`}
                        onClick={() => removeTag(tag)}
                        className="rounded-full p-0.5 hover:bg-black/10 dark:hover:bg-white/15"
                      >
                        <X className="size-3" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}

            {!isEditMode ? (
              <>
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <GlassInput
                      size="sm"
                      value={tagInput}
                      onValueChange={setTagInput}
                      placeholder="输入自定义标签（≤20字）"
                      aria-label="输入标签"
                      clearLabel="清空标签输入"
                      maxLength={20}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          addTag(tagInput)
                        }
                      }}
                      className="w-full"
                    />
                  </div>
                  <GlassButton
                    size="sm"
                    aria-label="添加标签"
                    disabled={tags.length >= 5 || !tagInput.trim()}
                    onClick={() => addTag(tagInput)}
                    className="shrink-0"
                  >
                    <Plus className="size-3.5" />
                    <span>添加</span>
                  </GlassButton>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {QUICK_TAGS.filter((t) => !tags.includes(t)).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={tags.length >= 5}
                      onClick={() => addTag(preset)}
                      className="rounded-full bg-black/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-neutral-600 transition hover:bg-black/[0.1] disabled:opacity-40 dark:bg-white/[0.08] dark:text-neutral-300 dark:hover:bg-white/[0.14]"
                    >
                      +{preset}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                标签与封面在首次发布时锚定于链上，本次修订将保留原封面与标签。
              </p>
            )}
          </div>
        </div>
      </GlassCard>

      {/* Live Cover Picker */}
      <GlassCard className="space-y-4 rounded-[28px] p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-neutral-950 dark:text-white">
            <Palette className="size-4 text-fuchsia-500" />
            瀑布流封面实时预览
          </h2>
          <span className="font-mono text-[10.5px] text-neutral-500 dark:text-neutral-400">
            零外链图片 · 纯矢量渲染
          </span>
        </div>

        {/* Preview Card */}
        <div className="mx-auto w-[184px] overflow-hidden rounded-[20px] shadow-lg ring-1 ring-black/10 dark:ring-white/15">
          <CoverArt
            seed={editArticleId ?? 'preview-draft'}
            title={title || '做自己话语权的管理员'}
            tag={tags[0] ?? 'Sudo'}
            cover={coverConfig}
            aspectRatio="4/5"
            compact
          />
        </div>

        {!isEditMode && (
          <div className="space-y-3.5">
            {/* Palette Selector */}
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                渐变色板
              </span>
              <div className="grid grid-cols-4 gap-2">
                {COVER_PALETTES.map((p) => {
                  const selected = palette === p.id
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-label={`选择色板 ${p.label}`}
                      aria-pressed={selected}
                      onClick={() => setPalette(p.id)}
                      className={`flex min-w-0 items-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-medium transition ${
                        selected
                          ? 'bg-neutral-900 text-white ring-2 ring-sky-500 dark:bg-white dark:text-neutral-950'
                          : 'bg-black/[0.045] text-neutral-700 hover:bg-black/[0.08] dark:bg-white/[0.06] dark:text-neutral-200'
                      }`}
                    >
                      <span
                        aria-hidden
                        className="size-4 shrink-0 rounded-full ring-1 ring-white/40"
                        style={{ background: p.swatch }}
                      />
                      <span className="truncate">{p.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Layout Selector */}
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                卡片版式
              </span>
              <div className="grid grid-cols-3 gap-2">
                {COVER_LAYOUTS.map((l) => {
                  const selected = layout === l.id
                  return (
                    <button
                      key={l.id}
                      type="button"
                      aria-label={`选择版式 ${l.label}`}
                      aria-pressed={selected}
                      onClick={() => setLayout(l.id)}
                      className={`min-w-0 rounded-xl px-2.5 py-2 text-center transition ${
                        selected
                          ? 'bg-neutral-900 text-white ring-2 ring-sky-500 dark:bg-white dark:text-neutral-950'
                          : 'bg-black/[0.045] text-neutral-700 hover:bg-black/[0.08] dark:bg-white/[0.06] dark:text-neutral-200'
                      }`}
                    >
                      <span className="block text-xs font-semibold">{l.label}</span>
                      <span className="mt-0.5 block truncate text-[10px] opacity-75">{l.hint}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Emoji Selector */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1 font-semibold text-neutral-800 dark:text-neutral-200">
                  <Sparkles className="size-3.5 text-amber-500" />
                  封面 Emoji（可选）
                </span>
                <input
                  type="text"
                  value={emoji}
                  aria-label="自定义封面 Emoji"
                  onChange={(e) => setEmoji(takeUpToTwoGraphemes(e.target.value))}
                  placeholder="自定义"
                  className="w-16 rounded-lg border border-black/[0.1] bg-white/70 px-2 py-0.5 text-center text-xs text-neutral-900 outline-none focus:border-sky-500 dark:border-white/[0.14] dark:bg-white/[0.08] dark:text-white"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {COVER_EMOJI_PRESETS.map((preset) => {
                  const selected = emoji === preset
                  return (
                    <button
                      key={preset || 'none'}
                      type="button"
                      aria-label={preset ? `选择表情 ${preset}` : '不使用封面表情'}
                      aria-pressed={selected}
                      onClick={() => setEmoji(preset)}
                      className={`flex h-8 min-w-8 items-center justify-center rounded-xl px-2 text-sm transition ${
                        selected
                          ? 'bg-neutral-900 text-white ring-2 ring-sky-500 dark:bg-white dark:text-neutral-950'
                          : 'bg-black/[0.045] text-neutral-700 hover:bg-black/[0.09] dark:bg-white/[0.07] dark:text-neutral-200'
                      }`}
                    >
                      {preset || <span className="text-[11px]">无</span>}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        )}
      </GlassCard>

      {/* Markdown Editor / Preview */}
      <GlassCard className="space-y-3 rounded-[28px] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GlassTabs<EditorMode>
              aria-label="正文编辑与预览切换"
              size="sm"
              value={editorMode}
              onValueChange={setEditorMode}
              options={EDITOR_MODE_OPTIONS}
            />
          </div>
          <span className="font-mono text-[11px] text-neutral-500">
            {bodyMd.trim().length}/20000
          </span>
        </div>

        {editorMode === 'edit' ? (
          <div className="space-y-1.5">
            <textarea
              rows={10}
              maxLength={20000}
              value={bodyMd}
              aria-label="Markdown 正文"
              onChange={(e) => setBodyMd(e.target.value)}
              placeholder={`## 背景与核心观点\n\n在这里写下你的深度分析、复现记录或技术提案（至少 20 字）。\n\n- 支持 **加粗**、\`行内代码\`、[链接](https://example.com) 与代码块\n- 发布后每句话都将自动生成确定性哈希，读者可以划句高亮表达赞同或反对！`}
              className="min-h-[220px] w-full resize-y rounded-2xl border border-black/[0.09] bg-white/75 p-3.5 font-mono text-[13px] leading-relaxed text-neutral-900 outline-none placeholder:font-sans placeholder:text-neutral-400 focus:border-sky-500/70 focus:ring-2 focus:ring-sky-500/20 dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-white dark:placeholder:text-neutral-500"
            />
            <p className="text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
              安全提示：外链图片不会自动加载以防止 IP 追踪，将转为可验证点击卡片。
            </p>
          </div>
        ) : (
          <div className="min-h-[220px] rounded-2xl border border-black/[0.07] bg-white/65 p-4 dark:border-white/[0.1] dark:bg-white/[0.04]">
            {bodyMd.trim() ? (
              <SafeMarkdown content={bodyMd} />
            ) : (
              <div className="flex h-[180px] flex-col items-center justify-center gap-1.5 text-xs text-neutral-400">
                <Eye className="size-4" />
                <span>暂无正文内容，切回「Markdown 编辑」开始写作</span>
              </div>
            )}
          </div>
        )}
      </GlassCard>

      {/* Compliance & Slide-to-Confirm */}
      <GlassCard className="space-y-4 rounded-[28px] p-5">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-500" />
          <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
            为遵守社区规则并保障账本长期存活，请勿包含他人隐私信息（PII）、未脱敏私钥或违法内容。
          </p>
        </div>

        <Checkbox
          checked={complianceChecked}
          onChange={setComplianceChecked}
          label="我已确认内容不含个人隐私（PII）及违法信息"
          description={
            isEditMode
              ? '理解本次修订将作为新区块追加到公开哈希链，历史版本始终可追溯。'
              : '理解文章一经滑动提交将永久写入公开哈希链，无法由平台静默删除或篡改。'
          }
        />

        <GlassSlideToConfirm
          hint
          disabled={isAuthorMismatch || loadingOriginal}
          resetAfter={1800}
          className="bg-black/[0.07] text-neutral-900 dark:bg-white/[0.1] dark:text-white"
          fillClassName="bg-emerald-600 text-white"
          pendingLabel={isEditMode ? '正在计算哈希并提交修订...' : '正在计算哈希并写入链账本...'}
          successLabel={isEditMode ? '新修订已上链存证 ✓' : '文章已永久上链存证 ✓'}
          errorLabel="提交未通过，请检查提示"
          onConfirm={handleConfirmPublish}
          onConfirmError={(err) => {
            toast.error(err instanceof Error ? err.message : '提交上链失败')
          }}
        >
          {isEditMode ? '向右滑动 · 追加新修订版本上链' : '向右滑动 · 永久发布到 #Sudo 链账本'}
        </GlassSlideToConfirm>
      </GlassCard>
    </div>
  )
}

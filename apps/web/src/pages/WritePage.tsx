import {
  ARTICLE_BODY_MAX_LENGTH,
  ARTICLE_BODY_MIN_LENGTH,
  ARTICLE_SUMMARY_MAX_LENGTH,
  ARTICLE_TITLE_MAX_LENGTH,
  ARTICLE_TITLE_MIN_LENGTH,
  diffArticleDocuments,
  resolveSentenceViewForRevision,
  type ActorSnapshot,
  type SentenceAggregate,
} from '@ireport/core'
import {
  ArrowLeft,
  Eye,
  GitCommitHorizontal,
  Palette,
  PenLine,
  Plus,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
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
import { CarryoverPicker, carryoverPairKey } from '@/components/reader/CarryoverPicker'
import { MarkdownDiffView } from '@/components/reader/MarkdownDiffView'
import { api, type ArticleCardDto, type ArticleState } from '@/lib/api'

const QUICK_TAGS = ['AI', '开源', '架构', 'Rust', '安全', '前端', '工程实践', '随笔'] as const
const MAX_BODY_UTF8_BYTES = 900 * 1024

type EditorMode = 'edit' | 'preview' | 'diff'

const CREATE_EDITOR_MODE_OPTIONS: Array<{ value: EditorMode; label: string }> = [
  { value: 'edit', label: 'Markdown 编辑' },
  { value: 'preview', label: '实时预览' },
]

const EDIT_EDITOR_MODE_OPTIONS: Array<{ value: EditorMode; label: string }> = [
  { value: 'edit', label: 'Markdown 编辑' },
  { value: 'preview', label: '实时预览' },
  { value: 'diff', label: '修改对比' },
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
  const [originalBodyMd, setOriginalBodyMd] = useState<string>('')
  const [originalAggregates, setOriginalAggregates] = useState<Record<string, SentenceAggregate>>({})
  const [carryoverKeys, setCarryoverKeys] = useState<Set<string>>(() => new Set())
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!editArticleId) {
      setOriginalArticle(null)
      setOriginalBodyMd('')
      setOriginalAggregates({})
      setCarryoverKeys(new Set())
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
        setOriginalBodyMd(res.revision.body_md)
        setTitle(res.revision.title ?? res.article.title)
        setSummary(res.revision.summary ?? res.article.summary ?? '')
        setBodyMd(res.revision.body_md)
        setTags(res.article.tags ?? [])
        if (res.article.cover) {
          setPalette(res.article.cover.palette)
          setLayout(res.article.cover.layout)
          setEmoji(res.article.cover.emoji ?? '')
        }
        const resolved = resolveSentenceViewForRevision(
          res.article,
          res.revision.seq,
          res.annotations ?? [],
          res.replies ?? [],
        )
        setOriginalAggregates(resolved.effectiveAggregatesByHash)
        setCarryoverKeys(new Set())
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

  const trimmedBodyLength = bodyMd.trim().length
  const isBodyOverLimit = trimmedBodyLength > ARTICLE_BODY_MAX_LENGTH
  const estimatedReadMin =
    trimmedBodyLength >= 400 ? Math.max(1, Math.round(trimmedBodyLength / 450)) : null

  const handleImportMarkdownFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > 1024 * 1024) {
      toast.error('导入文件不能超过 1 MB')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : ''
      if (!content.trim()) {
        toast.error('导入的文件内容为空')
        return
      }
      setBodyMd(content)
      setEditorMode('edit')
      toast.success(`已导入 ${file.name}（${content.trim().length.toLocaleString()} 字）`)
    }
    reader.onerror = () => {
      toast.error('读取 Markdown 文件失败')
    }
    reader.readAsText(file, 'utf-8')
  }

  const handleConfirmPublish = async () => {
    if (!currentUser) {
      onNeedLogin()
      throw new Error('请先登录 GitHub 账号')
    }
    if (isAuthorMismatch) {
      throw new Error('仅原作者可修订此文章，请返回文章页点击 Fork')
    }
    if (!complianceChecked) {
      throw new Error('请先勾选合规与链上公开声明')
    }

    const cleanTitle = title.trim()
    const cleanSummary = summary.trim()
    const cleanBody = bodyMd.trim()

    if (cleanTitle.length < ARTICLE_TITLE_MIN_LENGTH) {
      throw new Error(`标题至少需要 ${ARTICLE_TITLE_MIN_LENGTH} 个字`)
    }
    if (cleanTitle.length > ARTICLE_TITLE_MAX_LENGTH) {
      throw new Error(`标题最多 ${ARTICLE_TITLE_MAX_LENGTH} 字（当前 ${cleanTitle.length} 字）`)
    }
    if (cleanSummary.length > ARTICLE_SUMMARY_MAX_LENGTH) {
      throw new Error(`摘要最多 ${ARTICLE_SUMMARY_MAX_LENGTH} 字（当前 ${cleanSummary.length} 字）`)
    }
    if (cleanBody.length < ARTICLE_BODY_MIN_LENGTH) {
      throw new Error('请填写 Markdown 正文内容')
    }
    if (cleanBody.length > ARTICLE_BODY_MAX_LENGTH) {
      throw new Error(
        `正文最多 ${ARTICLE_BODY_MAX_LENGTH.toLocaleString()} 字（当前 ${cleanBody.length.toLocaleString()} 字）`,
      )
    }
    if (new TextEncoder().encode(cleanBody).length > MAX_BODY_UTF8_BYTES) {
      throw new Error('正文体积超过 900 KB 上限，请适当拆分或精简后再发布')
    }

    if (isEditMode && editArticleId) {
      const cleanMessage = commitMessage.trim()
      if (cleanMessage.length < 1 || cleanMessage.length > 120) {
        throw new Error('请填写 1–120 字的修订说明（Commit Message）')
      }

      // Only include carryover mappings that still match current modified sentence pairs
      const validCarryovers: Array<{ from_sentence_hash: string; to_sentence_hash: string }> = []
      if (originalBodyMd && carryoverKeys.size > 0) {
        const currentDiff = diffArticleDocuments(originalBodyMd, cleanBody)
        for (const pair of currentDiff.modifiedPairs) {
          const key = carryoverPairKey(pair.oldSentence.hash, pair.newSentence.hash)
          if (carryoverKeys.has(key)) {
            validCarryovers.push({
              from_sentence_hash: pair.oldSentence.hash,
              to_sentence_hash: pair.newSentence.hash,
            })
          }
        }
      }

      const res = await api.reviseArticle(editArticleId, {
        title: cleanTitle,
        summary: cleanSummary,
        body_md: cleanBody,
        message: cleanMessage,
        ...(validCarryovers.length > 0 ? { sentence_carryovers: validCarryovers } : {}),
      })

      toast.success(`新修订已写入区块 #${res.seq}`, {
        description:
          validCarryovers.length > 0
            ? `已保留 ${validCarryovers.length} 处原句评论 · SHA-256: ${res.event_hash.slice(0, 12)}…`
            : `SHA-256: ${res.event_hash.slice(0, 14)}…`,
      })
      setCommitMessage('')
      setCarryoverKeys(new Set())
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

  const editorModeOptions = useMemo(
    () => (isEditMode ? EDIT_EDITOR_MODE_OPTIONS : CREATE_EDITOR_MODE_OPTIONS),
    [isEditMode],
  )

  return (
    <div className="space-y-4">
      {/* Header & Edit-mode banner */}
      <GlassCard surface="frosted" adaptive={false} className="space-y-4 rounded-[28px] p-5">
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
                {title.trim().length}/{ARTICLE_TITLE_MAX_LENGTH}
              </span>
            </div>
            <GlassInput
              value={title}
              onValueChange={setTitle}
              placeholder="例如：为什么我把团队文档迁到了哈希链 Markdown"
              aria-label="文章标题"
              clearLabel="清空标题"
              maxLength={ARTICLE_TITLE_MAX_LENGTH}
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
                {summary.trim().length}/{ARTICLE_SUMMARY_MAX_LENGTH}
              </span>
            </div>
            <textarea
              id="sudo-write-summary"
              rows={2}
              maxLength={ARTICLE_SUMMARY_MAX_LENGTH}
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

      {/* Markdown Editor / Preview — lightweight native frosted shell for smooth long-article writing & preview */}
      <div className="space-y-3 rounded-[28px] border border-white/60 bg-white/82 p-5 shadow-[0_14px_34px_rgba(0,0,0,0.06)] backdrop-blur-md dark:border-white/15 dark:bg-neutral-900/78">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="sudo-write-body"
            className="text-xs font-semibold text-neutral-800 dark:text-neutral-200"
          >
            文章正文（Markdown · 支持长文章） <span className="text-rose-500">*</span>
          </label>
          <div className="flex items-center gap-2">
            {estimatedReadMin !== null && (
              <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                约 {estimatedReadMin} 分钟阅读
              </span>
            )}
            <span
              className={`font-mono text-[11px] tabular-nums ${
                isBodyOverLimit
                  ? 'font-semibold text-rose-600 dark:text-rose-400'
                  : 'text-neutral-500 dark:text-neutral-400'
              }`}
            >
              {trimmedBodyLength.toLocaleString()}/{ARTICLE_BODY_MAX_LENGTH.toLocaleString()} 字
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <GlassTabs<EditorMode>
            aria-label="正文编辑与预览切换"
            size="sm"
            value={editorMode}
            onValueChange={setEditorMode}
            options={editorModeOptions}
          />
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".md,.markdown,.txt,text/markdown,text/plain"
              className="hidden"
              onChange={handleImportMarkdownFile}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-black/[0.055] px-2.5 py-1 text-[11px] font-medium text-neutral-700 transition hover:bg-black/[0.1] dark:bg-white/[0.09] dark:text-neutral-200 dark:hover:bg-white/[0.15]"
            >
              <Upload className="size-3" />
              <span>导入 .md</span>
            </button>
          </div>
        </div>

        {editorMode === 'edit' ? (
          <div className="space-y-1.5">
            <textarea
              id="sudo-write-body"
              rows={12}
              value={bodyMd}
              aria-label="Markdown 正文"
              onChange={(e) => setBodyMd(e.target.value)}
              placeholder={`## 背景与核心观点\n\n在这里写下你的深度长文、社区文档、复现记录或技术提案（最高支持 20 万字）。\n\n- 支持 **加粗**、\`行内代码\`、引用、分割线、[链接](https://example.com) 与代码块\n- 发布后每句话都将自动生成确定性哈希，读者可以划句高亮表达赞同或反对！`}
              className={`min-h-[260px] w-full resize-y rounded-2xl border bg-white/75 p-3.5 font-mono text-[13px] leading-relaxed text-neutral-900 outline-none placeholder:font-sans placeholder:text-neutral-400 focus:ring-2 dark:bg-white/[0.06] dark:text-white dark:placeholder:text-neutral-500 ${
                isBodyOverLimit
                  ? 'border-rose-500/70 focus:border-rose-500 focus:ring-rose-500/20'
                  : 'border-black/[0.09] focus:border-sky-500/70 focus:ring-sky-500/20 dark:border-white/[0.12]'
              }`}
            />
            {isBodyOverLimit ? (
              <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                当前正文超出 {ARTICLE_BODY_MAX_LENGTH.toLocaleString()} 字上限{' '}
                {(trimmedBodyLength - ARTICLE_BODY_MAX_LENGTH).toLocaleString()} 字，请适当精简后再发布。
              </p>
            ) : (
              <p className="text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
                安全提示：外链图片不会自动加载以防止 IP 追踪，将转为可验证点击卡片。
              </p>
            )}
          </div>
        ) : editorMode === 'diff' && isEditMode ? (
          <div className="min-h-[260px] rounded-2xl border border-black/[0.07] bg-white/65 p-4 dark:border-white/[0.1] dark:bg-white/[0.04]">
            <MarkdownDiffView
              baseMarkdown={originalBodyMd}
              targetMarkdown={bodyMd}
              emptyLabel="当前草稿与上一修订版本正文一致，暂未检测到改动。"
            />
          </div>
        ) : (
          <div className="min-h-[260px] rounded-2xl border border-black/[0.07] bg-white/65 p-4 dark:border-white/[0.1] dark:bg-white/[0.04]">
            {bodyMd.trim() ? (
              <SafeMarkdown content={bodyMd} />
            ) : (
              <div className="flex h-[220px] flex-col items-center justify-center gap-1.5 text-xs text-neutral-400">
                <Eye className="size-4" />
                <span>暂无正文内容，切回「Markdown 编辑」开始写作</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Explicit per-sentence comment carryover picker in edit mode */}
      {isEditMode && originalBodyMd && (
        <CarryoverPicker
          baseMarkdown={originalBodyMd}
          nextMarkdown={bodyMd}
          aggregatesByHash={originalAggregates}
          selectedKeys={carryoverKeys}
          onToggle={(fromHash, toHash, checked) => {
            const key = carryoverPairKey(fromHash, toHash)
            setCarryoverKeys((prev) => {
              const next = new Set(prev)
              if (checked) next.add(key)
              else next.delete(key)
              return next
            })
          }}
        />
      )}

      {/* Live Cover Picker */}
      <GlassCard surface="frosted" adaptive={false} className="space-y-4 rounded-[28px] p-5">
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

      {/* Compliance & Slide-to-Confirm */}
      <GlassCard surface="frosted" adaptive={false} className="space-y-4 rounded-[28px] p-5">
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

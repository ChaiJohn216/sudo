import { z } from 'zod'

const safeHttpUrlSchema = z
  .string()
  .trim()
  .url('请输入合法的链接地址')
  .refine(
    (u) => {
      try {
        const parsed = new URL(u)
        return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      } catch {
        return false
      }
    },
    { message: '仅允许 http 或 https 协议链接' },
  )

export const evidenceItemSchema = z
  .object({
    label: z.string().trim().min(1, '请填写证据说明').max(120),
    url: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      safeHttpUrlSchema.optional(),
    ),
    sha256: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z
        .string()
        .trim()
        .regex(/^[0-9a-fA-F]{64}$/, 'SHA-256 必须为 64 位十六进制哈希')
        .transform((v) => v.toLowerCase())
        .optional(),
    ),
    filename: z.string().trim().max(160).optional(),
    note: z.string().trim().max(300).optional(),
  })
  .refine((item) => Boolean(item.url || item.sha256), {
    message: '每条证据至少需要提供外链或 SHA-256 文件指纹之一',
  })

export const reportCategorySchema = z.enum([
  'ai-service',
  'open-source',
  'cloud-saas',
  'career',
  'security',
  'other',
])

export const createReportSchema = z.object({
  subject: z.string().trim().min(2, '对象名称至少 2 个字符').max(80, '对象名称最多 80 个字符'),
  category: reportCategorySchema,
  title: z.string().trim().min(5, '标题至少 5 个字符').max(120, '标题最多 120 个字符'),
  summary: z.string().trim().min(10, '摘要至少 10 个字符').max(280, '摘要最多 280 个字符'),
  body_md: z.string().trim().min(20, '正文至少 20 个字符').max(10000, '正文最多 10000 个字符'),
  evidence: z.array(evidenceItemSchema).max(10, '最多添加 10 条证据').default([]),
})

export const addendumSchema = z.object({
  kind: z.enum(['author_update', 'community_evidence', 'counter_evidence']),
  body_md: z.string().trim().min(10, '补充内容至少 10 个字符').max(5000, '补充内容最多 5000 个字符'),
  evidence: z.array(evidenceItemSchema).max(5, '最多添加 5 条证据').default([]),
})

export const voteSchema = z.object({
  stance: z.enum(['credible', 'uncertain', 'disputed']),
  reason: z.string().trim().max(500, '投票理由最多 500 个字符').optional(),
})

export const openDisputeSchema = z.object({
  reason_code: z.enum(['pii_doxxing', 'fabricated_evidence', 'spam_ad', 'duplicate', 'github_tos']),
  detail: z.string().trim().min(15, '合议理由至少 15 个字符').max(1000, '合议理由最多 1000 个字符'),
})

export const disputeVoteSchema = z.object({
  decision: z.enum(['sustain', 'reject']),
  reason: z.string().trim().max(300, '表决理由最多 300 个字符').optional(),
})

function countGraphemes(input: string): number {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    let count = 0
    for (const _ of segmenter.segment(input)) {
      count++
    }
    return count
  }
  return Array.from(input).length
}

export const coverPaletteSchema = z.enum([
  'aurora',
  'sunset',
  'mint',
  'grape',
  'ocean',
  'peach',
  'mono',
  'neon',
])

export const coverLayoutSchema = z.enum(['title', 'quote', 'code'])

export const articleCoverSchema = z.object({
  palette: coverPaletteSchema,
  emoji: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z
      .string()
      .trim()
      .refine((s) => countGraphemes(s) <= 2, {
        message: '封面表情最多 2 个字素',
      })
      .optional(),
  ),
  layout: coverLayoutSchema,
})

const articleTagsSchema = z
  .array(z.string().trim().min(1, '标签不能为空').max(20, '单个标签最多 20 个字符'))
  .max(5, '最多添加 5 个标签')
  .default([])

export const ARTICLE_TITLE_MIN_LENGTH = 2
export const ARTICLE_TITLE_MAX_LENGTH = 120
export const ARTICLE_SUMMARY_MAX_LENGTH = 500
export const ARTICLE_BODY_MIN_LENGTH = 1
export const ARTICLE_BODY_MAX_LENGTH = 200_000
export const ISSUE_BODY_MAX_LENGTH = 20_000

const SENTENCE_HASH_RE = /^[0-9a-f]{16}$/

export const sentenceCarryoverSchema = z.object({
  from_sentence_hash: z.string().trim().regex(SENTENCE_HASH_RE, '原句哈希格式无效'),
  to_sentence_hash: z.string().trim().regex(SENTENCE_HASH_RE, '新句哈希格式无效'),
  from_sentence_text: z.string().trim().min(1, '原句文本不能为空').max(500).optional(),
  to_sentence_text: z.string().trim().min(1, '新句文本不能为空').max(500).optional(),
})

export const sentenceCarryoversSchema = z
  .array(sentenceCarryoverSchema)
  .max(200, '单次最多保留 200 处句子评论映射')
  .optional()

export const createArticleSchema = z.object({
  title: z
    .string()
    .trim()
    .min(ARTICLE_TITLE_MIN_LENGTH, `标题至少 ${ARTICLE_TITLE_MIN_LENGTH} 个字符`)
    .max(ARTICLE_TITLE_MAX_LENGTH, `标题最多 ${ARTICLE_TITLE_MAX_LENGTH} 个字符`),
  summary: z
    .string()
    .trim()
    .max(ARTICLE_SUMMARY_MAX_LENGTH, `摘要最多 ${ARTICLE_SUMMARY_MAX_LENGTH} 个字符`)
    .default(''),
  body_md: z
    .string()
    .trim()
    .min(ARTICLE_BODY_MIN_LENGTH, '正文不能为空')
    .max(ARTICLE_BODY_MAX_LENGTH, `正文最多 ${ARTICLE_BODY_MAX_LENGTH} 个字符`),
  tags: articleTagsSchema,
  cover: articleCoverSchema.optional(),
})

export const forkArticleSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(ARTICLE_TITLE_MIN_LENGTH, `标题至少 ${ARTICLE_TITLE_MIN_LENGTH} 个字符`)
      .max(ARTICLE_TITLE_MAX_LENGTH, `标题最多 ${ARTICLE_TITLE_MAX_LENGTH} 个字符`)
      .optional(),
    summary: z
      .string()
      .trim()
      .max(ARTICLE_SUMMARY_MAX_LENGTH, `摘要最多 ${ARTICLE_SUMMARY_MAX_LENGTH} 个字符`)
      .optional(),
    tags: z
      .array(z.string().trim().min(1, '标签不能为空').max(20, '单个标签最多 20 个字符'))
      .max(5, '最多添加 5 个标签')
      .optional(),
    cover: articleCoverSchema.optional(),
  })
  .optional()

export const reviseArticleSchema = z.object({
  title: z
    .string()
    .trim()
    .min(ARTICLE_TITLE_MIN_LENGTH, `标题至少 ${ARTICLE_TITLE_MIN_LENGTH} 个字符`)
    .max(ARTICLE_TITLE_MAX_LENGTH, `标题最多 ${ARTICLE_TITLE_MAX_LENGTH} 个字符`)
    .optional(),
  summary: z
    .string()
    .trim()
    .max(ARTICLE_SUMMARY_MAX_LENGTH, `摘要最多 ${ARTICLE_SUMMARY_MAX_LENGTH} 个字符`)
    .optional(),
  body_md: z
    .string()
    .trim()
    .min(ARTICLE_BODY_MIN_LENGTH, '正文不能为空')
    .max(ARTICLE_BODY_MAX_LENGTH, `正文最多 ${ARTICLE_BODY_MAX_LENGTH} 个字符`),
  message: z.string().trim().min(1, '请填写修订说明').max(120, '修订说明最多 120 个字符'),
  sentence_carryovers: sentenceCarryoversSchema,
})

export const openMergeRequestSchema = z.object({
  base_revision_seq: z.number().int().positive('base_revision_seq 必须为正整数'),
  source_fork_id: z
    .string()
    .trim()
    .regex(/^art_\d+$/, 'source_fork_id 格式无效')
    .optional(),
  title: z.string().trim().min(2, 'MR 标题至少 2 个字符').max(120, 'MR 标题最多 120 个字符'),
  description: z.string().trim().max(5000, 'MR 说明最多 5000 个字符').default(''),
  proposed_title: z
    .string()
    .trim()
    .min(ARTICLE_TITLE_MIN_LENGTH, `标题至少 ${ARTICLE_TITLE_MIN_LENGTH} 个字符`)
    .max(ARTICLE_TITLE_MAX_LENGTH, `标题最多 ${ARTICLE_TITLE_MAX_LENGTH} 个字符`)
    .optional(),
  proposed_summary: z
    .string()
    .trim()
    .max(ARTICLE_SUMMARY_MAX_LENGTH, `摘要最多 ${ARTICLE_SUMMARY_MAX_LENGTH} 个字符`)
    .optional(),
  proposed_body_md: z
    .string()
    .trim()
    .min(ARTICLE_BODY_MIN_LENGTH, '建议正文不能为空')
    .max(ARTICLE_BODY_MAX_LENGTH, `正文最多 ${ARTICLE_BODY_MAX_LENGTH} 个字符`),
  sentence_carryovers: sentenceCarryoversSchema,
})

export const mergeRequestCommentSchema = z.object({
  body_md: z
    .string()
    .trim()
    .min(1, '评论内容不能为空')
    .max(ISSUE_BODY_MAX_LENGTH, `评论内容最多 ${ISSUE_BODY_MAX_LENGTH} 个字符`),
})

export const mergeMergeRequestSchema = z
  .object({
    merge_message: z.string().trim().min(1, '请填写合并说明').max(120, '合并说明最多 120 个字符').optional(),
    merged_title: z
      .string()
      .trim()
      .min(ARTICLE_TITLE_MIN_LENGTH, `标题至少 ${ARTICLE_TITLE_MIN_LENGTH} 个字符`)
      .max(ARTICLE_TITLE_MAX_LENGTH, `标题最多 ${ARTICLE_TITLE_MAX_LENGTH} 个字符`)
      .optional(),
    merged_summary: z
      .string()
      .trim()
      .max(ARTICLE_SUMMARY_MAX_LENGTH, `摘要最多 ${ARTICLE_SUMMARY_MAX_LENGTH} 个字符`)
      .optional(),
    merged_body_md: z
      .string()
      .trim()
      .min(ARTICLE_BODY_MIN_LENGTH, '合并正文不能为空')
      .max(ARTICLE_BODY_MAX_LENGTH, `正文最多 ${ARTICLE_BODY_MAX_LENGTH} 个字符`)
      .optional(),
    sentence_carryovers: sentenceCarryoversSchema,
  })
  .optional()

export const mergeRequestStateChangeSchema = z.object({
  state: z.enum(['open', 'closed']),
  note: z.string().trim().max(500, '备注最多 500 个字符').optional(),
})

export const starArticleSchema = z.object({
  starred: z.boolean(),
})

export const articleVoteStanceSchema = z.enum(['up', 'down', 'none'])

export const voteArticleSchema = z.object({
  stance: articleVoteStanceSchema,
})

export const articleVotedPayloadSchema = z.object({
  article_id: z.string().trim().min(1, 'article_id 不能为空'),
  stance: articleVoteStanceSchema,
})

export const issueKindSchema = z.enum(['issue', 'discussion'])

export const openIssueSchema = z.object({
  kind: issueKindSchema.default('issue'),
  title: z.string().trim().min(2, '标题至少 2 个字符').max(120, '标题最多 120 个字符'),
  body_md: z
    .string()
    .trim()
    .min(1, '内容不能为空')
    .max(ISSUE_BODY_MAX_LENGTH, `内容最多 ${ISSUE_BODY_MAX_LENGTH} 个字符`),
})

export const issueCommentSchema = z.object({
  body_md: z
    .string()
    .trim()
    .min(1, '评论内容不能为空')
    .max(ISSUE_BODY_MAX_LENGTH, `评论内容最多 ${ISSUE_BODY_MAX_LENGTH} 个字符`),
})

export const issueStateSchema = z.enum(['open', 'closed'])

export const issueStateChangeSchema = z.object({
  state: issueStateSchema,
})

export const annotationStanceSchema = z.enum(['agree', 'argue'])

export const annotateSentenceSchema = z.object({
  revision_seq: z.number().int().positive('revision_seq 必须为正整数'),
  sentence_index: z.number().int().min(0, 'sentence_index 必须为非负整数'),
  sentence_hash: z
    .string()
    .trim()
    .regex(/^[0-9a-f]{16}$/, 'sentence_hash 必须为 16 位小写十六进制哈希'),
  stance: annotationStanceSchema,
  reason: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().max(500, '评议理由最多 500 个字符').optional(),
  ),
})

export const replyCommentSchema = z.object({
  reply_to_id: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z
      .string()
      .trim()
      .regex(/^rep_\d+$/, 'reply_to_id 格式必须为 rep_<序号>')
      .optional(),
  ),
  body_md: z.string().trim().min(1, '回复内容不能为空').max(1000, '回复内容最多 1000 个字符'),
})

export const reactionTargetTypeSchema = z.enum([
  'annotation',
  'reply',
  'issue',
  'issue_comment',
  'mr',
  'mr_comment',
])

export const reactionEmojiSchema = z.enum([
  '+1',
  '-1',
  'laugh',
  'hooray',
  'confused',
  'heart',
  'rocket',
  'eyes',
])

export const toggleReactionSchema = z.object({
  target_type: reactionTargetTypeSchema,
  target_id: z.string().trim().min(1, 'target_id 不能为空').max(64),
  emoji: reactionEmojiSchema,
  active: z.boolean(),
})

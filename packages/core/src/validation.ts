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

import type { ActorSnapshot, IdentityAttestation } from './types.js'

export interface WeightContext {
  actor: ActorSnapshot
  attestations: IdentityAttestation[]
  reportId?: string
  targetId?: string
  voteTimestamp: string
}

export interface WeightResult {
  weight: number
  breakdown: Record<string, number>
}

export interface WeightPolicy {
  readonly id: string
  readonly label: string
  readonly description: string
  computeWeight(ctx: WeightContext): WeightResult
}

export const UniformWeightPolicy: WeightPolicy = {
  id: 'v1-uniform',
  label: 'v1 社区均权 (1.0x)',
  description: '首期所有已验证 GitHub 成员享有均等 1.0 票权；完整记录资历快照与认证槽位，支持未来一键切换 AI 账号加权策略。',
  computeWeight(): WeightResult {
    return {
      weight: 1.0,
      breakdown: { base: 1.0 },
    }
  },
}

const MS_PER_YEAR = 365.25 * 86_400_000

const AI_ATTESTATION_PROVIDERS: ReadonlySet<string> = new Set([
  'openai_codex',
  'google_gemini',
  'anthropic_claude',
])

function round2(n: number): number {
  const r = Math.round((n + Number.EPSILON) * 100) / 100
  return r === 0 ? 0 : r
}

export const ReputationWeightPolicy: WeightPolicy = {
  id: 'v2-reputation',
  label: 'v2 声誉加权',
  description:
    '基于 GitHub 账号资历、开源仓库数、关注者与未过期 AI 开发者认证（Codex / Gemini / Claude）计算 1.0–6.0 确定性票权，全程公开可复算。',
  computeWeight(ctx: WeightContext): WeightResult {
    const voteMs = Date.parse(ctx.voteTimestamp)
    const createdMs = Date.parse(ctx.actor.github_created_at)
    const ageYears =
      Number.isNaN(voteMs) || Number.isNaN(createdMs)
        ? 0
        : Math.max(0, (voteMs - createdMs) / MS_PER_YEAR)

    const accountAgeRaw = Math.min(1.0, ageYears / 5)

    const repos = Number.isFinite(ctx.actor.github_public_repos)
      ? Math.max(0, ctx.actor.github_public_repos)
      : 0
    const openSourceRaw = Math.min(0.5, Math.log10(1 + repos) / 4)

    const followersCount = Number.isFinite(ctx.actor.github_followers)
      ? Math.max(0, ctx.actor.github_followers)
      : 0
    const followersRaw = Math.min(0.5, Math.log10(1 + followersCount) / 4)

    const validProviders = new Set<string>()
    if (!Number.isNaN(voteMs)) {
      for (const att of ctx.attestations) {
        if (!AI_ATTESTATION_PROVIDERS.has(att.provider)) continue
        const expMs = Date.parse(att.expires_at)
        if (!Number.isNaN(expMs) && expMs > voteMs) {
          validProviders.add(att.provider)
        }
      }
    }
    const aiAttestationsRaw = 1.0 * Math.min(3, validProviders.size)

    const total = Math.min(
      6.0,
      1 + accountAgeRaw + openSourceRaw + followersRaw + aiAttestationsRaw,
    )

    return {
      weight: round2(total),
      breakdown: {
        base: 1,
        account_age: round2(accountAgeRaw),
        open_source: round2(openSourceRaw),
        followers: round2(followersRaw),
        ai_attestations: round2(aiAttestationsRaw),
      },
    }
  },
}

export function formatVoteWeight(n: number): string {
  if (!Number.isFinite(n)) return '0'
  const abs = Math.abs(n)
  if (abs < 0.05) return '0'
  const sign = n < 0 ? '-' : ''
  if (abs < 99.95) {
    const rounded = Math.round((abs + Number.EPSILON) * 10) / 10
    const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
    return `${sign}${text}`
  }
  if (abs < 999.5) {
    return `${sign}${Math.round(abs)}`
  }
  const k = Math.round((abs / 1000 + Number.EPSILON) * 10) / 10
  const text = Number.isInteger(k) ? String(k) : k.toFixed(1)
  return `${sign}${text}k`
}

export const WEIGHT_POLICIES: Record<string, WeightPolicy> = {
  [UniformWeightPolicy.id]: UniformWeightPolicy,
  [ReputationWeightPolicy.id]: ReputationWeightPolicy,
}

export function getWeightPolicy(policyId?: string): WeightPolicy {
  if (policyId && WEIGHT_POLICIES[policyId]) {
    return WEIGHT_POLICIES[policyId]
  }
  return UniformWeightPolicy
}

export const PLANNED_AI_PROVIDERS = [
  {
    provider: 'openai_codex' as const,
    name: 'OpenAI Codex',
    badge: '规划中',
    description: '通过 Codex / ChatGPT Plus·Pro 账号验证提供高门槛抗女巫权重加成。',
  },
  {
    provider: 'google_gemini' as const,
    name: 'Google Gemini',
    badge: '规划中',
    description: '通过 Gemini Code Assist / AI Pro 开发者认证提供独立信誉信号。',
  },
  {
    provider: 'anthropic_claude' as const,
    name: 'Claude Code',
    badge: '规划中',
    description: '通过 Claude Pro / Max 活跃开发者账号认证增强社区可信票权。',
  },
] as const

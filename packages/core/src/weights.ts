import type { ActorSnapshot, IdentityAttestation } from './types.js'

export interface WeightContext {
  actor: ActorSnapshot
  attestations: IdentityAttestation[]
  reportId: string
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

export const WEIGHT_POLICIES: Record<string, WeightPolicy> = {
  [UniformWeightPolicy.id]: UniformWeightPolicy,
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

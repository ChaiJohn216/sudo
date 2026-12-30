import path from 'node:path'

export type WeightPolicyId = 'v2-reputation' | 'v1-uniform'

export interface ServerConfig {
  nodeEnv: 'development' | 'production' | 'test'
  port: number
  publicOrigin: string
  allowedOrigins?: string[]
  sessionSecret: string
  ledgerMode: 'local-git' | 'github'
  localLedgerDir: string
  githubLedgerOwner?: string
  githubLedgerRepo?: string
  githubBranch: string
  githubLedgerToken?: string
  githubClientId?: string
  githubClientSecret?: string
  enableDevAuth: boolean
  syncIntervalMs: number
  weightPolicy: WeightPolicyId
  staticDir?: string
}

function parseStrictInt(raw: string | undefined, fallback: number, name: string, min: number): number {
  if (raw === undefined || raw.trim() === '') return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n < min) {
    throw new Error(`CONFIGURATION ERROR: ${name} must be an integer >= ${min}, got "${raw}"`)
  }
  return n
}

export function loadConfig(env: Record<string, string | undefined> = process.env): ServerConfig {
  const rawEnv = (env.NODE_ENV ?? 'development').trim().toLowerCase()
  const nodeEnv: ServerConfig['nodeEnv'] =
    rawEnv === 'production' ? 'production' : rawEnv === 'test' ? 'test' : 'development'

  const enableDevAuth = env.ENABLE_DEV_AUTH === 'true'
  if (nodeEnv === 'production' && enableDevAuth) {
    throw new Error(
      'SECURITY ERROR: ENABLE_DEV_AUTH=true is strictly forbidden when NODE_ENV=production.',
    )
  }

  const sessionSecret =
    env.SESSION_SECRET ??
    (nodeEnv === 'production'
      ? ''
      : 'dev-only-ireport-session-secret-change-in-production-32bytes')

  if (nodeEnv === 'production' && sessionSecret.length < 32) {
    throw new Error(
      'CONFIGURATION ERROR: SESSION_SECRET must be at least 32 characters in production.',
    )
  }

  const ledgerMode: ServerConfig['ledgerMode'] =
    env.LEDGER_MODE === 'github' ? 'github' : 'local-git'

  if (ledgerMode === 'github') {
    if (!env.GITHUB_LEDGER_OWNER || !env.GITHUB_LEDGER_REPO || !env.GITHUB_LEDGER_TOKEN) {
      throw new Error(
        'CONFIGURATION ERROR: LEDGER_MODE=github requires GITHUB_LEDGER_OWNER, GITHUB_LEDGER_REPO, and GITHUB_LEDGER_TOKEN.',
      )
    }
  }

  const port = parseStrictInt(env.PORT, 8080, 'PORT', 1)
  if (port > 65535) {
    throw new Error(`CONFIGURATION ERROR: PORT must be <= 65535, got ${port}`)
  }
  const syncIntervalMs = parseStrictInt(env.LEDGER_SYNC_INTERVAL_MS, 30000, 'LEDGER_SYNC_INTERVAL_MS', 0)
  const rawWeightPolicy = (env.WEIGHT_POLICY ?? '').trim()
  let weightPolicy: WeightPolicyId = 'v2-reputation'
  if (rawWeightPolicy !== '') {
    if (rawWeightPolicy !== 'v2-reputation' && rawWeightPolicy !== 'v1-uniform') {
      throw new Error(
        `CONFIGURATION ERROR: WEIGHT_POLICY must be "v2-reputation" or "v1-uniform", got "${rawWeightPolicy}"`,
      )
    }
    weightPolicy = rawWeightPolicy
  }
  const publicOrigin = (env.PUBLIC_ORIGIN ?? `http://localhost:${port}`).replace(/\/$/, '')
  const allowedOrigins = Array.from(
    new Set(
      [
        publicOrigin,
        ...(env.ALLOWED_ORIGINS ?? '')
          .split(',')
          .map((item) => item.trim().replace(/\/$/, ''))
          .filter(Boolean),
      ],
    ),
  )
  const localLedgerDir = path.resolve(env.LOCAL_LEDGER_DIR ?? '.local-ledger')

  return {
    nodeEnv,
    port,
    publicOrigin,
    allowedOrigins,
    sessionSecret,
    ledgerMode,
    localLedgerDir,
    githubLedgerOwner: env.GITHUB_LEDGER_OWNER,
    githubLedgerRepo: env.GITHUB_LEDGER_REPO,
    githubBranch: env.GITHUB_LEDGER_BRANCH ?? 'main',
    githubLedgerToken: env.GITHUB_LEDGER_TOKEN,
    githubClientId: env.GITHUB_CLIENT_ID,
    githubClientSecret: env.GITHUB_CLIENT_SECRET,
    enableDevAuth,
    syncIntervalMs,
    weightPolicy,
    staticDir: env.STATIC_DIR ? path.resolve(env.STATIC_DIR) : undefined,
  }
}

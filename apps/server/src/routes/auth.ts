import { Hono } from 'hono'
import { z } from 'zod'
import type { ActorSnapshot } from '@ireport/core'
import {
  DEV_PERSONAS,
  buildGitHubAuthorizeUrl,
  exchangeGitHubCodeForActor,
} from '../auth/github-oauth.js'
import {
  OAUTH_STATE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  buildCookieString,
  createSessionToken,
  parseCookieHeader,
  randomStateHex,
  timingSafeStringEqual,
  verifySessionToken,
} from '../auth/session.js'
import type { ServerConfig } from '../config.js'
import type { LedgerService } from '../ledger/store.js'

export interface VoteWeightDto {
  policy_id: string
  policy_label: string
  weight: number
  breakdown: Record<string, number>
}

export function buildAuthMePayload(
  config: ServerConfig,
  ledger: LedgerService,
  cookieHeader: string | undefined,
) {
  const cookies = parseCookieHeader(cookieHeader)
  const user = verifySessionToken(cookies[SESSION_COOKIE_NAME], config.sessionSecret)
  let vote_weight: VoteWeightDto | null = null
  if (user) {
    const policy = ledger.getWeightPolicy()
    const state = ledger.getState()
    const attestations = state.attestationsByUser[user.github_id] ?? []
    const computed = policy.computeWeight({
      actor: user,
      attestations,
      targetId: 'session',
      voteTimestamp: new Date().toISOString(),
    })
    vote_weight = {
      policy_id: policy.id,
      policy_label: policy.label,
      weight: computed.weight,
      breakdown: computed.breakdown,
    }
  }
  return {
    user,
    vote_weight,
    oauthConfigured: Boolean(config.githubClientId && config.githubClientSecret),
    devAuthEnabled: config.enableDevAuth && config.nodeEnv !== 'production',
    devPersonas: config.enableDevAuth && config.nodeEnv !== 'production' ? DEV_PERSONAS : [],
  }
}

const devLoginSchema = z.object({
  github_id: z.number().int().positive(),
  github_login: z.string().trim().min(1).max(39),
  avatar_url: z.string().url().optional(),
  github_created_at: z.string().optional(),
  github_public_repos: z.number().int().min(0).optional(),
  github_followers: z.number().int().min(0).optional(),
})

export function createAuthRoutes(
  config: ServerConfig,
  ledger: LedgerService,
  fetchImpl?: typeof fetch,
) {
  const auth = new Hono()
  const isSecure = config.nodeEnv === 'production' || config.publicOrigin.startsWith('https://')

  auth.get('/me', (c) => {
    return c.json(buildAuthMePayload(config, ledger, c.req.header('cookie')))
  })

  auth.get('/github', (c) => {
    if (!config.githubClientId || !config.githubClientSecret) {
      return c.json(
        { error: 'GitHub OAuth 尚未配置（缺少 GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET）' },
        503,
      )
    }
    const state = randomStateHex()
    const authorizeUrl = buildGitHubAuthorizeUrl(config, state)
    c.header(
      'Set-Cookie',
      buildCookieString(OAUTH_STATE_COOKIE_NAME, state, { maxAge: 600, secure: isSecure }),
    )
    return c.redirect(authorizeUrl, 302)
  })

  auth.get('/callback', async (c) => {
    const code = c.req.query('code')
    const state = c.req.query('state')
    const cookies = parseCookieHeader(c.req.header('cookie'))
    const expectedState = cookies[OAUTH_STATE_COOKIE_NAME]

    if (!code || !state || !expectedState || !timingSafeStringEqual(state, expectedState)) {
      return c.json({ error: '无效或已过期的 OAuth state 校验，请重新登录' }, 400)
    }

    try {
      const actor = await exchangeGitHubCodeForActor(config, code, fetchImpl)
      const token = createSessionToken(actor, config.sessionSecret)
      c.header(
        'Set-Cookie',
        buildCookieString(SESSION_COOKIE_NAME, token, {
          maxAge: 7 * 24 * 60 * 60,
          secure: isSecure,
        }),
        { append: true },
      )
      c.header(
        'Set-Cookie',
        buildCookieString(OAUTH_STATE_COOKIE_NAME, '', { maxAge: 0, secure: isSecure }),
        { append: true },
      )
      return c.redirect('/', 302)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'GitHub 登录失败'
      return c.json({ error: msg }, 502)
    }
  })

  auth.post('/logout', (c) => {
    c.header(
      'Set-Cookie',
      buildCookieString(SESSION_COOKIE_NAME, '', { maxAge: 0, secure: isSecure }),
    )
    return c.json({ ok: true })
  })

  auth.post('/dev-login', async (c) => {
    if (!config.enableDevAuth || config.nodeEnv === 'production') {
      return c.json({ error: '开发模式登录未启用' }, 403)
    }
    const body = await c.req.json().catch(() => null)
    const parsed = devLoginSchema.safeParse(body)
    if (!parsed.success) {
      return c.json({ error: '无效的开发账号参数', issues: parsed.error.issues }, 400)
    }
    const preset = DEV_PERSONAS.find((p) => p.github_id === parsed.data.github_id)
    const actor: ActorSnapshot = {
      github_id: parsed.data.github_id,
      github_login: parsed.data.github_login,
      avatar_url:
        parsed.data.avatar_url ??
        preset?.avatar_url ??
        `https://avatars.githubusercontent.com/u/${parsed.data.github_id}?v=4`,
      github_created_at:
        parsed.data.github_created_at ?? preset?.github_created_at ?? '2019-06-15T00:00:00Z',
      github_public_repos: parsed.data.github_public_repos ?? preset?.github_public_repos ?? 24,
      github_followers: parsed.data.github_followers ?? preset?.github_followers ?? 42,
    }
    const token = createSessionToken(actor, config.sessionSecret)
    c.header(
      'Set-Cookie',
      buildCookieString(SESSION_COOKIE_NAME, token, {
        maxAge: 7 * 24 * 60 * 60,
        secure: isSecure,
      }),
    )
    return c.json({ user: actor })
  })

  return auth
}

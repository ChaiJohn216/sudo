import type { ActorSnapshot } from '@ireport/core'
import type { ServerConfig } from '../config.js'

interface GitHubUserResponse {
  id: number
  login: string
  avatar_url: string
  created_at: string
  public_repos: number
  followers: number
}

export function buildGitHubAuthorizeUrl(config: ServerConfig, state: string): string {
  if (!config.githubClientId) {
    throw new Error('GitHub OAuth is not configured (missing GITHUB_CLIENT_ID)')
  }
  const url = new URL('https://github.com/login/oauth/authorize')
  url.searchParams.set('client_id', config.githubClientId)
  url.searchParams.set('redirect_uri', `${config.publicOrigin}/api/auth/callback`)
  url.searchParams.set('scope', 'read:user')
  url.searchParams.set('state', state)
  return url.toString()
}

export async function exchangeGitHubCodeForActor(
  config: ServerConfig,
  code: string,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<ActorSnapshot> {
  if (!config.githubClientId || !config.githubClientSecret) {
    throw new Error('GitHub OAuth is not configured on this server')
  }

  const tokenRes = await fetchImpl('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'iReport-OAuth/1.0',
    },
    body: JSON.stringify({
      client_id: config.githubClientId,
      client_secret: config.githubClientSecret,
      code,
      redirect_uri: `${config.publicOrigin}/api/auth/callback`,
    }),
  })

  if (!tokenRes.ok) {
    throw new Error(`GitHub OAuth token exchange failed (${tokenRes.status})`)
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string; error_description?: string }
  if (!tokenJson.access_token) {
    throw new Error(tokenJson.error_description ?? 'GitHub OAuth returned no access_token')
  }

  // Use access_token strictly once to fetch public profile snapshot, then discard immediately
  const userRes = await fetchImpl('https://api.github.com/user', {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${tokenJson.access_token}`,
      'User-Agent': 'iReport-OAuth/1.0',
    },
  })
  if (!userRes.ok) {
    throw new Error(`Failed to fetch GitHub user profile (${userRes.status})`)
  }
  const user = (await userRes.json()) as GitHubUserResponse

  return {
    github_id: user.id,
    github_login: user.login,
    avatar_url: user.avatar_url,
    github_created_at: user.created_at,
    github_public_repos: user.public_repos ?? 0,
    github_followers: user.followers ?? 0,
  }
}

export const DEV_PERSONAS: ActorSnapshot[] = [
  {
    github_id: 10001,
    github_login: 'linus-geek',
    avatar_url: 'https://avatars.githubusercontent.com/u/1024025?v=4',
    github_created_at: '2011-09-03T15:26:22Z',
    github_public_repos: 64,
    github_followers: 1200,
  },
  {
    github_id: 10002,
    github_login: 'ada-auditor',
    avatar_url: 'https://avatars.githubusercontent.com/u/583231?v=4',
    github_created_at: '2016-04-12T08:00:00Z',
    github_public_repos: 38,
    github_followers: 245,
  },
  {
    github_id: 10003,
    github_login: 'k8s-nightowl',
    avatar_url: 'https://avatars.githubusercontent.com/u/9919?v=4',
    github_created_at: '2019-11-20T12:30:00Z',
    github_public_repos: 21,
    github_followers: 88,
  },
  {
    github_id: 10004,
    github_login: 'rust-verifier',
    avatar_url: 'https://avatars.githubusercontent.com/u/19864447?v=4',
    github_created_at: '2021-02-14T10:15:00Z',
    github_public_repos: 17,
    github_followers: 54,
  },
]

import crypto from 'node:crypto'
import type { ActorSnapshot } from '@ireport/core'

export const SESSION_COOKIE_NAME = 'ireport_session'
export const OAUTH_STATE_COOKIE_NAME = 'ireport_oauth_state'
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60

interface SessionPayload {
  actor: ActorSnapshot
  exp: number
}

function signData(data: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(data).digest('base64url')
}

export function createSessionToken(actor: ActorSnapshot, secret: string): string {
  const payload: SessionPayload = {
    actor,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  }
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const sig = signData(encoded, secret)
  return `${encoded}.${sig}`
}

export function verifySessionToken(token: string | undefined, secret: string): ActorSnapshot | null {
  if (!token) return null
  const dot = token.indexOf('.')
  if (dot <= 0) return null
  const encoded = token.slice(0, dot)
  const sig = token.slice(dot + 1)
  const expected = signData(encoded, secret)

  const sigBuf = Buffer.from(sig, 'utf8')
  const expBuf = Buffer.from(expected, 'utf8')
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload
    if (!parsed.actor || typeof parsed.exp !== 'number') return null
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null
    return parsed.actor
  } catch {
    return null
  }
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

export function randomStateHex(): string {
  return crypto.randomBytes(24).toString('hex')
}

export function buildCookieString(
  name: string,
  value: string,
  options: { maxAge: number; secure: boolean; sameSite?: 'Lax' | 'Strict' },
): string {
  const parts = [
    `${name}=${value}`,
    'Path=/',
    'HttpOnly',
    `SameSite=${options.sameSite ?? 'Lax'}`,
    `Max-Age=${options.maxAge}`,
  ]
  if (options.secure) {
    parts.push('Secure')
  }
  return parts.join('; ')
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  if (!header) return {}
  const out: Record<string, string> = {}
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq === -1) continue
    const k = part.slice(0, eq).trim()
    const v = part.slice(eq + 1).trim()
    if (k) out[k] = v
  }
  return out
}

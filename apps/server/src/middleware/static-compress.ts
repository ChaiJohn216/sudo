import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import type { MiddlewareHandler } from 'hono'

const COMPRESSIBLE_MIME_PREFIXES = ['text/']
const COMPRESSIBLE_MIME_EXACT = new Set([
  'application/json',
  'application/javascript',
  'application/manifest+json',
  'application/xml',
  'image/svg+xml',
])

const EXTENSION_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
}

const MAX_CACHEABLE_STATIC_BYTES = 5 * 1024 * 1024
const MIN_DYNAMIC_COMPRESS_BYTES = 1024

export type NegotiatedEncoding = 'br' | 'gzip' | null

/**
 * Parses HTTP Accept-Encoding with q-values and prefers Brotli over Gzip.
 */
export function negotiateEncoding(acceptEncoding: string | undefined): NegotiatedEncoding {
  if (!acceptEncoding) return null
  let brQ = 0
  let gzipQ = 0

  for (const part of acceptEncoding.split(',')) {
    const trimmed = part.trim().toLowerCase()
    if (!trimmed) continue
    const [rawName, ...params] = trimmed.split(';')
    const name = rawName.trim()
    let q = 1
    for (const p of params) {
      const [k, v] = p.split('=').map((s) => s.trim())
      if (k === 'q' && v !== undefined) {
        const parsed = Number(v)
        if (Number.isFinite(parsed)) q = parsed
      }
    }
    if (name === 'br') brQ = Math.max(brQ, q)
    else if (name === 'gzip') gzipQ = Math.max(gzipQ, q)
  }

  if (brQ > 0 && brQ >= gzipQ) return 'br'
  if (gzipQ > 0) return 'gzip'
  if (brQ > 0) return 'br'
  return null
}

function isCompressibleContentType(contentType: string | null): boolean {
  if (!contentType) return false
  const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? ''
  if (!mime) return false
  if (COMPRESSIBLE_MIME_EXACT.has(mime)) return true
  return COMPRESSIBLE_MIME_PREFIXES.some((prefix) => mime.startsWith(prefix))
}

function appendVaryAcceptEncoding(headers: Headers): void {
  const existing = headers.get('vary')
  if (!existing) {
    headers.set('Vary', 'Accept-Encoding')
    return
  }
  const tokens = existing
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  if (!tokens.includes('accept-encoding') && !tokens.includes('*')) {
    headers.set('Vary', `${existing}, Accept-Encoding`)
  }
}

function encodeBuffer(
  raw: Buffer,
  encoding: Exclude<NegotiatedEncoding, null>,
  level: 'static' | 'dynamic',
): Buffer {
  if (encoding === 'br') {
    const quality = level === 'static' ? 11 : 4
    return zlib.brotliCompressSync(raw, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: quality,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
      },
    })
  }
  return zlib.gzipSync(raw, { level: level === 'static' ? 9 : 6 })
}

/**
 * Dynamic Brotli/Gzip response compression middleware for API JSON / Markdown / text responses.
 * Skips already-encoded responses (such as pre-compressed static assets) and payloads < 1 KB.
 */
export function createResponseCompression(): MiddlewareHandler {
  return async (c, next) => {
    await next()

    if (c.req.method === 'HEAD' || c.req.method === 'OPTIONS') return
    const res = c.res
    if (!res || res.status < 200 || res.status === 204 || res.status === 304) return
    if (res.headers.get('content-encoding')) return

    const contentType = res.headers.get('content-type')
    if (!isCompressibleContentType(contentType)) return

    const encoding = negotiateEncoding(c.req.header('accept-encoding'))
    if (!encoding) {
      appendVaryAcceptEncoding(res.headers)
      return
    }

    const rawBytes = Buffer.from(await res.arrayBuffer())
    if (rawBytes.length < MIN_DYNAMIC_COMPRESS_BYTES) {
      const passthroughHeaders = new Headers(res.headers)
      appendVaryAcceptEncoding(passthroughHeaders)
      passthroughHeaders.set('Content-Length', String(rawBytes.length))
      c.res = new Response(new Uint8Array(rawBytes), {
        status: res.status,
        statusText: res.statusText,
        headers: passthroughHeaders,
      })
      return
    }

    const compressed = encodeBuffer(rawBytes, encoding, 'dynamic')
    const headers = new Headers(res.headers)
    appendVaryAcceptEncoding(headers)

    // Only send compressed payload when it actually shrinks the response
    if (compressed.length < rawBytes.length) {
      headers.set('Content-Encoding', encoding)
      headers.set('Content-Length', String(compressed.length))
      c.res = new Response(new Uint8Array(compressed), {
        status: res.status,
        statusText: res.statusText,
        headers,
      })
    } else {
      headers.set('Content-Length', String(rawBytes.length))
      c.res = new Response(new Uint8Array(rawBytes), {
        status: res.status,
        statusText: res.statusText,
        headers,
      })
    }
  }
}

interface CachedStaticAsset {
  raw: Buffer
  br?: Buffer
  gzip?: Buffer
  etag: string
  contentType: string
  cacheControl: string
  compressible: boolean
}

function cacheControlForRelPath(relPosixPath: string): string {
  if (relPosixPath.startsWith('assets/')) {
    return 'public, max-age=31536000, immutable'
  }
  if (relPosixPath === 'index.html') {
    return 'no-cache'
  }
  return 'public, max-age=3600'
}

function matchesIfNoneMatch(ifNoneMatch: string | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false
  const trimmed = ifNoneMatch.trim()
  if (trimmed === '*') return true
  const stripWeak = (v: string) => v.trim().replace(/^W\//i, '')
  const target = stripWeak(etag)
  return trimmed.split(',').some((candidate) => stripWeak(candidate) === target)
}

export interface OptimizedStaticServer {
  serveAsset: MiddlewareHandler
  serveSpaFallback: MiddlewareHandler
}

/**
 * Serves built SPA static files with:
 * - One-time lazy in-memory Brotli (q11) & Gzip (lvl 9) pre-compression
 * - Immutable 1-year Cache-Control for Vite content-hashed /assets/*
 * - no-cache + ETag 304 validation for index.html so deploys take effect immediately
 * - Strict path traversal containment inside staticDir
 */
export function createOptimizedStaticServer(staticDir: string): OptimizedStaticServer {
  const rootDir = path.resolve(staticDir)
  const rootPrefix = rootDir.endsWith(path.sep) ? rootDir : `${rootDir}${path.sep}`
  const cache = new Map<string, CachedStaticAsset>()

  const loadAsset = (relPosixPath: string): CachedStaticAsset | null => {
    const existing = cache.get(relPosixPath)
    if (existing) return existing

    const absPath = path.resolve(rootDir, relPosixPath)
    if (absPath !== rootDir && !absPath.startsWith(rootPrefix)) {
      return null
    }

    let stat: fs.Stats
    try {
      stat = fs.statSync(absPath)
    } catch {
      return null
    }
    if (!stat.isFile() || stat.size > MAX_CACHEABLE_STATIC_BYTES) {
      return null
    }

    const raw = fs.readFileSync(absPath)
    const ext = path.extname(relPosixPath).toLowerCase()
    const contentType = EXTENSION_MIME[ext] ?? 'application/octet-stream'
    const compressible = isCompressibleContentType(contentType) && raw.length >= 256
    const etag = `"${crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16)}"`
    const cacheControl = cacheControlForRelPath(relPosixPath)

    const entry: CachedStaticAsset = {
      raw,
      etag,
      contentType,
      cacheControl,
      compressible,
    }

    if (compressible) {
      const br = encodeBuffer(raw, 'br', 'static')
      if (br.length < raw.length) entry.br = br
      const gzip = encodeBuffer(raw, 'gzip', 'static')
      if (gzip.length < raw.length) entry.gzip = gzip
    }

    cache.set(relPosixPath, entry)
    return entry
  }

  const respondWithAsset = (
    reqMethod: string,
    acceptEncoding: string | undefined,
    ifNoneMatch: string | undefined,
    asset: CachedStaticAsset,
  ): Response => {
    const headers = new Headers({
      'Content-Type': asset.contentType,
      'Cache-Control': asset.cacheControl,
      ETag: asset.etag,
    })

    if (asset.compressible) {
      headers.set('Vary', 'Accept-Encoding')
    }

    if (matchesIfNoneMatch(ifNoneMatch, asset.etag)) {
      return new Response(null, { status: 304, headers })
    }

    let body = asset.raw
    if (asset.compressible) {
      const encoding = negotiateEncoding(acceptEncoding)
      if (encoding === 'br' && asset.br) {
        body = asset.br
        headers.set('Content-Encoding', 'br')
      } else if (encoding === 'gzip' && asset.gzip) {
        body = asset.gzip
        headers.set('Content-Encoding', 'gzip')
      }
    }

    headers.set('Content-Length', String(body.length))
    if (reqMethod === 'HEAD') {
      return new Response(null, { status: 200, headers })
    }
    return new Response(new Uint8Array(body), { status: 200, headers })
  }

  const serveAsset: MiddlewareHandler = async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
      return next()
    }
    const reqPath = c.req.path
    if (reqPath.startsWith('/api/')) {
      return next()
    }

    let decoded: string
    try {
      decoded = decodeURIComponent(reqPath)
    } catch {
      return c.text('Bad Request', 400)
    }

    const stripped = decoded.replace(/^\/+/, '')
    if (!stripped || stripped.endsWith('/')) {
      return next()
    }

    const asset = loadAsset(stripped)
    if (!asset) {
      return next()
    }

    return respondWithAsset(
      c.req.method,
      c.req.header('accept-encoding'),
      c.req.header('if-none-match'),
      asset,
    )
  }

  const serveSpaFallback: MiddlewareHandler = async (c) => {
    if (c.req.path.startsWith('/api/')) {
      return c.json({ error: 'Not Found' }, 404)
    }
    if (c.req.path.startsWith('/assets/')) {
      return c.text('Asset Not Found', 404)
    }
    const indexAsset = loadAsset('index.html')
    if (!indexAsset) {
      return c.text('SPA bundle missing', 404)
    }
    return respondWithAsset(
      c.req.method,
      c.req.header('accept-encoding'),
      c.req.header('if-none-match'),
      indexAsset,
    )
  }

  return { serveAsset, serveSpaFallback }
}

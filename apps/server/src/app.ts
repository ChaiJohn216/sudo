import fs from 'node:fs'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { ServerConfig } from './config.js'
import type { LedgerService } from './ledger/store.js'
import { MemoryRateLimiter } from './middleware/rate-limit.js'
import {
  createOptimizedStaticServer,
  createResponseCompression,
} from './middleware/static-compress.js'
import { createArticleRoutes } from './routes/articles.js'
import { buildAuthMePayload, createAuthRoutes } from './routes/auth.js'
import { createChainRoutes } from './routes/chain.js'
import { createReportRoutes } from './routes/reports.js'

const STRICT_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https://avatars.githubusercontent.com data:",
  "connect-src 'self' https://raw.githubusercontent.com https://api.github.com",
  "font-src 'self' data:",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
].join('; ')

export function createApp(deps: {
  config: ServerConfig
  ledger: LedgerService
  rateLimiter?: MemoryRateLimiter
  fetchImpl?: typeof fetch
}) {
  const app = new Hono()
  const rateLimiter = deps.rateLimiter ?? new MemoryRateLimiter()

  // Global security & privacy headers
  app.use('*', async (c, next) => {
    await next()
    c.header('Content-Security-Policy', STRICT_CSP)
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('X-Frame-Options', 'DENY')
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin')
  })

  // Brotli / Gzip response compression for API JSON & text payloads (>= 1 KB)
  app.use('/api/*', createResponseCompression())

  // Cap API request bodies at 1 MB to support long-form Markdown articles (up to 200k chars) while guarding memory
  app.use(
    '/api/*',
    bodyLimit({
      maxSize: 1024 * 1024,
      onError: (c) => c.json({ error: '请求体过大（上限 1 MB）' }, 413),
    }),
  )

  // Defense-in-depth Origin check for state-changing POST requests
  const allowedOrigins = new Set(
    (deps.config.allowedOrigins?.length ? deps.config.allowedOrigins : [deps.config.publicOrigin]).map(
      (origin) => origin.replace(/\/$/, ''),
    ),
  )
  app.use('/api/*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.method !== 'OPTIONS') {
      const origin = c.req.header('origin')
      if (origin && !allowedOrigins.has(origin.replace(/\/$/, ''))) {
        return c.json({ error: '跨站请求来源被拒绝' }, 403)
      }
    }
    await next()
  })

  app.route('/api/auth', createAuthRoutes(deps.config, deps.ledger, deps.fetchImpl))
  app.get('/api/me', (c) =>
    c.json(buildAuthMePayload(deps.config, deps.ledger, c.req.header('cookie'))),
  )
  app.route('/api', createChainRoutes(deps.config, deps.ledger, rateLimiter))
  app.route('/api', createArticleRoutes(deps.config, deps.ledger, rateLimiter))
  app.route('/api', createReportRoutes(deps.config, deps.ledger, rateLimiter))

  // Serve built SPA static bundle with Brotli/Gzip pre-compression, ETag 304, and immutable /assets/* cache headers
  const staticDir = deps.config.staticDir
  if (staticDir && fs.existsSync(staticDir)) {
    const { serveAsset, serveSpaFallback } = createOptimizedStaticServer(staticDir)
    app.use('/*', serveAsset)
    app.get('*', serveSpaFallback)
    app.on('HEAD', '*', serveSpaFallback)
  }

  return app
}

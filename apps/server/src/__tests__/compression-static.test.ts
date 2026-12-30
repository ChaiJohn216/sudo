import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp } from '../app.js'
import type { ServerConfig } from '../config.js'
import { LocalGitLedgerStore } from '../ledger/local-git-store.js'
import { LedgerService } from '../ledger/store.js'
import { negotiateEncoding } from '../middleware/static-compress.js'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

async function buildStaticTestApp() {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sudo-static-compress-test-'))
  tempDirs.push(baseDir)

  const ledgerDir = path.join(baseDir, 'ledger')
  const staticDir = path.join(baseDir, 'web-dist')
  fs.mkdirSync(path.join(staticDir, 'assets'), { recursive: true })

  // Secret sibling file outside staticDir for traversal test
  fs.writeFileSync(path.join(baseDir, 'secret.txt'), 'TOP_SECRET_DO_NOT_EXPOSE', 'utf8')

  const sampleHtml = [
    '<!doctype html>',
    '<html lang="zh-CN"><head><title>#Sudo</title></head>',
    '<body><div id="root"></div>',
    '<!-- ' + 'hello-sudo '.repeat(40) + ' -->',
    '<script type="module" src="/assets/index-test1234.js"></script></body></html>',
  ].join('\n')
  const sampleJs = `export const msg = "${'sudo-liquid-glass-chunk-'.repeat(400)}";\n`

  fs.writeFileSync(path.join(staticDir, 'index.html'), sampleHtml, 'utf8')
  fs.writeFileSync(path.join(staticDir, 'assets', 'index-test1234.js'), sampleJs, 'utf8')

  const store = new LocalGitLedgerStore(ledgerDir)
  const ledger = new LedgerService(store)
  await ledger.init()

  const config: ServerConfig = {
    nodeEnv: 'development',
    port: 8080,
    publicOrigin: 'http://localhost:8080',
    sessionSecret: 'test-session-secret-key-at-least-32-chars',
    ledgerMode: 'local-git',
    localLedgerDir: ledgerDir,
    githubBranch: 'main',
    enableDevAuth: true,
    syncIntervalMs: 0,
    staticDir,
    weightPolicy: 'v2-reputation',
  }

  const app = createApp({ config, ledger })
  return { app, sampleHtml, sampleJs }
}

describe('HTTP compression & static caching middleware', () => {
  it('negotiates Accept-Encoding respecting q-values and preferring Brotli', () => {
    expect(negotiateEncoding('gzip, deflate, br')).toBe('br')
    expect(negotiateEncoding('gzip, deflate')).toBe('gzip')
    expect(negotiateEncoding('gzip, br;q=0')).toBe('gzip')
    expect(negotiateEncoding('gzip;q=1.0, br;q=0.5')).toBe('gzip')
    expect(negotiateEncoding('identity')).toBeNull()
    expect(negotiateEncoding(undefined)).toBeNull()
  })

  it('serves /assets/* with Brotli/Gzip pre-compression, immutable 1-year cache, ETag 304, HEAD, and 404 for missing assets', async () => {
    const { app, sampleJs } = await buildStaticTestApp()

    // 1. Brotli response
    const brRes = await app.request('/assets/index-test1234.js', {
      headers: { 'Accept-Encoding': 'gzip, deflate, br' },
    })
    expect(brRes.status).toBe(200)
    expect(brRes.headers.get('content-encoding')).toBe('br')
    expect(brRes.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(brRes.headers.get('vary')).toContain('Accept-Encoding')
    expect(brRes.headers.get('x-content-type-options')).toBe('nosniff')
    expect(brRes.headers.get('content-security-policy')).toContain("default-src 'self'")

    const brBuf = Buffer.from(await brRes.arrayBuffer())
    expect(brBuf.length).toBeLessThan(Buffer.byteLength(sampleJs, 'utf8') / 4)
    expect(zlib.brotliDecompressSync(brBuf).toString('utf8')).toBe(sampleJs)

    // 2. Gzip response
    const gzRes = await app.request('/assets/index-test1234.js', {
      headers: { 'Accept-Encoding': 'gzip' },
    })
    expect(gzRes.status).toBe(200)
    expect(gzRes.headers.get('content-encoding')).toBe('gzip')
    const gzBuf = Buffer.from(await gzRes.arrayBuffer())
    expect(zlib.gunzipSync(gzBuf).toString('utf8')).toBe(sampleJs)

    // 3. ETag 304 revalidation
    const etag = brRes.headers.get('etag')
    expect(etag).toBeTruthy()
    const notMod = await app.request('/assets/index-test1234.js', {
      headers: { 'If-None-Match': etag! },
    })
    expect(notMod.status).toBe(304)
    expect((await notMod.arrayBuffer()).byteLength).toBe(0)

    // 4. HEAD request returns headers with empty body
    const headRes = await app.request('/assets/index-test1234.js', {
      method: 'HEAD',
      headers: { 'Accept-Encoding': 'br' },
    })
    expect(headRes.status).toBe(200)
    expect(headRes.headers.get('content-encoding')).toBe('br')
    expect(Number(headRes.headers.get('content-length'))).toBe(brBuf.length)
    expect((await headRes.arrayBuffer()).byteLength).toBe(0)

    // 5. Missing hashed asset returns 404 (not index.html)
    const missingAsset = await app.request('/assets/does-not-exist.js')
    expect(missingAsset.status).toBe(404)
  })

  it('serves SPA index.html with no-cache + compression and blocks path traversal', async () => {
    const { app, sampleHtml } = await buildStaticTestApp()

    const htmlRes = await app.request('/', {
      headers: { 'Accept-Encoding': 'gzip, br' },
    })
    expect(htmlRes.status).toBe(200)
    expect(htmlRes.headers.get('cache-control')).toBe('no-cache')
    expect(htmlRes.headers.get('content-encoding')).toBe('br')
    expect(zlib.brotliDecompressSync(Buffer.from(await htmlRes.arrayBuffer())).toString('utf8')).toBe(
      sampleHtml,
    )

    // Traversal attempt must never return sibling secret.txt
    const traversal = await app.request('/%2e%2e/secret.txt')
    const text = await traversal.text()
    expect(text).not.toContain('TOP_SECRET_DO_NOT_EXPOSE')
  })

  it('compresses large API JSON responses (>= 1 KB) with Brotli/Gzip and skips tiny responses', async () => {
    const { app } = await buildStaticTestApp()

    // Small /api/health (< 1 KB) stays uncompressed
    const healthRes = await app.request('/api/health', {
      headers: { 'Accept-Encoding': 'gzip, br' },
    })
    expect(healthRes.status).toBe(200)
    expect(healthRes.headers.get('content-encoding')).toBeNull()
    const healthJson = (await healthRes.json()) as { ok: boolean }
    expect(healthJson.ok).toBe(true)

    // Larger /api/chain/status (> 1 KB) gets Brotli-compressed
    const statusRes = await app.request('/api/chain/status', {
      headers: { 'Accept-Encoding': 'gzip, br' },
    })
    expect(statusRes.status).toBe(200)
    expect(statusRes.headers.get('content-encoding')).toBe('br')
    expect(statusRes.headers.get('vary')).toContain('Accept-Encoding')
    const decoded = JSON.parse(
      zlib.brotliDecompressSync(Buffer.from(await statusRes.arrayBuffer())).toString('utf8'),
    ) as { verification: { status: string } }
    expect(decoded.verification.status).toBe('VERIFIED')
  })
})

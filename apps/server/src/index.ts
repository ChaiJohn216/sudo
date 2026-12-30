import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { getWeightPolicy } from '@ireport/core'
import { createApp } from './app.js'
import { loadConfig } from './config.js'
import { GitHubLedgerStore } from './ledger/github-store.js'
import { LocalGitLedgerStore } from './ledger/local-git-store.js'
import { LedgerService } from './ledger/store.js'

async function main() {
  const config = loadConfig(process.env)

  // Auto-detect built web client directory when STATIC_DIR is not explicitly provided
  if (!config.staticDir) {
    const here = path.dirname(fileURLToPath(import.meta.url))
    const candidates = [
      path.resolve(here, '../web-dist'),
      path.resolve(process.cwd(), 'web-dist'),
      path.resolve(here, '../../web/dist'),
      path.resolve(here, '../../../web/dist'),
      path.resolve(process.cwd(), 'apps/web/dist'),
    ]
    for (const candidate of candidates) {
      if (fs.existsSync(path.join(candidate, 'index.html'))) {
        config.staticDir = candidate
        break
      }
    }
  }

  const store =
    config.ledgerMode === 'github'
      ? new GitHubLedgerStore({
          owner: config.githubLedgerOwner!,
          repo: config.githubLedgerRepo!,
          branch: config.githubBranch,
          token: config.githubLedgerToken!,
        })
      : new LocalGitLedgerStore(config.localLedgerDir, config.githubBranch)

  const ledger = new LedgerService(store, {
    syncIntervalMs: config.syncIntervalMs,
    weightPolicy: getWeightPolicy(config.weightPolicy),
  })
  await ledger.init()

  const app = createApp({ config, ledger })

  serve(
    {
      fetch: app.fetch,
      port: config.port,
      hostname: '0.0.0.0',
    },
    (info) => {
      const repoInfo = ledger.getRepoInfo()
      console.log(
        `[iReport] listening on http://0.0.0.0:${info.port} (mode=${repoInfo.mode}, latestSeq=${ledger.getHead().latest_seq}, static=${config.staticDir ?? 'none'})`,
      )
    },
  )
}

main().catch((err) => {
  console.error('[iReport] fatal startup error:', err)
  process.exit(1)
})

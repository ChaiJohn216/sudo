import path from 'node:path'
import {
  DEFAULT_GOVERNANCE,
  computeGenesisHash,
  generateEd25519Keypair,
  type GenesisBlock,
} from '@ireport/core'
import { GitHubLedgerStore } from '../apps/server/src/ledger/github-store.js'
import { LocalGitLedgerStore } from '../apps/server/src/ledger/local-git-store.js'

function arg(name: string): string | undefined {
  const idx = process.argv.indexOf(`--${name}`)
  return idx >= 0 ? process.argv[idx + 1] : undefined
}

async function main() {
  const mode = arg('mode') ?? process.env.LEDGER_MODE ?? 'local-git'
  const maintainerId = Number(arg('maintainer-id') ?? process.env.MAINTAINER_GITHUB_ID ?? 0)
  const maintainerLogin = arg('maintainer-login') ?? process.env.MAINTAINER_GITHUB_LOGIN ?? ''
  const chainId = arg('chain-id') ?? 'ireport-mainnet-v1'

  const keypair = await generateEd25519Keypair()
  const owner = arg('owner') ?? process.env.GITHUB_LEDGER_OWNER ?? 'local'
  const repo = arg('repo') ?? process.env.GITHUB_LEDGER_REPO ?? 'ireport-ledger'
  const branch = arg('branch') ?? process.env.GITHUB_LEDGER_BRANCH ?? 'main'

  const genesis: GenesisBlock = {
    protocol_version: 1,
    chain_id: chainId,
    repo_hint: `${owner}/${repo}`,
    created_at: new Date().toISOString(),
    default_governance: { ...DEFAULT_GOVERNANCE },
    compliance_maintainers:
      maintainerId > 0 && maintainerLogin
        ? [
            {
              github_id: maintainerId,
              github_login: maintainerLogin,
              ed25519_public_key_hex: keypair.publicKeyHex,
            },
          ]
        : [],
  }

  if (mode === 'github') {
    const token = process.env.GITHUB_LEDGER_TOKEN
    if (!token) {
      throw new Error('GITHUB_LEDGER_TOKEN is required when --mode github')
    }
    const store = new GitHubLedgerStore({ owner, repo, branch, token })
    await store.initIfEmpty(genesis)
  } else {
    const dir = path.resolve(arg('dir') ?? process.env.LOCAL_LEDGER_DIR ?? '.local-ledger')
    const store = new LocalGitLedgerStore(dir, branch)
    await store.initIfEmpty(genesis)
  }

  const genesisHash = await computeGenesisHash(genesis)
  console.log('=== iReport Ledger Initialized ===')
  console.log(`Mode:         ${mode}`)
  console.log(`Repo hint:    ${genesis.repo_hint}`)
  console.log(`Genesis Hash: ${genesisHash}`)
  if (genesis.compliance_maintainers.length > 0) {
    console.log('\n[IMPORTANT] Save this offline Ed25519 compliance private key securely (NEVER deploy to Cloud Run!):')
    console.log(`COMPLIANCE_PRIVATE_KEY_PKCS8_B64=${keypair.privateKeyPkcs8Base64}`)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

import path from 'node:path'
import type { TombstoneReasonCode } from '@ireport/core'
import { executeComplianceTombstone } from '../apps/server/src/ledger/compliance-tool.js'
import { LocalGitLedgerStore } from '../apps/server/src/ledger/local-git-store.js'

const VALID_REASONS: ReadonlySet<string> = new Set([
  'legal_dmca',
  'pii_redaction',
  'github_tos_mandatory',
])

function arg(name: string): string | undefined {
  const idx = process.argv.indexOf(`--${name}`)
  return idx >= 0 ? process.argv[idx + 1] : undefined
}

async function main() {
  const ledgerDir = path.resolve(arg('dir') ?? process.env.LOCAL_LEDGER_DIR ?? '.local-ledger')
  const branch = arg('branch') ?? process.env.GITHUB_LEDGER_BRANCH ?? 'main'
  const targetSeq = Number(arg('seq'))
  const rawReason = arg('reason') ?? 'pii_redaction'
  const publicNote = arg('note')
  const fieldsRaw = arg('fields') ?? 'summary,body_md,evidence'
  const maintainerId = Number(arg('maintainer-id') ?? process.env.MAINTAINER_GITHUB_ID)
  const maintainerLogin = arg('maintainer-login') ?? process.env.MAINTAINER_GITHUB_LOGIN
  const privateKey = process.env.COMPLIANCE_PRIVATE_KEY_PKCS8_B64

  if (!VALID_REASONS.has(rawReason)) {
    console.error(
      `Invalid --reason "${rawReason}". Must be one of: pii_redaction | legal_dmca | github_tos_mandatory`,
    )
    process.exit(1)
  }

  if (!targetSeq || !publicNote || !maintainerId || !maintainerLogin || !privateKey) {
    console.error(
      'Usage: COMPLIANCE_PRIVATE_KEY_PKCS8_B64=... pnpm ledger:tombstone --dir <repo_dir> [--branch main] --seq <N> --reason <pii_redaction|legal_dmca|github_tos_mandatory> --note "<public reason>" --fields "summary,body_md,evidence" --maintainer-id <id> --maintainer-login <login>',
    )
    process.exit(1)
  }

  const store = new LocalGitLedgerStore(ledgerDir, branch)
  const committed = await executeComplianceTombstone({
    store,
    targetSeq,
    reasonCode: rawReason as TombstoneReasonCode,
    publicNote,
    redactedFields: fieldsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    maintainer: {
      github_id: maintainerId,
      github_login: maintainerLogin,
      avatar_url: `https://avatars.githubusercontent.com/u/${maintainerId}?v=4`,
      github_created_at: '2018-01-01T00:00:00Z',
      github_public_repos: 0,
      github_followers: 0,
    },
    privateKeyPkcs8Base64: privateKey,
  })

  console.log(
    `Committed compliance.tombstone #${committed.event.seq} (commit ${committed.commitSha.slice(0, 8)}). Push your local ledger git repo to origin to publish.`,
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

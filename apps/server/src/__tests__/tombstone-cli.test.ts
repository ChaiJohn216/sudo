import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_GOVERNANCE,
  eventFilePath,
  generateEd25519Keypair,
  reduceLedger,
  verifyLedgerChain,
  type ActorSnapshot,
  type GenesisBlock,
} from '@ireport/core'
import { executeComplianceTombstone } from '../ledger/compliance-tool.js'
import { LocalGitLedgerStore } from '../ledger/local-git-store.js'
import { LedgerService } from '../ledger/store.js'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

function makeActor(id: number, login: string): ActorSnapshot {
  return {
    github_id: id,
    github_login: login,
    avatar_url: `https://avatars.githubusercontent.com/u/${id}?v=4`,
    github_created_at: '2018-01-01T00:00:00.000Z',
    github_public_repos: 30,
    github_followers: 90,
  }
}

describe('Offline compliance tombstone execution on LocalGitLedgerStore', () => {
  it('replaces both single-event file and NDJSON chunk line with redacted stub and verifies VERIFIED_WITH_TOMBSTONES', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ireport-tombstone-test-'))
    tempDirs.push(dir)

    const keypair = await generateEd25519Keypair()
    const genesis: GenesisBlock = {
      protocol_version: 1,
      chain_id: 'ireport-tomb-test',
      repo_hint: 'test/ireport-ledger',
      created_at: '2026-12-29T00:00:00.000Z',
      default_governance: { ...DEFAULT_GOVERNANCE },
      compliance_maintainers: [
        {
          github_id: 9001,
          github_login: 'ops-maintainer',
          ed25519_public_key_hex: keypair.publicKeyHex,
        },
      ],
    }

    const store = new LocalGitLedgerStore(dir)
    const service = new LedgerService(store, { defaultGenesis: genesis })
    await service.init()

    const alice = makeActor(101, 'alice')
    const bob = makeActor(102, 'bob')
    const maintainer = makeActor(9001, 'ops-maintainer')

    await service.append(alice, 'report.created', (seq) => ({
      report_id: `rpt_${seq}`,
      subject: 'PIIIncident',
      category: 'security',
      title: 'Exposed API key and home address',
      summary: 'Contains personal address 123 Secret Street.',
      body_md: 'Accidental PII leak body content that must be scrubbed.',
      evidence: [{ label: 'Leaked doc', sha256: 'e'.repeat(64) }],
    }))
    await service.append(bob, 'vote.cast', () => ({
      report_id: 'rpt_1',
      stance: 'credible',
      reason: 'Confirmed leak.',
      attestation_refs: [],
    }))

    const committed = await executeComplianceTombstone({
      store,
      targetSeq: 1,
      reasonCode: 'pii_redaction',
      publicNote: 'Removed personal address per GitHub AUP while preserving audit hash.',
      redactedFields: ['summary', 'body_md', 'evidence'],
      maintainer,
      privateKeyPkcs8Base64: keypair.privateKeyPkcs8Base64,
    })

    expect(committed.event.seq).toBe(3)
    expect(committed.event.type).toBe('compliance.tombstone')

    // Confirm raw file & chunk on disk no longer contain PII
    const singleFile = fs.readFileSync(path.join(dir, eventFilePath(1)), 'utf8')
    const chunkFile = fs.readFileSync(path.join(dir, 'ledger/chunks/0000.ndjson'), 'utf8')
    expect(singleFile).not.toContain('123 Secret Street')
    expect(chunkFile).not.toContain('123 Secret Street')
    expect(singleFile).toContain('[REDACTED_FOR_COMPLIANCE]')

    // Reload and verify entire chain cryptographically
    await service.syncFromStore()
    const exported = service.exportLedger()
    const verified = await verifyLedgerChain(exported.genesis, exported.entries, exported.head)
    expect(verified.status).toBe('VERIFIED_WITH_TOMBSTONES')
    expect(verified.redactedSeqs).toEqual([1])

    const state = reduceLedger(exported.genesis, exported.entries)
    expect(state.reportsById['rpt_1'].status).toBe('redacted')
    expect(state.reportsById['rpt_1'].tombstone?.public_note).toContain('Removed personal address')
  })
})

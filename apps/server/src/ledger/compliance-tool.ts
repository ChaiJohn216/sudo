import {
  buildRedactedStub,
  computeRollingRoot,
  computeStubHash,
  createEventEnvelope,
  isRedactedStub,
  signTombstonePayload,
  type ActorSnapshot,
  type TombstoneReasonCode,
} from '@ireport/core'
import type { AppendCommitResult, LedgerStore } from './store.js'

export async function executeComplianceTombstone(params: {
  store: LedgerStore
  targetSeq: number
  reasonCode: TombstoneReasonCode
  publicNote: string
  redactedFields: string[]
  maintainer: ActorSnapshot
  privateKeyPkcs8Base64: string
}): Promise<AppendCommitResult> {
  if (!params.store.applyComplianceTombstone) {
    throw new Error('Selected LedgerStore does not support applyComplianceTombstone')
  }
  const loaded = await params.store.loadAll()
  const target = loaded.entries.find((e) => e.seq === params.targetSeq)
  if (!target) {
    throw new Error(`Target seq #${params.targetSeq} not found in ledger`)
  }
  if (isRedactedStub(target)) {
    throw new Error(`Target seq #${params.targetSeq} is already redacted`)
  }
  const authorized = loaded.genesis.compliance_maintainers.find(
    (m) => m.github_id === params.maintainer.github_id,
  )
  if (!authorized) {
    throw new Error(
      `Maintainer github_id=${params.maintainer.github_id} is not listed in genesis.json compliance_maintainers`,
    )
  }

  const nextSeq = loaded.head.latest_seq + 1
  const stub = buildRedactedStub(target, nextSeq, params.redactedFields)
  const stub_hash = await computeStubHash(stub)
  const signable = {
    target_seq: params.targetSeq,
    original_event_hash: target.event_hash,
    stub_hash,
    reason_code: params.reasonCode,
    public_note: params.publicNote,
    redacted_fields: stub.redacted_fields,
  }
  const maintainer_sig = await signTombstonePayload(signable, params.privateKeyPkcs8Base64)

  return params.store.applyComplianceTombstone({
    targetSeq: params.targetSeq,
    stub,
    tombstoneBuilder: async ({ nextSeq: seq, prevHash, rollingRoot }) => {
      const event = await createEventEnvelope({
        seq,
        prev_hash: prevHash,
        timestamp: new Date().toISOString(),
        type: 'compliance.tombstone',
        actor: params.maintainer,
        payload: {
          ...signable,
          maintainer_sig,
        },
      })
      const nextRollingRoot = await computeRollingRoot(rollingRoot, event.event_hash)
      return { event, nextRollingRoot }
    },
  })
}

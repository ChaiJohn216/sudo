import {
  canonicalizeJson,
  computeEventHash,
  computeGenesisHash,
  computeRollingRoot,
  sha256Hex,
} from './canonical.js'
import { verifyTombstoneSignature } from './crypto-ed25519.js'
import {
  REDACTED_PLACEHOLDER,
  REDACTABLE_FIELDS_BY_TYPE,
  isRedactedStub,
  type ChainVerificationResult,
  type ComplianceTombstonePayload,
  type GenesisBlock,
  type HeadPointer,
  type LedgerEntry,
  type LedgerEvent,
  type RedactedEventStub,
  type VerificationError,
} from './types.js'

export function buildRedactedStub(
  event: LedgerEvent,
  tombstoneSeq: number,
  redactedFields: string[],
): RedactedEventStub {
  if (event.type === 'compliance.tombstone') {
    throw new Error('Disallowed: cannot redact a compliance.tombstone event')
  }
  const allowed = REDACTABLE_FIELDS_BY_TYPE[event.type]
  const uniqueFields = Array.from(new Set(redactedFields.map((f) => f.trim()).filter(Boolean)))
  if (uniqueFields.length === 0) {
    throw new Error('Disallowed: redactedFields must contain at least one allowed field')
  }
  for (const field of uniqueFields) {
    if (!allowed.includes(field)) {
      throw new Error(
        `Disallowed field "${field}" for event type "${event.type}". Allowed fields: ${allowed.join(', ') || 'none'}`,
      )
    }
  }

  const clonedPayload = structuredClone(event.payload) as unknown as Record<string, unknown>
  for (const field of uniqueFields) {
    if (field in clonedPayload) {
      clonedPayload[field] = Array.isArray(clonedPayload[field]) ? [] : REDACTED_PLACEHOLDER
    }
  }

  return {
    v: event.v,
    seq: event.seq,
    prev_hash: event.prev_hash,
    timestamp: event.timestamp,
    type: event.type,
    actor: structuredClone(event.actor),
    payload: clonedPayload as unknown as LedgerEvent['payload'],
    redacted: true,
    original_event_hash: event.event_hash,
    tombstone_seq: tombstoneSeq,
    redacted_fields: uniqueFields,
  } as RedactedEventStub
}

export async function computeStubHash(stub: RedactedEventStub): Promise<string> {
  return sha256Hex(canonicalizeJson(stub))
}

async function verifyTombstoneAuthorization(
  genesis: GenesisBlock,
  tombstoneEvent: LedgerEvent & { type: 'compliance.tombstone' },
): Promise<{ ok: boolean; reason?: string }> {
  const candidates = genesis.compliance_maintainers.filter(
    (m) => m.github_id === tombstoneEvent.actor.github_id,
  )
  if (candidates.length === 0) {
    return {
      ok: false,
      reason: `Actor github_id=${tombstoneEvent.actor.github_id} is not an authorized compliance maintainer in genesis.json`,
    }
  }
  const p = tombstoneEvent.payload
  const signable = {
    target_seq: p.target_seq,
    original_event_hash: p.original_event_hash,
    stub_hash: p.stub_hash,
    reason_code: p.reason_code,
    public_note: p.public_note,
    redacted_fields: p.redacted_fields,
  }
  for (const maintainer of candidates) {
    const validSig = await verifyTombstoneSignature(
      signable,
      p.maintainer_sig,
      maintainer.ed25519_public_key_hex,
    )
    if (validSig) {
      return { ok: true }
    }
  }
  return {
    ok: false,
    reason: `Invalid Ed25519 maintainer signature on compliance.tombstone #${tombstoneEvent.seq}`,
  }
}

export async function verifyLedgerChain(
  genesis: GenesisBlock,
  entries: LedgerEntry[],
  expectedHead?: HeadPointer,
): Promise<ChainVerificationResult> {
  const genesisHash = await computeGenesisHash(genesis)
  const errors: VerificationError[] = []
  const redactedSeqs: number[] = []
  const verifiedTombstoneSeqs: number[] = []

  const entryBySeq = new Map<number, LedgerEntry>()
  for (const e of entries) entryBySeq.set(e.seq, e)

  // First pass: validate all compliance.tombstone events & bind each to its redacted target stub
  const validTombstonesBySeq = new Map<
    number,
    LedgerEvent & { type: 'compliance.tombstone'; payload: ComplianceTombstonePayload }
  >()
  const seenTargets = new Set<number>()

  for (const entry of entries) {
    if (!isRedactedStub(entry) && entry.type === 'compliance.tombstone') {
      const auth = await verifyTombstoneAuthorization(genesis, entry)
      if (!auth.ok) {
        errors.push({
          seq: entry.seq,
          code: 'UNAUTHORIZED_TOMBSTONE',
          message: auth.reason ?? `Unauthorized compliance.tombstone at seq ${entry.seq}`,
        })
        continue
      }
      const targetSeq = entry.payload.target_seq
      if (targetSeq < 1 || targetSeq >= entry.seq) {
        errors.push({
          seq: entry.seq,
          code: 'INVALID_COMPLIANCE_TOMBSTONE',
          message: `Tombstone #${entry.seq} has out-of-range target_seq=${targetSeq}`,
        })
        continue
      }
      if (seenTargets.has(targetSeq)) {
        errors.push({
          seq: entry.seq,
          code: 'INVALID_COMPLIANCE_TOMBSTONE',
          message: `Duplicate compliance.tombstone for target_seq=${targetSeq}`,
        })
        continue
      }
      const target = entryBySeq.get(targetSeq)
      if (!target || !isRedactedStub(target) || target.type === 'compliance.tombstone') {
        errors.push({
          seq: entry.seq,
          code: 'INVALID_COMPLIANCE_TOMBSTONE',
          message: `Dangling or invalid compliance.tombstone #${entry.seq}: target #${targetSeq} is not a valid redacted stub`,
        })
        continue
      }
      seenTargets.add(targetSeq)
      validTombstonesBySeq.set(entry.seq, entry)
    }
  }

  let expectedPrevHash = genesisHash
  let rollingRoot = genesisHash

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]
    const expectedSeq = i + 1

    if (entry.seq !== expectedSeq) {
      errors.push({
        seq: entry.seq,
        code: 'SEQ_DISCONTINUOUS',
        message: `Expected seq ${expectedSeq}, got ${entry.seq}`,
      })
    }

    if (entry.prev_hash !== expectedPrevHash) {
      errors.push({
        seq: entry.seq,
        code: 'PREV_HASH_MISMATCH',
        message: `Event #${entry.seq} prev_hash does not link to previous hash`,
      })
    }

    if (isRedactedStub(entry)) {
      const tombstone = validTombstonesBySeq.get(entry.tombstone_seq)
      if (!tombstone) {
        errors.push({
          seq: entry.seq,
          code: 'INVALID_COMPLIANCE_TOMBSTONE',
          message: `Redacted stub #${entry.seq} references missing or unauthorized tombstone #${entry.tombstone_seq}`,
        })
      } else {
        const computedStubHash = await computeStubHash(entry)
        const allowed = REDACTABLE_FIELDS_BY_TYPE[entry.type]
        const fieldsValid =
          entry.redacted_fields.length > 0 &&
          entry.redacted_fields.every((f) => allowed.includes(f)) &&
          canonicalizeJson(entry.redacted_fields) ===
            canonicalizeJson(tombstone.payload.redacted_fields)

        if (
          tombstone.seq <= entry.seq ||
          tombstone.payload.target_seq !== entry.seq ||
          tombstone.payload.original_event_hash !== entry.original_event_hash ||
          tombstone.payload.stub_hash !== computedStubHash ||
          !fieldsValid
        ) {
          errors.push({
            seq: entry.seq,
            code: 'INVALID_COMPLIANCE_TOMBSTONE',
            message: `Redacted stub #${entry.seq} failed cryptographic stub_hash or field check against tombstone #${entry.tombstone_seq}`,
          })
        } else {
          redactedSeqs.push(entry.seq)
          verifiedTombstoneSeqs.push(tombstone.seq)
        }
      }

      expectedPrevHash = entry.original_event_hash
      rollingRoot = await computeRollingRoot(rollingRoot, entry.original_event_hash)
    } else {
      const { event_hash, ...withoutHash } = entry
      const recomputed = await computeEventHash(withoutHash as Omit<LedgerEvent, 'event_hash'>)
      if (recomputed !== event_hash) {
        errors.push({
          seq: entry.seq,
          code: 'HASH_MISMATCH',
          message: `Event #${entry.seq} SHA-256 hash mismatch (possible tampering)`,
        })
      }
      expectedPrevHash = event_hash
      rollingRoot = await computeRollingRoot(rollingRoot, event_hash)
    }
  }

  if (expectedHead) {
    if (
      expectedHead.latest_seq !== entries.length ||
      expectedHead.latest_hash !== expectedPrevHash ||
      expectedHead.rolling_root !== rollingRoot
    ) {
      errors.push({
        code: 'HEAD_MISMATCH',
        message: `Head pointer mismatch: expected seq=${expectedHead.latest_seq} root=${expectedHead.rolling_root.slice(0, 12)}, computed seq=${entries.length} root=${rollingRoot.slice(0, 12)}`,
      })
    }
  }

  verifiedTombstoneSeqs.sort((a, b) => a - b)

  const status =
    errors.length > 0
      ? 'TAMPER_DETECTED'
      : redactedSeqs.length > 0
        ? 'VERIFIED_WITH_TOMBSTONES'
        : 'VERIFIED'

  return {
    status,
    genesisHash,
    latestSeq: entries.length,
    latestHash: expectedPrevHash,
    rollingRoot,
    verifiedCount: entries.length,
    redactedSeqs,
    verifiedTombstoneSeqs,
    errors,
  }
}

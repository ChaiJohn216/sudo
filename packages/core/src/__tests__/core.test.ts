import { describe, expect, it } from 'vitest'
import {
  DEFAULT_GOVERNANCE,
  UniformWeightPolicy,
  buildRedactedStub,
  canOpenDispute,
  canonicalizeJson,
  computeConfidence,
  computeEventHash,
  computeGenesisHash,
  computeRollingRoot,
  createEventEnvelope,
  generateEd25519Keypair,
  reduceLedger,
  signTombstonePayload,
  verifyLedgerChain,
  type ActorSnapshot,
  type GenesisBlock,
  type HeadPointer,
  type LedgerEntry,
  type LedgerEvent,
  type WeightPolicy,
} from '../index.js'

function makeActor(id: number, login: string): ActorSnapshot {
  return {
    github_id: id,
    github_login: login,
    avatar_url: `https://avatars.githubusercontent.com/u/${id}?v=4`,
    github_created_at: '2019-01-01T00:00:00.000Z',
    github_public_repos: 25,
    github_followers: 60,
  }
}

async function makeGenesis(maintainerKeyHex?: string): Promise<GenesisBlock> {
  return {
    protocol_version: 1,
    chain_id: 'ireport-test-v1',
    repo_hint: 'test-org/ireport-ledger',
    created_at: '2026-12-29T00:00:00.000Z',
    default_governance: { ...DEFAULT_GOVERNANCE },
    compliance_maintainers: maintainerKeyHex
      ? [{ github_id: 9001, github_login: 'maintainer', ed25519_public_key_hex: maintainerKeyHex }]
      : [],
  }
}

async function appendToChain(
  genesis: GenesisBlock,
  chain: LedgerEvent[],
  params: {
    actor: ActorSnapshot
    type: LedgerEvent['type']
    payload: LedgerEvent['payload']
    timestamp: string
  },
): Promise<{ event: LedgerEvent; head: HeadPointer }> {
  const genesisHash = await computeGenesisHash(genesis)
  const prevHash = chain.length === 0 ? genesisHash : chain[chain.length - 1].event_hash
  let rollingRoot = genesisHash
  for (const ev of chain) {
    rollingRoot = await computeRollingRoot(rollingRoot, ev.event_hash)
  }
  const event = await createEventEnvelope({
    seq: chain.length + 1,
    prev_hash: prevHash,
    timestamp: params.timestamp,
    type: params.type,
    actor: params.actor,
    payload: params.payload,
  })
  chain.push(event)
  rollingRoot = await computeRollingRoot(rollingRoot, event.event_hash)
  const head: HeadPointer = {
    latest_seq: event.seq,
    latest_hash: event.event_hash,
    rolling_root: rollingRoot,
    chunks: ['0000'],
    updated_at: params.timestamp,
  }
  return { event, head }
}

describe('@ireport/core — canonicalization & hash chain', () => {
  it('produces identical canonical JSON regardless of object key order', async () => {
    const a = canonicalizeJson({ z: 1, a: { d: 4, b: [3, { y: 2, x: 1 }] } })
    const b = canonicalizeJson({ a: { b: [3, { x: 1, y: 2 }], d: 4 }, z: 1 })
    expect(a).toBe(b)
    expect(a).toBe('{"a":{"b":[3,{"x":1,"y":2}],"d":4},"z":1}')
  })

  it('verifies a valid multi-event chain and detects payload tampering or broken linkage', async () => {
    const genesis = await makeGenesis()
    const chain: LedgerEvent[] = []
    const alice = makeActor(101, 'alice')
    const bob = makeActor(102, 'bob')

    await appendToChain(genesis, chain, {
      actor: alice,
      type: 'report.created',
      timestamp: '2026-12-29T01:00:00.000Z',
      payload: {
        report_id: 'rpt_1',
        subject: 'ShadyAPI',
        category: 'ai-service',
        title: 'Suspected silent model downgrade on paid tier',
        summary: 'Observed deterministic token latency and eval score drop over 48 hours.',
        body_md: 'Full benchmark logs attached in evidence section.',
        evidence: [{ label: 'Eval CSV hash', sha256: 'a'.repeat(64) }],
      },
    })
    const { head } = await appendToChain(genesis, chain, {
      actor: bob,
      type: 'vote.cast',
      timestamp: '2026-12-29T01:10:00.000Z',
      payload: {
        report_id: 'rpt_1',
        stance: 'credible',
        reason: 'Reproduced identical regression with my own key.',
        attestation_refs: [],
      },
    })

    const ok = await verifyLedgerChain(genesis, chain, head)
    expect(ok.status).toBe('VERIFIED')
    expect(ok.verifiedCount).toBe(2)
    expect(ok.rollingRoot).toBe(head.rolling_root)

    // Tamper with payload without recomputing hash
    const tampered = structuredClone(chain)
    ;(tampered[0].payload as { title: string }).title = 'Paid PR edited title'
    const badHash = await verifyLedgerChain(genesis, tampered, head)
    expect(badHash.status).toBe('TAMPER_DETECTED')
    expect(badHash.errors.some((e) => e.seq === 1)).toBe(true)

    // Tamper with head rolling_root
    const badHead = await verifyLedgerChain(genesis, chain, { ...head, rolling_root: 'f'.repeat(64) })
    expect(badHead.status).toBe('TAMPER_DETECTED')
  })

  it('verifies authorized dual-layer compliance tombstones and rejects spoofed or unauthorized ones', async () => {
    const keypair = await generateEd25519Keypair()
    const fakeKeypair = await generateEd25519Keypair()
    const genesis = await makeGenesis(keypair.publicKeyHex)
    const chain: LedgerEvent[] = []
    const alice = makeActor(101, 'alice')
    const bob = makeActor(102, 'bob')
    const maintainer = makeActor(9001, 'maintainer')

    const { event: reportEv } = await appendToChain(genesis, chain, {
      actor: alice,
      type: 'report.created',
      timestamp: '2026-12-29T01:00:00.000Z',
      payload: {
        report_id: 'rpt_1',
        subject: 'LeakCorp',
        category: 'security',
        title: 'Accidental PII included in report',
        summary: 'Contains personal phone number that must be redacted.',
        body_md: 'Phone: 13800000000 - accidental leak',
        evidence: [],
      },
    })
    const { event: voteEv } = await appendToChain(genesis, chain, {
      actor: bob,
      type: 'vote.cast',
      timestamp: '2026-12-29T01:05:00.000Z',
      payload: {
        report_id: 'rpt_1',
        stance: 'credible',
        reason: 'Contains private email leak@example.com',
        attestation_refs: [],
      },
    })

    // Authorized tombstone for seq=1 (report) and seq=2 (vote reason) with stub_hash binding
    const stub1 = buildRedactedStub(reportEv, 3, ['title', 'summary', 'body_md', 'evidence'])
    const stubHash1 = await computeEventHash(stub1 as unknown as Omit<LedgerEvent, 'event_hash'>)
    const signable1 = {
      target_seq: 1,
      original_event_hash: reportEv.event_hash,
      stub_hash: stubHash1,
      reason_code: 'pii_redaction' as const,
      public_note: 'Redacted accidental personal phone number per GitHub AUP.',
      redacted_fields: ['title', 'summary', 'body_md', 'evidence'],
    }
    const sig1 = await signTombstonePayload(signable1, keypair.privateKeyPkcs8Base64)
    const { event: tomb1 } = await appendToChain(genesis, chain, {
      actor: maintainer,
      type: 'compliance.tombstone',
      timestamp: '2026-12-29T02:00:00.000Z',
      payload: { ...signable1, maintainer_sig: sig1 },
    })

    const stub2 = buildRedactedStub(voteEv, 4, ['reason'])
    const stubHash2 = await computeEventHash(stub2 as unknown as Omit<LedgerEvent, 'event_hash'>)
    const signable2 = {
      target_seq: 2,
      original_event_hash: voteEv.event_hash,
      stub_hash: stubHash2,
      reason_code: 'pii_redaction' as const,
      public_note: 'Redacted personal email in vote reason.',
      redacted_fields: ['reason'],
    }
    const sig2 = await signTombstonePayload(signable2, keypair.privateKeyPkcs8Base64)
    const { event: tomb2, head } = await appendToChain(genesis, chain, {
      actor: maintainer,
      type: 'compliance.tombstone',
      timestamp: '2026-12-29T02:05:00.000Z',
      payload: { ...signable2, maintainer_sig: sig2 },
    })

    const entries: LedgerEntry[] = [stub1, stub2, tomb1, tomb2]

    const verified = await verifyLedgerChain(genesis, entries, head)
    expect(verified.status).toBe('VERIFIED_WITH_TOMBSTONES')
    expect(verified.redactedSeqs).toEqual([1, 2])
    expect(verified.verifiedTombstoneSeqs).toEqual([3, 4])

    const state = reduceLedger(genesis, entries, {
      verifiedTombstoneSeqs: new Set(verified.verifiedTombstoneSeqs),
    })
    const rpt = state.reportsById['rpt_1']
    expect(rpt.status).toBe('redacted')
    expect(rpt.tombstone?.public_note).toContain('Redacted')
    // Vote stance and weight remain intact even when vote reason is redacted
    expect(rpt.confidence.credibleWeight).toBe(1)
    expect(rpt.votesByUser[102].reason).toBe('[REDACTED_FOR_COMPLIANCE]')

    // Tampering with unredacted stance inside redacted vote stub MUST be caught via stub_hash!
    const alteredStubEntries = structuredClone(entries)
    ;(alteredStubEntries[1].payload as { stance: string }).stance = 'disputed'
    const alteredCheck = await verifyLedgerChain(genesis, alteredStubEntries, head)
    expect(alteredCheck.status).toBe('TAMPER_DETECTED')

    // Disallowed field redaction (e.g. redacting vote stance) MUST throw
    expect(() => buildRedactedStub(voteEv, 5, ['stance'])).toThrow(/disallowed|不允许/i)

    // Spoofed signature MUST trigger TAMPER_DETECTED and MUST NOT redact report in reduceLedger
    const badSig = await signTombstonePayload(signable1, fakeKeypair.privateKeyPkcs8Base64)
    const spoofedEntries = structuredClone(entries)
    const spoofedTomb = spoofedEntries[2] as LedgerEvent
    ;(spoofedTomb.payload as { maintainer_sig: string }).maintainer_sig = badSig
    spoofedTomb.event_hash = await computeEventHash({
      v: spoofedTomb.v,
      seq: spoofedTomb.seq,
      prev_hash: spoofedTomb.prev_hash,
      timestamp: spoofedTomb.timestamp,
      type: spoofedTomb.type,
      actor: spoofedTomb.actor,
      payload: spoofedTomb.payload,
    })
    const spoofCheck = await verifyLedgerChain(genesis, spoofedEntries)
    expect(spoofCheck.status).toBe('TAMPER_DETECTED')
    expect(spoofCheck.verifiedTombstoneSeqs).not.toContain(3)

    const unverifiedReduced = reduceLedger(genesis, [reportEv, spoofedTomb], {
      verifiedTombstoneSeqs: new Set(spoofCheck.verifiedTombstoneSeqs),
    })
    expect(unverifiedReduced.reportsById['rpt_1'].status).not.toBe('redacted')
  })
})

describe('@ireport/core — confidence & dynamic reversible dispute governance', () => {
  it('computes Bayesian prior-damped confidence and tracks vote flips transparently', async () => {
    expect(computeConfidence({ credibleWeight: 0, uncertainWeight: 0, disputedWeight: 0 }, DEFAULT_GOVERNANCE)).toMatchObject({
      score: 0.5,
      totalWeight: 0,
      status: 'unverified',
    })
    expect(computeConfidence({ credibleWeight: 1, uncertainWeight: 0, disputedWeight: 0 }, DEFAULT_GOVERNANCE)).toMatchObject({
      score: 0.625,
      status: 'unverified',
    })
    expect(computeConfidence({ credibleWeight: 3, uncertainWeight: 0, disputedWeight: 0 }, DEFAULT_GOVERNANCE)).toMatchObject({
      score: 0.75,
      status: 'high_confidence',
    })
    expect(computeConfidence({ credibleWeight: 5, uncertainWeight: 0, disputedWeight: 5 }, DEFAULT_GOVERNANCE)).toMatchObject({
      score: 0.5,
      status: 'contested',
    })

    const genesis = await makeGenesis()
    const chain: LedgerEvent[] = []
    const alice = makeActor(1, 'alice')
    const bob = makeActor(2, 'bob')

    await appendToChain(genesis, chain, {
      actor: alice,
      type: 'report.created',
      timestamp: '2026-12-29T01:00:00.000Z',
      payload: {
        report_id: 'rpt_1',
        subject: 'CloudCo',
        category: 'cloud-saas',
        title: 'Silent billing overcharge after tier migration',
        summary: 'Billing spiked 3x without notice.',
        body_md: 'Details and invoice hashes.',
        evidence: [],
      },
    })
    await appendToChain(genesis, chain, {
      actor: bob,
      type: 'vote.cast',
      timestamp: '2026-12-29T01:05:00.000Z',
      payload: { report_id: 'rpt_1', stance: 'disputed', reason: 'Initially doubted', attestation_refs: [] },
    })
    await appendToChain(genesis, chain, {
      actor: bob,
      type: 'vote.cast',
      timestamp: '2026-12-29T01:15:00.000Z',
      payload: { report_id: 'rpt_1', stance: 'credible', reason: 'Verified on my bill too', attestation_refs: [] },
    })

    const state = reduceLedger(genesis, chain, { weightPolicy: UniformWeightPolicy })
    const rpt = state.reportsById['rpt_1']
    expect(rpt.confidence.credibleWeight).toBe(1)
    expect(rpt.confidence.disputedWeight).toBe(0)
    expect(rpt.voteHistory).toHaveLength(2)
  })

  it('collapses at >=75% sustain (weight>=5), reverses automatically on new reject votes or weight shift, and enforces 30-day rejected cooldown', async () => {
    const genesis = await makeGenesis()
    const chain: LedgerEvent[] = []
    const author = makeActor(10, 'author')
    const voters = [11, 12, 13, 14, 15, 16, 17].map((id) => makeActor(id, `dev${id}`))

    await appendToChain(genesis, chain, {
      actor: author,
      type: 'report.created',
      timestamp: '2026-12-01T00:00:00.000Z',
      payload: {
        report_id: 'rpt_1',
        subject: 'VendorX',
        category: 'open-source',
        title: 'Closed-source license switch without changelog',
        summary: 'Package changed MIT to BSL silently in minor release.',
        body_md: 'See commit diff.',
        evidence: [],
      },
    })
    await appendToChain(genesis, chain, {
      actor: voters[0],
      type: 'dispute.opened',
      timestamp: '2026-12-01T01:00:00.000Z',
      payload: {
        dispute_id: 'dsp_2',
        report_id: 'rpt_1',
        reason_code: 'fabricated_evidence',
        detail: 'Claiming commit hash does not exist.',
      },
    })

    // 4 sustain + 1 reject => total 5.0, sustain 80% >= 75% => collapsed
    for (let i = 0; i < 4; i++) {
      await appendToChain(genesis, chain, {
        actor: voters[i],
        type: 'dispute.voted',
        timestamp: `2026-12-01T02:0${i}:00.000Z`,
        payload: { dispute_id: 'dsp_2', decision: 'sustain', reason: 'Agree collapse' },
      })
    }
    await appendToChain(genesis, chain, {
      actor: voters[4],
      type: 'dispute.voted',
      timestamp: '2026-12-01T02:05:00.000Z',
      payload: { dispute_id: 'dsp_2', decision: 'reject', reason: 'Evidence is real' },
    })

    const collapsedState = reduceLedger(genesis, chain, { asOf: '2026-12-01T03:00:00.000Z' })
    expect(collapsedState.reportsById['rpt_1'].status).toBe('collapsed')
    expect(collapsedState.disputesById['dsp_2'].status).toBe('sustained')

    // Even with a custom v2 weight policy that gives voter[4] higher weight (e.g., AI-verified geek), it un-collapses!
    const v2MockPolicy: WeightPolicy = {
      id: 'v2-test-ai',
      label: 'Mock AI Weight',
      description: 'Test AI-verified weight policy',
      computeWeight(ctx) {
        const w = ctx.actor.github_id === 15 ? 5.0 : 1.0
        return { weight: w, breakdown: { base: 1.0, ai: w - 1.0 } }
      },
    }
    const v2Rehabilitated = reduceLedger(genesis, chain, { weightPolicy: v2MockPolicy, asOf: '2026-12-01T03:00:00.000Z' })
    expect(v2Rehabilitated.reportsById['rpt_1'].status).not.toBe('collapsed')
    expect(v2Rehabilitated.disputesById['dsp_2'].status).toBe('rejected')

    // Under uniform policy, adding 4 more reject votes (4 sustain vs 5 reject -> 55.6% reject > 50%) un-collapses & rejects!
    await appendToChain(genesis, chain, {
      actor: voters[5],
      type: 'dispute.voted',
      timestamp: '2026-12-01T04:00:00.000Z',
      payload: { dispute_id: 'dsp_2', decision: 'reject', reason: 'Verified' },
    })
    const activeAgain = reduceLedger(genesis, chain, { asOf: '2026-12-01T04:01:00.000Z' })
    expect(activeAgain.reportsById['rpt_1'].status).not.toBe('collapsed')
    expect(activeAgain.disputesById['dsp_2'].status).toBe('active')

    // Add 3 more rejects (author + voter[6] + voter[3] flips) => 3 sustain vs 4 reject => rejected!
    await appendToChain(genesis, chain, {
      actor: voters[6],
      type: 'dispute.voted',
      timestamp: '2026-12-01T04:05:00.000Z',
      payload: { dispute_id: 'dsp_2', decision: 'reject' },
    })
    await appendToChain(genesis, chain, {
      actor: author,
      type: 'dispute.voted',
      timestamp: '2026-12-01T04:10:00.000Z',
      payload: { dispute_id: 'dsp_2', decision: 'reject' },
    })
    await appendToChain(genesis, chain, {
      actor: voters[3],
      type: 'dispute.voted',
      timestamp: '2026-12-01T04:15:00.000Z',
      payload: { dispute_id: 'dsp_2', decision: 'reject', reason: 'Saw proof, flipping to reject' },
    })

    const rejectedState = reduceLedger(genesis, chain, { asOf: '2026-12-10T00:00:00.000Z' })
    expect(rejectedState.disputesById['dsp_2'].status).toBe('rejected')
    expect(rejectedState.disputesById['dsp_2'].rejectedAt).toBe('2026-12-01T04:15:00.000Z')

    // Subsequent vote on day 29 while ALREADY rejected MUST NOT extend rejectedAt cooldown!
    await appendToChain(genesis, chain, {
      actor: makeActor(99, 'late-voter'),
      type: 'dispute.voted',
      timestamp: '2026-12-29T00:00:00.000Z',
      payload: { dispute_id: 'dsp_2', decision: 'reject', reason: 'Late vote while already rejected' },
    })
    const afterLateVoteState = reduceLedger(genesis, chain, { asOf: '2027-01-05T00:00:00.000Z' })
    expect(afterLateVoteState.disputesById['dsp_2'].rejectedAt).toBe('2026-12-01T04:15:00.000Z')

    // Same reason within 30 days MUST be blocked
    const blocked = canOpenDispute(afterLateVoteState, 'rpt_1', 'fabricated_evidence', '2026-12-20T00:00:00.000Z')
    expect(blocked.allowed).toBe(false)
    expect(blocked.cooldownEndsAt).toBeDefined()

    // Different reason immediately allowed
    const diffReason = canOpenDispute(afterLateVoteState, 'rpt_1', 'spam_ad', '2026-12-20T00:00:00.000Z')
    expect(diffReason.allowed).toBe(true)

    // Same reason after 30 days from original rejection (NOT extended by day 29 vote!) allowed
    const afterCooldown = canOpenDispute(afterLateVoteState, 'rpt_1', 'fabricated_evidence', '2027-01-02T00:00:00.000Z')
    expect(afterCooldown.allowed).toBe(true)
  })
})

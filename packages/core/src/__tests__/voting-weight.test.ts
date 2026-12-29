import { describe, expect, it } from 'vitest'
import {
  DEFAULT_GOVERNANCE,
  REDACTABLE_FIELDS_BY_TYPE,
  ReputationWeightPolicy,
  UniformWeightPolicy,
  articleVotedPayloadSchema,
  buildRedactedStub,
  computeEventHash,
  computeGenesisHash,
  computeRollingRoot,
  createEventEnvelope,
  extractSentences,
  formatVoteWeight,
  generateEd25519Keypair,
  getSentence,
  getWeightPolicy,
  reduceLedger,
  signTombstonePayload,
  verifyLedgerChain,
  voteArticleSchema,
  type ActorSnapshot,
  type EventPayloadMap,
  type GenesisBlock,
  type HeadPointer,
  type IdentityAttestation,
  type LedgerEntry,
  type LedgerEvent,
  type LedgerEventType,
} from '../index.js'

function makeActor(
  id: number,
  login: string,
  overrides: Partial<ActorSnapshot> = {},
): ActorSnapshot {
  return {
    github_id: id,
    github_login: login,
    avatar_url: `https://avatars.githubusercontent.com/u/${id}?v=4`,
    github_created_at: '2026-12-29T00:00:00.000Z',
    github_public_repos: 0,
    github_followers: 0,
    ...overrides,
  }
}

function makeGenesis(maintainerKeyHex?: string): GenesisBlock {
  return {
    protocol_version: 1,
    chain_id: 'ireport-sudo-v21-test',
    repo_hint: 'test-org/ireport-ledger',
    created_at: '2026-12-29T00:00:00.000Z',
    default_governance: { ...DEFAULT_GOVERNANCE },
    compliance_maintainers: maintainerKeyHex
      ? [{ github_id: 9001, github_login: 'maintainer', ed25519_public_key_hex: maintainerKeyHex }]
      : [],
  }
}

async function append<T extends LedgerEventType>(
  genesis: GenesisBlock,
  chain: LedgerEvent[],
  params: {
    actor: ActorSnapshot
    type: T
    payload: EventPayloadMap[T]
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

function makeAttestation(
  uid: number,
  provider: IdentityAttestation['provider'],
  expiresAt: string,
  seq = 1,
): IdentityAttestation {
  return {
    seq,
    event_hash: 'a'.repeat(64),
    timestamp: '2026-01-01T00:00:00.000Z',
    actor_github_id: uid,
    provider,
    tier: 'pro',
    proof_commitment: 'b'.repeat(64),
    expires_at: expiresAt,
  }
}

describe('@ireport/core — v2-reputation weight policy & formatVoteWeight', () => {
  it('registers v2-reputation alongside v1-uniform and resolves via getWeightPolicy', () => {
    expect(ReputationWeightPolicy.id).toBe('v2-reputation')
    expect(ReputationWeightPolicy.label).toBe('v2 声誉加权')
    expect(getWeightPolicy('v2-reputation')).toBe(ReputationWeightPolicy)
    expect(getWeightPolicy('v1-uniform')).toBe(UniformWeightPolicy)
    expect(getWeightPolicy()).toBe(UniformWeightPolicy)
  })

  it('computes v2-reputation weight deterministically with age, repos, followers, deduplicated unexpired AI attestations, NaN safety, and 6.0 cap', () => {
    const now = '2026-12-29T00:00:00.000Z'

    // Fresh account with 0 repos/followers/attestations -> exact 1.0
    const rookie = makeActor(1, 'rookie', {
      github_created_at: now,
      github_public_repos: 0,
      github_followers: 0,
    })
    expect(
      ReputationWeightPolicy.computeWeight({
        actor: rookie,
        attestations: [],
        targetId: 'art_1',
        voteTimestamp: now,
      }),
    ).toEqual({
      weight: 1,
      breakdown: {
        base: 1,
        account_age: 0,
        open_source: 0,
        followers: 0,
        ai_attestations: 0,
      },
    })

    // 2.5 years (~913.125 days), 99 repos (log10(100)/4 = 0.5), 9 followers (log10(10)/4 = 0.25)
    // + 1 valid openai_codex + 1 duplicate openai_codex + 1 expired google_gemini + 1 boundary-exact anthropic_claude + 1 github_profile
    const twoAndHalfYearsAgo = new Date(Date.parse(now) - 2.5 * 365.25 * 86_400_000).toISOString()
    const midDev = makeActor(2, 'middev', {
      github_created_at: twoAndHalfYearsAgo,
      github_public_repos: 99,
      github_followers: 9,
    })
    const midRes = ReputationWeightPolicy.computeWeight({
      actor: midDev,
      attestations: [
        makeAttestation(2, 'openai_codex', '2027-01-01T00:00:00.000Z', 1),
        makeAttestation(2, 'openai_codex', '2027-06-01T00:00:00.000Z', 2), // duplicate provider
        makeAttestation(2, 'google_gemini', '2026-12-01T00:00:00.000Z', 3), // expired
        makeAttestation(2, 'anthropic_claude', now, 4), // equal to voteTimestamp -> NOT strictly later
        makeAttestation(2, 'github_profile', '2028-01-01T00:00:00.000Z', 5), // non-AI provider
      ],
      targetId: 'art_1',
      voteTimestamp: now,
    })
    expect(midRes).toEqual({
      weight: 3.25,
      breakdown: {
        base: 1,
        account_age: 0.5,
        open_source: 0.5,
        followers: 0.25,
        ai_attestations: 1,
      },
    })

    // Veteran + huge repos/followers + all 3 AI providers -> capped at 6.0
    const veteran = makeActor(3, 'veteran', {
      github_created_at: '2010-01-01T00:00:00.000Z',
      github_public_repos: 50000,
      github_followers: 100000,
    })
    const vetRes = ReputationWeightPolicy.computeWeight({
      actor: veteran,
      attestations: [
        makeAttestation(3, 'openai_codex', '2027-01-01T00:00:00.000Z', 1),
        makeAttestation(3, 'google_gemini', '2027-01-01T00:00:00.000Z', 2),
        makeAttestation(3, 'anthropic_claude', '2027-01-01T00:00:00.000Z', 3),
      ],
      reportId: 'rpt_legacy',
      voteTimestamp: now,
    })
    expect(vetRes).toEqual({
      weight: 6,
      breakdown: {
        base: 1,
        account_age: 1,
        open_source: 0.5,
        followers: 0.5,
        ai_attestations: 3,
      },
    })

    // NaN dates and negative counts never produce NaN
    const badDates = makeActor(4, 'baddates', {
      github_created_at: 'not-a-date',
      github_public_repos: -10,
      github_followers: -5,
    })
    expect(
      ReputationWeightPolicy.computeWeight({
        actor: badDates,
        attestations: [makeAttestation(4, 'openai_codex', '2027-01-01T00:00:00.000Z')],
        targetId: 'art_1',
        voteTimestamp: 'also-invalid',
      }),
    ).toEqual({
      weight: 1,
      breakdown: {
        base: 1,
        account_age: 0,
        open_source: 0,
        followers: 0,
        ai_attestations: 0,
      },
    })
  })

  it('formats vote weights cleanly across all ranges', () => {
    expect(formatVoteWeight(0)).toBe('0')
    expect(formatVoteWeight(-0)).toBe('0')
    expect(formatVoteWeight(0.001)).toBe('0')
    expect(formatVoteWeight(-0.04)).toBe('0')
    expect(formatVoteWeight(Number.NaN)).toBe('0')
    expect(formatVoteWeight(Number.POSITIVE_INFINITY)).toBe('0')

    expect(formatVoteWeight(1)).toBe('1')
    expect(formatVoteWeight(2.5)).toBe('2.5')
    expect(formatVoteWeight(3.0)).toBe('3')
    expect(formatVoteWeight(2.56)).toBe('2.6')
    expect(formatVoteWeight(-2.5)).toBe('-2.5')
    expect(formatVoteWeight(99.9)).toBe('99.9')

    expect(formatVoteWeight(100)).toBe('100')
    expect(formatVoteWeight(127.6)).toBe('128')
    expect(formatVoteWeight(999.4)).toBe('999')
    expect(formatVoteWeight(-128.2)).toBe('-128')

    expect(formatVoteWeight(1000)).toBe('1k')
    expect(formatVoteWeight(1200)).toBe('1.2k')
    expect(formatVoteWeight(1250)).toBe('1.3k')
    expect(formatVoteWeight(15000)).toBe('15k')
    expect(formatVoteWeight(-1200)).toBe('-1.2k')
  })

  it('validates article.voted Zod schemas', () => {
    expect(voteArticleSchema.safeParse({ stance: 'up' }).success).toBe(true)
    expect(voteArticleSchema.safeParse({ stance: 'down' }).success).toBe(true)
    expect(voteArticleSchema.safeParse({ stance: 'none' }).success).toBe(true)
    expect(voteArticleSchema.safeParse({ stance: 'agree' }).success).toBe(false)

    expect(
      articleVotedPayloadSchema.safeParse({ article_id: 'art_1', stance: 'up' }).success,
    ).toBe(true)
    expect(
      articleVotedPayloadSchema.safeParse({ article_id: '', stance: 'up' }).success,
    ).toBe(false)
    expect(
      articleVotedPayloadSchema.safeParse({ article_id: 'art_1', stance: 'invalid' }).success,
    ).toBe(false)
  })
})

describe('@ireport/core — article.voted & weighted sentence aggregates reducer', () => {
  it('reduces article.voted (add, flip, withdraw, ignore self-vote, ignore after tombstone, forks do not inherit) and verifies chain', async () => {
    const keypair = await generateEd25519Keypair()
    const genesis = makeGenesis(keypair.publicKeyHex)
    const chain: LedgerEvent[] = []
    const now = '2026-12-29T01:00:00.000Z'

    const author = makeActor(10, 'author', {
      github_created_at: '2018-01-01T00:00:00.000Z',
      github_public_repos: 99,
      github_followers: 99,
    })
    // rookie weight = 1.0
    const rookie = makeActor(11, 'rookie', {
      github_created_at: now,
      github_public_repos: 0,
      github_followers: 0,
    })
    // veteran with 2 AI attestations -> 1 + 1 + 0.5 + 0.5 + 2 = 5.0
    const veteran = makeActor(12, 'veteran', {
      github_created_at: '2015-01-01T00:00:00.000Z',
      github_public_repos: 99,
      github_followers: 99,
    })
    const maintainer = makeActor(9001, 'maintainer')

    // seq 1-2: AI attestations for veteran
    await append(genesis, chain, {
      actor: veteran,
      type: 'identity.attested',
      timestamp: '2026-12-29T00:10:00.000Z',
      payload: {
        provider: 'openai_codex',
        tier: 'pro',
        proof_commitment: 'c'.repeat(64),
        expires_at: '2027-12-29T00:00:00.000Z',
      },
    })
    await append(genesis, chain, {
      actor: veteran,
      type: 'identity.attested',
      timestamp: '2026-12-29T00:11:00.000Z',
      payload: {
        provider: 'anthropic_claude',
        tier: 'max',
        proof_commitment: 'd'.repeat(64),
        expires_at: '2027-12-29T00:00:00.000Z',
      },
    })

    // seq 3: create art_3
    const { event: artEv } = await append(genesis, chain, {
      actor: author,
      type: 'article.created',
      timestamp: now,
      payload: {
        article_id: 'art_3',
        title: '加权投票测试文章',
        summary: '验证声誉加权',
        body_md: '第一句测试正文内容。第二句也很关键。',
        tags: ['governance'],
      },
    })

    // seq 4: author tries to self-vote -> MUST be ignored!
    const { event: selfVoteEv } = await append(genesis, chain, {
      actor: author,
      type: 'article.voted',
      timestamp: '2026-12-29T01:01:00.000Z',
      payload: { article_id: 'art_3', stance: 'up' },
    })

    // Verify REDACTABLE_FIELDS_BY_TYPE['article.voted'] is []
    expect(REDACTABLE_FIELDS_BY_TYPE['article.voted']).toEqual([])
    expect(() => buildRedactedStub(selfVoteEv, 99, ['stance'])).toThrow(/Disallowed/)

    // seq 5: veteran upvotes (+5.0)
    await append(genesis, chain, {
      actor: veteran,
      type: 'article.voted',
      timestamp: '2026-12-29T01:02:00.000Z',
      payload: { article_id: 'art_3', stance: 'up' },
    })

    // seq 6: rookie downvotes (-1.0)
    await append(genesis, chain, {
      actor: rookie,
      type: 'article.voted',
      timestamp: '2026-12-29T01:03:00.000Z',
      payload: { article_id: 'art_3', stance: 'down' },
    })

    const state1 = reduceLedger(genesis, chain, { weightPolicy: ReputationWeightPolicy })
    const art1 = state1.articlesById['art_3']
    expect(art1.votesByUser[10]).toBeUndefined() // self-vote ignored
    expect(art1.vote_up_weight).toBe(5)
    expect(art1.vote_down_weight).toBe(1)
    expect(art1.vote_up_count).toBe(1)
    expect(art1.vote_down_count).toBe(1)
    expect(art1.vote_score).toBe(4)

    // seq 7: veteran flips from up -> down (now up=0, down=6, score=-6)
    await append(genesis, chain, {
      actor: veteran,
      type: 'article.voted',
      timestamp: '2026-12-29T01:04:00.000Z',
      payload: { article_id: 'art_3', stance: 'down' },
    })
    const state2 = reduceLedger(genesis, chain, { weightPolicy: ReputationWeightPolicy })
    expect(state2.articlesById['art_3']).toMatchObject({
      vote_up_weight: 0,
      vote_down_weight: 6,
      vote_up_count: 0,
      vote_down_count: 2,
      vote_score: -6,
    })

    // seq 8: rookie withdraws vote (stance: 'none') -> only veteran down=5 remains
    await append(genesis, chain, {
      actor: rookie,
      type: 'article.voted',
      timestamp: '2026-12-29T01:05:00.000Z',
      payload: { article_id: 'art_3', stance: 'none' },
    })
    const state3 = reduceLedger(genesis, chain, { weightPolicy: ReputationWeightPolicy })
    expect(state3.articlesById['art_3'].votesByUser[11]).toBeUndefined()
    expect(state3.articlesById['art_3']).toMatchObject({
      vote_up_weight: 0,
      vote_down_weight: 5,
      vote_up_count: 0,
      vote_down_count: 1,
      vote_score: -5,
    })

    // seq 9: fork art_3 -> fork MUST NOT inherit votes!
    await append(genesis, chain, {
      actor: rookie,
      type: 'article.created',
      timestamp: '2026-12-29T01:06:00.000Z',
      payload: {
        article_id: 'art_9',
        title: 'Forked article',
        summary: 'Fork summary',
        body_md: '第一句测试正文内容。第二句也很关键。补充段落。',
        tags: ['governance'],
        forked_from: { article_id: 'art_3', revision_seq: 3 },
      },
    })
    const stateFork = reduceLedger(genesis, chain, { weightPolicy: ReputationWeightPolicy })
    expect(stateFork.articlesById['art_9']).toMatchObject({
      votesByUser: {},
      vote_up_weight: 0,
      vote_down_weight: 0,
      vote_up_count: 0,
      vote_down_count: 0,
      vote_score: 0,
    })

    // Verify full chain before tombstone
    const preTombCheck = await verifyLedgerChain(genesis, chain)
    expect(preTombCheck.status).toBe('VERIFIED')

    // seq 10: tombstone for art_3 (seq 3), then seq 11: rookie votes on redacted art_3 -> MUST be ignored!
    const stubArt = buildRedactedStub(artEv, 10, ['title', 'summary', 'body_md', 'tags'])
    const stubHash = await computeEventHash(stubArt as unknown as Omit<LedgerEvent, 'event_hash'>)
    const signable = {
      target_seq: 3,
      original_event_hash: artEv.event_hash,
      stub_hash: stubHash,
      reason_code: 'legal_dmca' as const,
      public_note: 'Redacted article 3.',
      redacted_fields: ['title', 'summary', 'body_md', 'tags'],
    }
    const sig = await signTombstonePayload(signable, keypair.privateKeyPkcs8Base64)
    const { event: tombEv } = await append(genesis, chain, {
      actor: maintainer,
      type: 'compliance.tombstone',
      timestamp: '2026-12-29T02:00:00.000Z',
      payload: { ...signable, maintainer_sig: sig },
    })
    const { event: postTombVote, head: finalHead } = await append(genesis, chain, {
      actor: rookie,
      type: 'article.voted',
      timestamp: '2026-12-29T02:05:00.000Z',
      payload: { article_id: 'art_3', stance: 'up' },
    })

    const entriesWithStub: LedgerEntry[] = chain.map((ev) => (ev.seq === 3 ? stubArt : ev))
    const verified = await verifyLedgerChain(genesis, entriesWithStub, finalHead)
    expect(verified.status).toBe('VERIFIED_WITH_TOMBSTONES')
    expect(verified.verifiedTombstoneSeqs).toEqual([10])

    const stateAfterTomb = reduceLedger(genesis, entriesWithStub, {
      weightPolicy: ReputationWeightPolicy,
      verifiedTombstoneSeqs: new Set(verified.verifiedTombstoneSeqs),
    })
    expect(tombEv.seq).toBe(10)
    expect(postTombVote.seq).toBe(11)
    // Post-tombstone upvote by rookie MUST be ignored
    expect(stateAfterTomb.articlesById['art_3'].votesByUser[11]).toBeUndefined()
    expect(stateAfterTomb.articlesById['art_3'].vote_up_count).toBe(0)
    expect(stateAfterTomb.articlesById['art_3'].vote_up_weight).toBe(0)
  })

  it('computes weighted SentenceAggregate and preserves weights across cross-revision re-anchoring', async () => {
    const genesis = makeGenesis()
    const chain: LedgerEvent[] = []
    const now = '2026-12-29T01:00:00.000Z'

    const author = makeActor(20, 'author')
    // veteran: 5+ yrs (1.0) + 99 repos (0.5) + 99 followers (0.5) + 1 AI (1.0) + base (1.0) = 4.0
    const veteran = makeActor(21, 'veteran', {
      github_created_at: '2015-01-01T00:00:00.000Z',
      github_public_repos: 99,
      github_followers: 99,
    })
    // rookie: base 1.0 only
    const rookie = makeActor(22, 'rookie', {
      github_created_at: now,
      github_public_repos: 0,
      github_followers: 0,
    })

    await append(genesis, chain, {
      actor: veteran,
      type: 'identity.attested',
      timestamp: '2026-12-29T00:30:00.000Z',
      payload: {
        provider: 'google_gemini',
        tier: 'pro',
        proof_commitment: 'e'.repeat(64),
        expires_at: '2027-12-29T00:00:00.000Z',
      },
    })

    const v1Body = '# 标题\n\n核心论点在这里。次要补充。'
    const v2Body = '# 标题\n\n先加一段背景说明。再加一句铺垫。\n\n核心论点在这里。次要补充。'

    // seq 2: article.created
    await append(genesis, chain, {
      actor: author,
      type: 'article.created',
      timestamp: now,
      payload: {
        article_id: 'art_2',
        title: '标题',
        summary: '摘要',
        body_md: v1Body,
        tags: ['test'],
      },
    })

    const v1Target = getSentence(v1Body, 1)!
    expect(v1Target.text).toBe('核心论点在这里。')

    // seq 3: veteran agrees on rev 2 (weight = 4.0)
    await append(genesis, chain, {
      actor: veteran,
      type: 'sentence.annotated',
      timestamp: '2026-12-29T01:05:00.000Z',
      payload: {
        annotation_id: 'ann_3',
        article_id: 'art_2',
        revision_seq: 2,
        sentence_index: v1Target.index,
        sentence_hash: v1Target.hash,
        sentence_text: v1Target.text,
        stance: 'agree',
        reason: '经验验证成立',
      },
    })

    // seq 4: author revises article, shifting "核心论点在这里。" from index 1 -> index 3
    await append(genesis, chain, {
      actor: author,
      type: 'article.revised',
      timestamp: '2026-12-29T01:10:00.000Z',
      payload: {
        article_id: 'art_2',
        body_md: v2Body,
        message: '补充背景',
      },
    })

    const v2Target = extractSentences(v2Body).find((s) => s.hash === v1Target.hash)!
    expect(v2Target.index).toBe(3)

    // seq 5: rookie argues on rev 4 (weight = 1.0)
    await append(genesis, chain, {
      actor: rookie,
      type: 'sentence.annotated',
      timestamp: '2026-12-29T01:15:00.000Z',
      payload: {
        annotation_id: 'ann_5',
        article_id: 'art_2',
        revision_seq: 4,
        sentence_index: v2Target.index,
        sentence_hash: v2Target.hash,
        sentence_text: v2Target.text,
        stance: 'argue',
        reason: '有反例',
      },
    })

    const weightedState = reduceLedger(genesis, chain, { weightPolicy: ReputationWeightPolicy })
    expect(weightedState.annotationsById['ann_3'].weight).toBe(4)
    expect(weightedState.annotationsById['ann_5'].weight).toBe(1)

    // Weighted agreeRatio = 4 / (4 + 1) = 0.8 (while headcount is 1 agree vs 1 argue)
    expect(weightedState.sentenceAggregates['art_2'][v1Target.hash]).toEqual({
      article_id: 'art_2',
      sentence_hash: v1Target.hash,
      agree: 1,
      argue: 1,
      agreeWeight: 4,
      argueWeight: 1,
      agreeRatio: 0.8,
      annotation_count: 2,
      comment_count: 2,
      annotation_ids: ['ann_3', 'ann_5'],
    })

    // Same ledger replayed with UniformWeightPolicy gives 1:1 = 0.5
    const uniformState = reduceLedger(genesis, chain, { weightPolicy: UniformWeightPolicy })
    expect(uniformState.annotationsById['ann_3'].weight).toBe(1)
    expect(uniformState.annotationsById['ann_5'].weight).toBe(1)
    expect(uniformState.sentenceAggregates['art_2'][v1Target.hash]).toMatchObject({
      agree: 1,
      argue: 1,
      agreeWeight: 1,
      argueWeight: 1,
      agreeRatio: 0.5,
    })
  })
})

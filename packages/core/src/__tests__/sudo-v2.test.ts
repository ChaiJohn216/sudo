import { describe, expect, it } from 'vitest'
import {
  ARTICLE_BODY_MAX_LENGTH,
  ARTICLE_BODY_MIN_LENGTH,
  DEFAULT_GOVERNANCE,
  REDACTABLE_FIELDS_BY_TYPE,
  REDACTED_PLACEHOLDER,
  annotateSentenceSchema,
  articleCoverSchema,
  buildRedactedStub,
  computeEventHash,
  computeGenesisHash,
  computeRollingRoot,
  createArticleSchema,
  createEventEnvelope,
  extractSentences,
  generateEd25519Keypair,
  getSentence,
  issueCommentSchema,
  issueStateChangeSchema,
  openIssueSchema,
  parseArticleBlocks,
  reduceLedger,
  replyCommentSchema,
  reviseArticleSchema,
  signTombstonePayload,
  starArticleSchema,
  toggleReactionSchema,
  verifyLedgerChain,
  type ActorSnapshot,
  type EventPayloadMap,
  type GenesisBlock,
  type HeadPointer,
  type LedgerEntry,
  type LedgerEvent,
  type LedgerEventType,
} from '../index.js'

function makeActor(id: number, login: string): ActorSnapshot {
  return {
    github_id: id,
    github_login: login,
    avatar_url: `https://avatars.githubusercontent.com/u/${id}?v=4`,
    github_created_at: '2020-01-01T00:00:00.000Z',
    github_public_repos: 20,
    github_followers: 50,
  }
}

function makeGenesis(maintainerKeyHex?: string): GenesisBlock {
  return {
    protocol_version: 1,
    chain_id: 'ireport-sudo-v2-test',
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

describe('@ireport/core — #Sudo v2 reducer (articles, revisions, re-anchor, replies, reactions, issues)', () => {
  it('reduces full article lifecycle, cross-revision sentence re-anchoring, threaded replies, reactions, forks, stars, and issues', async () => {
    const genesis = makeGenesis()
    const chain: LedgerEvent[] = []
    const alice = makeActor(101, 'alice')
    const bob = makeActor(102, 'bob')
    const carol = makeActor(103, 'carol')

    const v1Body = '# 架构随笔\n\n代码即文档。测试即契约！'
    const v2Body = '# 架构随笔\n\n新增前言段落。补充背景。\n\n代码即文档。测试即契约！'

    // seq 1: article.created
    await append(genesis, chain, {
      actor: alice,
      type: 'article.created',
      timestamp: '2026-12-29T01:00:00.000Z',
      payload: {
        article_id: 'art_1',
        title: '架构随笔',
        summary: '关于代码与测试的思考',
        body_md: v1Body,
        tags: ['architecture', 'testing'],
        cover: { palette: 'aurora', emoji: '⚡', layout: 'code' },
      },
    })

    // Locate "代码即文档。" in v1 (index 1)
    const v1Sentence = getSentence(v1Body, 1)!
    expect(v1Sentence.text).toBe('代码即文档。')

    // seq 2: bob annotates v1 sentence (agree)
    await append(genesis, chain, {
      actor: bob,
      type: 'sentence.annotated',
      timestamp: '2026-12-29T01:05:00.000Z',
      payload: {
        annotation_id: 'ann_2',
        article_id: 'art_1',
        revision_seq: 1,
        sentence_index: v1Sentence.index,
        sentence_hash: v1Sentence.hash,
        sentence_text: v1Sentence.text,
        stance: 'agree',
        reason: '完全赞同，可读代码胜过过时文档。',
      },
    })

    // seq 3: unauthorized revision by bob must be ignored
    await append(genesis, chain, {
      actor: bob,
      type: 'article.revised',
      timestamp: '2026-12-29T01:06:00.000Z',
      payload: {
        article_id: 'art_1',
        body_md: 'Unauthorized tamper body that should be ignored by reducer.',
        message: 'unauthorized edit',
      },
    })

    // seq 4: alice revises article, prepending two sentences so "代码即文档。" moves from index 1 -> index 3
    await append(genesis, chain, {
      actor: alice,
      type: 'article.revised',
      timestamp: '2026-12-29T01:10:00.000Z',
      payload: {
        article_id: 'art_1',
        title: '架构随笔（修订版）',
        body_md: v2Body,
        message: '补充前言与背景',
      },
    })

    // Locate "代码即文档。" in v2 — shifted to index 3, SAME hash!
    const v2Sentences = extractSentences(v2Body)
    const v2Reanchored = v2Sentences.find((s) => s.hash === v1Sentence.hash)!
    expect(v2Reanchored).toBeDefined()
    expect(v2Reanchored.index).toBe(3)
    expect(v2Reanchored.hash).toBe(v1Sentence.hash)

    // seq 5: carol annotates same sentence on revision 4 with stance 'argue'
    await append(genesis, chain, {
      actor: carol,
      type: 'sentence.annotated',
      timestamp: '2026-12-29T01:15:00.000Z',
      payload: {
        annotation_id: 'ann_5',
        article_id: 'art_1',
        revision_seq: 4,
        sentence_index: v2Reanchored.index,
        sentence_hash: v2Reanchored.hash,
        sentence_text: v2Reanchored.text,
        stance: 'argue',
        reason: '架构决策背后的取舍仍需 ADR 文档记录。',
      },
    })

    // seq 6: alice replies to bob's annotation ann_2
    await append(genesis, chain, {
      actor: alice,
      type: 'comment.replied',
      timestamp: '2026-12-29T01:20:00.000Z',
      payload: {
        reply_id: 'rep_6',
        annotation_id: 'ann_2',
        body_md: '感谢认同！',
      },
    })

    // seq 7: bob replies to rep_6 (楼中楼)
    await append(genesis, chain, {
      actor: bob,
      type: 'comment.replied',
      timestamp: '2026-12-29T01:21:00.000Z',
      payload: {
        reply_id: 'rep_7',
        annotation_id: 'ann_2',
        reply_to_id: 'rep_6',
        body_md: '同感，尤其是类型定义本身就是最好的文档。',
      },
    })

    // seq 8: invalid cross-annotation reply_to_id (rep_6 belongs to ann_2, not ann_5) -> ignored by reducer
    await append(genesis, chain, {
      actor: carol,
      type: 'comment.replied',
      timestamp: '2026-12-29T01:22:00.000Z',
      payload: {
        reply_id: 'rep_8',
        annotation_id: 'ann_5',
        reply_to_id: 'rep_6',
        body_md: 'cross annotation invalid reply',
      },
    })

    // seq 9-12: reaction toggling last-write-wins on annotation & reply
    const { event: rx1 } = await append(genesis, chain, {
      actor: alice,
      type: 'reaction.toggled',
      timestamp: '2026-12-29T01:25:00.000Z',
      payload: { target_type: 'annotation', target_id: 'ann_2', emoji: 'rocket', active: true },
    })
    const { event: rx2 } = await append(genesis, chain, {
      actor: carol,
      type: 'reaction.toggled',
      timestamp: '2026-12-29T01:26:00.000Z',
      payload: { target_type: 'annotation', target_id: 'ann_2', emoji: 'rocket', active: true },
    })
    // alice toggles rocket off then re-activates -> latest activation hash becomes seedHex
    await append(genesis, chain, {
      actor: alice,
      type: 'reaction.toggled',
      timestamp: '2026-12-29T01:27:00.000Z',
      payload: { target_type: 'annotation', target_id: 'ann_2', emoji: 'rocket', active: false },
    })
    const { event: rx1Re } = await append(genesis, chain, {
      actor: alice,
      type: 'reaction.toggled',
      timestamp: '2026-12-29T01:27:30.000Z',
      payload: { target_type: 'annotation', target_id: 'ann_2', emoji: 'rocket', active: true },
    })
    // alice toggles heart on then off -> bucket should vanish completely
    await append(genesis, chain, {
      actor: alice,
      type: 'reaction.toggled',
      timestamp: '2026-12-29T01:28:00.000Z',
      payload: { target_type: 'annotation', target_id: 'ann_2', emoji: 'heart', active: true },
    })
    await append(genesis, chain, {
      actor: alice,
      type: 'reaction.toggled',
      timestamp: '2026-12-29T01:29:00.000Z',
      payload: { target_type: 'annotation', target_id: 'ann_2', emoji: 'heart', active: false },
    })
    // reaction on reply rep_6
    const { event: rxReply } = await append(genesis, chain, {
      actor: bob,
      type: 'reaction.toggled',
      timestamp: '2026-12-29T01:30:00.000Z',
      payload: { target_type: 'reply', target_id: 'rep_6', emoji: '+1', active: true },
    })

    // seq 15-17: star / unstar / re-star
    await append(genesis, chain, {
      actor: bob,
      type: 'article.starred',
      timestamp: '2026-12-29T01:31:00.000Z',
      payload: { article_id: 'art_1', starred: true },
    })
    await append(genesis, chain, {
      actor: carol,
      type: 'article.starred',
      timestamp: '2026-12-29T01:32:00.000Z',
      payload: { article_id: 'art_1', starred: true },
    })
    await append(genesis, chain, {
      actor: bob,
      type: 'article.starred',
      timestamp: '2026-12-29T01:33:00.000Z',
      payload: { article_id: 'art_1', starred: false },
    })

    // seq 19: fork article
    await append(genesis, chain, {
      actor: bob,
      type: 'article.created',
      timestamp: '2026-12-29T01:35:00.000Z',
      payload: {
        article_id: 'art_19',
        title: '架构随笔（Bob 延伸版）',
        summary: '基于 Alice 的文章扩展',
        body_md: v2Body + '\n\n新增实践案例章节。',
        tags: ['architecture'],
        forked_from: { article_id: 'art_1', revision_seq: 4 },
      },
    })

    // seq 20-24: issue opened, commented, unauthorized close ignored, author close accepted, reaction on issue & comment
    await append(genesis, chain, {
      actor: bob,
      type: 'issue.opened',
      timestamp: '2026-12-29T01:40:00.000Z',
      payload: {
        issue_id: 'iss_20',
        article_id: 'art_1',
        kind: 'issue',
        title: '建议补充微服务边界案例',
        body_md: '目前只讨论了单体架构。',
      },
    })
    await append(genesis, chain, {
      actor: carol,
      type: 'issue.commented',
      timestamp: '2026-12-29T01:41:00.000Z',
      payload: {
        comment_id: 'ic_21',
        issue_id: 'iss_20',
        body_md: '+1 很想看分布式场景分析。',
      },
    })
    // carol is neither article author (alice) nor issue opener (bob) -> ignored
    await append(genesis, chain, {
      actor: carol,
      type: 'issue.state_changed',
      timestamp: '2026-12-29T01:42:00.000Z',
      payload: { issue_id: 'iss_20', state: 'closed' },
    })
    // alice (article author) closes issue -> accepted
    await append(genesis, chain, {
      actor: alice,
      type: 'issue.state_changed',
      timestamp: '2026-12-29T01:43:00.000Z',
      payload: { issue_id: 'iss_20', state: 'closed' },
    })
    const { head } = await append(genesis, chain, {
      actor: alice,
      type: 'reaction.toggled',
      timestamp: '2026-12-29T01:44:00.000Z',
      payload: { target_type: 'issue_comment', target_id: 'ic_21', emoji: 'hooray', active: true },
    })

    // Entire chain must verify cleanly with legacy verifyLedgerChain!
    const verification = await verifyLedgerChain(genesis, chain, head)
    expect(verification.status).toBe('VERIFIED')
    expect(verification.errors).toEqual([])

    const state = reduceLedger(genesis, chain)
    expect(state.articleOrder).toEqual(['art_1', 'art_19'])

    const art = state.articlesById['art_1']
    expect(art.revisions).toHaveLength(2) // unauthorized seq 3 ignored
    expect(art.latest_revision_seq).toBe(4)
    expect(art.title).toBe('架构随笔（修订版）')
    expect(art.star_count).toBe(1)
    expect(art.starredBy).toEqual([103])
    expect(art.fork_ids).toEqual(['art_19'])
    expect(art.annotation_count).toBe(2)
    expect(art.reply_count).toBe(2) // invalid seq 8 ignored

    // Cross-revision sentence aggregate re-anchored by sentence_hash!
    const agg = state.sentenceAggregates['art_1'][v1Sentence.hash]
    expect(agg).toEqual({
      article_id: 'art_1',
      sentence_hash: v1Sentence.hash,
      agree: 1,
      argue: 1,
      agreeWeight: 1,
      argueWeight: 1,
      agreeRatio: 0.5,
      annotation_count: 2,
      comment_count: 4, // 2 annotations + 2 replies
      annotation_ids: ['ann_2', 'ann_5'],
    })

    // Reactions & deterministic sticker seeds (re-activation updates seedHex to rx1Re)
    const ann2 = state.annotationsById['ann_2']
    expect(ann2.reply_ids).toEqual(['rep_6', 'rep_7'])
    expect(ann2.reactions.heart).toBeUndefined()
    expect(ann2.reactions.rocket).toEqual({
      count: 2,
      users: [103, 101],
      stickers: [
        {
          emoji: 'rocket',
          seedHex: rx2.event_hash,
          seq: rx2.seq,
          user_id: 103,
        },
        {
          emoji: 'rocket',
          seedHex: rx1Re.event_hash,
          seq: rx1Re.seq,
          user_id: 101,
        },
      ],
    })
    expect(rx1.event_hash).not.toBe(rx1Re.event_hash)

    const rep6 = state.repliesById['rep_6']
    expect(rep6.reactions['+1']?.stickers[0].seedHex).toBe(rxReply.event_hash)
    expect(state.repliesById['rep_8']).toBeUndefined()

    // Issue & comment state
    const issue = state.issuesById['iss_20']
    expect(issue.state).toBe('closed')
    expect(issue.comments).toHaveLength(1)
    expect(issue.comments[0].reactions.hooray?.count).toBe(1)
    expect(state.issueCommentsById['ic_21'].reactions.hooray?.users).toEqual([101])
  })

  it('keeps full backward compatibility when legacy report/vote events and new #Sudo events coexist in one chain', async () => {
    const genesis = makeGenesis()
    const chain: LedgerEvent[] = []
    const alice = makeActor(101, 'alice')
    const bob = makeActor(102, 'bob')

    await append(genesis, chain, {
      actor: alice,
      type: 'report.created',
      timestamp: '2026-12-29T00:01:00.000Z',
      payload: {
        report_id: 'rpt_1',
        subject: 'LegacyService',
        category: 'cloud-saas',
        title: 'Legacy report compatibility check',
        summary: 'Ensure existing reports still verify and reduce alongside articles.',
        body_md: 'Legacy body markdown with sufficient length.',
        evidence: [],
      },
    })
    await append(genesis, chain, {
      actor: bob,
      type: 'vote.cast',
      timestamp: '2026-12-29T00:02:00.000Z',
      payload: {
        report_id: 'rpt_1',
        stance: 'credible',
        reason: 'Confirmed.',
        attestation_refs: [],
      },
    })
    const { head } = await append(genesis, chain, {
      actor: alice,
      type: 'article.created',
      timestamp: '2026-12-29T00:03:00.000Z',
      payload: {
        article_id: 'art_3',
        title: '共存协议验证文章',
        summary: '验证增量扩展兼容性',
        body_md: '这是一篇与旧版报告共存于同一账本链的文章。',
        tags: ['ledger'],
      },
    })

    const res = await verifyLedgerChain(genesis, chain, head)
    expect(res.status).toBe('VERIFIED')
    expect(res.verifiedCount).toBe(3)

    const state = reduceLedger(genesis, chain)
    expect(state.reportOrder).toEqual(['rpt_1'])
    expect(state.reportsById['rpt_1'].confidence.credibleWeight).toBe(1)
    expect(state.articleOrder).toEqual(['art_3'])
    expect(state.articlesById['art_3'].status).toBe('active')
  })

  it('enforces compliance redaction allowlists on all new event types while preserving structure and stances', async () => {
    const keypair = await generateEd25519Keypair()
    const genesis = makeGenesis(keypair.publicKeyHex)
    const chain: LedgerEvent[] = []
    const alice = makeActor(101, 'alice')
    const bob = makeActor(102, 'bob')
    const maintainer = makeActor(9001, 'maintainer')

    // Verify allowlists exist for all 9 new types
    expect(REDACTABLE_FIELDS_BY_TYPE['article.created']).toEqual(['title', 'summary', 'body_md', 'tags'])
    expect(REDACTABLE_FIELDS_BY_TYPE['article.revised']).toEqual(['title', 'summary', 'body_md', 'message'])
    expect(REDACTABLE_FIELDS_BY_TYPE['article.starred']).toEqual([])
    expect(REDACTABLE_FIELDS_BY_TYPE['issue.opened']).toEqual(['title', 'body_md'])
    expect(REDACTABLE_FIELDS_BY_TYPE['issue.commented']).toEqual(['body_md'])
    expect(REDACTABLE_FIELDS_BY_TYPE['issue.state_changed']).toEqual([])
    expect(REDACTABLE_FIELDS_BY_TYPE['sentence.annotated']).toEqual(['reason', 'sentence_text'])
    expect(REDACTABLE_FIELDS_BY_TYPE['comment.replied']).toEqual(['body_md'])
    expect(REDACTABLE_FIELDS_BY_TYPE['reaction.toggled']).toEqual([])

    const body = '测试合规脱敏句子。第二句正常内容。'
    const s0 = getSentence(body, 0)!

    const { event: artEv } = await append(genesis, chain, {
      actor: alice,
      type: 'article.created',
      timestamp: '2026-12-29T01:00:00.000Z',
      payload: {
        article_id: 'art_1',
        title: '合规测试文章',
        summary: '摘要内容',
        body_md: body,
        tags: ['compliance'],
      },
    })
    const { event: annEv } = await append(genesis, chain, {
      actor: bob,
      type: 'sentence.annotated',
      timestamp: '2026-12-29T01:05:00.000Z',
      payload: {
        annotation_id: 'ann_2',
        article_id: 'art_1',
        revision_seq: 1,
        sentence_index: s0.index,
        sentence_hash: s0.hash,
        sentence_text: s0.text,
        stance: 'argue',
        reason: '包含隐私手机号 13800001111',
      },
    })
    const { event: starEv } = await append(genesis, chain, {
      actor: bob,
      type: 'article.starred',
      timestamp: '2026-12-29T01:06:00.000Z',
      payload: { article_id: 'art_1', starred: true },
    })

    // Disallowed structural/stance fields MUST throw!
    expect(() => buildRedactedStub(annEv, 4, ['stance'])).toThrow(/Disallowed/)
    expect(() => buildRedactedStub(annEv, 4, ['sentence_hash'])).toThrow(/Disallowed/)
    expect(() => buildRedactedStub(artEv, 4, ['article_id'])).toThrow(/Disallowed/)
    expect(() => buildRedactedStub(starEv, 4, ['starred'])).toThrow(/Disallowed/)

    // Allowed field redaction on sentence.annotated (only 'reason')
    const stubAnn = buildRedactedStub(annEv, 4, ['reason'])
    const stubHash = await computeEventHash(stubAnn as unknown as Omit<LedgerEvent, 'event_hash'>)
    const signable = {
      target_seq: 2,
      original_event_hash: annEv.event_hash,
      stub_hash: stubHash,
      reason_code: 'pii_redaction' as const,
      public_note: 'Redacted PII phone number in annotation reason.',
      redacted_fields: ['reason'],
    }
    const sig = await signTombstonePayload(signable, keypair.privateKeyPkcs8Base64)
    const { event: tombEv, head } = await append(genesis, chain, {
      actor: maintainer,
      type: 'compliance.tombstone',
      timestamp: '2026-12-29T02:00:00.000Z',
      payload: { ...signable, maintainer_sig: sig },
    })

    const entries: LedgerEntry[] = [artEv, stubAnn, starEv, tombEv]
    const verified = await verifyLedgerChain(genesis, entries, head)
    expect(verified.status).toBe('VERIFIED_WITH_TOMBSTONES')
    expect(verified.redactedSeqs).toEqual([2])
    expect(verified.verifiedTombstoneSeqs).toEqual([4])

    const state = reduceLedger(genesis, entries, {
      verifiedTombstoneSeqs: new Set(verified.verifiedTombstoneSeqs),
    })
    // Stance & aggregate stay intact even when reason is redacted
    expect(state.annotationsById['ann_2'].reason).toBe(REDACTED_PLACEHOLDER)
    expect(state.annotationsById['ann_2'].stance).toBe('argue')
    expect(state.annotationsById['ann_2'].sentence_text).toBe(s0.text)
    expect(state.sentenceAggregates['art_1'][s0.hash]).toMatchObject({
      agree: 0,
      argue: 1,
      agreeRatio: 0,
      annotation_count: 1,
    })

    // Also test redacting article.created itself marks status='redacted' and locks subsequent writes
    const stubArt = buildRedactedStub(artEv, 5, ['title', 'summary', 'body_md', 'tags'])
    const stubArtHash = await computeEventHash(stubArt as unknown as Omit<LedgerEvent, 'event_hash'>)
    const signableArt = {
      target_seq: 1,
      original_event_hash: artEv.event_hash,
      stub_hash: stubArtHash,
      reason_code: 'legal_dmca' as const,
      public_note: 'DMCA takedown for article 1.',
      redacted_fields: ['title', 'summary', 'body_md', 'tags'],
    }
    const sigArt = await signTombstonePayload(signableArt, keypair.privateKeyPkcs8Base64)
    const { event: tombArt } = await append(genesis, chain, {
      actor: maintainer,
      type: 'compliance.tombstone',
      timestamp: '2026-12-29T02:10:00.000Z',
      payload: { ...signableArt, maintainer_sig: sigArt },
    })
    const { event: postTombRev, head: head2 } = await append(genesis, chain, {
      actor: alice,
      type: 'article.revised',
      timestamp: '2026-12-29T02:20:00.000Z',
      payload: {
        article_id: 'art_1',
        body_md: 'Trying to revise a redacted article should be ignored.',
        message: 'attempt after tombstone',
      },
    })

    const entries2: LedgerEntry[] = [stubArt, stubAnn, starEv, tombEv, tombArt, postTombRev]
    const verified2 = await verifyLedgerChain(genesis, entries2, head2)
    expect(verified2.status).toBe('VERIFIED_WITH_TOMBSTONES')
    expect(verified2.redactedSeqs).toEqual([1, 2])
    expect(verified2.verifiedTombstoneSeqs).toEqual([4, 5])

    const state2 = reduceLedger(genesis, entries2, {
      verifiedTombstoneSeqs: new Set(verified2.verifiedTombstoneSeqs),
    })
    expect(state2.articlesById['art_1'].status).toBe('redacted')
    expect(state2.articlesById['art_1'].title).toBe(REDACTED_PLACEHOLDER)
    expect(state2.articlesById['art_1'].tags).toEqual([])
    expect(state2.articlesById['art_1'].revisions).toHaveLength(1) // post-tombstone revision ignored
  })

  it('validates all #Sudo v2 Zod schemas including grapheme limits for cover emoji', () => {
    expect(
      createArticleSchema.safeParse({
        title: '深入理解 TypeScript',
        body_md: '这是一篇超过二十个字符的技术文章正文内容，用于校验。',
        tags: ['ts', 'compiler'],
        cover: { palette: 'neon', emoji: '👨‍💻', layout: 'code' },
      }).success,
    ).toBe(true)

    // 2 graphemes allowed, 3 graphemes rejected
    expect(
      articleCoverSchema.safeParse({ palette: 'aurora', emoji: '🔥⚡', layout: 'title' }).success,
    ).toBe(true)
    expect(
      articleCoverSchema.safeParse({ palette: 'aurora', emoji: '🔥⚡🚀', layout: 'title' }).success,
    ).toBe(false)

    // Too many tags rejected
    expect(
      createArticleSchema.safeParse({
        title: 'Valid title',
        body_md: 'Body longer than twenty characters for schema validation.',
        tags: ['1', '2', '3', '4', '5', '6'],
      }).success,
    ).toBe(false)

    expect(
      reviseArticleSchema.safeParse({
        body_md: 'Updated body longer than twenty characters for revision.',
        message: 'fix typos',
      }).success,
    ).toBe(true)

    expect(starArticleSchema.safeParse({ starred: true }).success).toBe(true)
    expect(
      openIssueSchema.safeParse({
        kind: 'discussion',
        title: '关于方案二的讨论',
        body_md: '大家怎么看？',
      }).success,
    ).toBe(true)
    expect(issueCommentSchema.safeParse({ body_md: '支持这个提议' }).success).toBe(true)
    expect(issueStateChangeSchema.safeParse({ state: 'closed' }).success).toBe(true)

    expect(
      annotateSentenceSchema.safeParse({
        revision_seq: 1,
        sentence_index: 0,
        sentence_hash: '0123456789abcdef',
        stance: 'agree',
        reason: '说得太对了',
      }).success,
    ).toBe(true)
    expect(
      annotateSentenceSchema.safeParse({
        revision_seq: 1,
        sentence_index: 0,
        sentence_hash: 'NOT_A_VALID_HASH',
        stance: 'agree',
      }).success,
    ).toBe(false)

    expect(
      replyCommentSchema.safeParse({ reply_to_id: 'rep_12', body_md: '回复一下' }).success,
    ).toBe(true)
    expect(
      replyCommentSchema.safeParse({ reply_to_id: 'ann_12', body_md: '错误前缀' }).success,
    ).toBe(false)

    expect(
      toggleReactionSchema.safeParse({
        target_type: 'annotation',
        target_id: 'ann_2',
        emoji: 'eyes',
        active: true,
      }).success,
    ).toBe(true)
  })

  it('supports short notes and long-form Markdown articles up to ARTICLE_BODY_MAX_LENGTH (200,000 chars)', () => {
    expect(ARTICLE_BODY_MIN_LENGTH).toBe(1)
    expect(ARTICLE_BODY_MAX_LENGTH).toBe(200_000)

    // Short note passes
    expect(
      createArticleSchema.safeParse({
        title: '短评',
        body_md: '做自己话语权的管理员。',
      }).success,
    ).toBe(true)

    // Empty / whitespace-only body rejected
    expect(
      createArticleSchema.safeParse({
        title: '空正文',
        body_md: '   \n\t  ',
      }).success,
    ).toBe(false)

    // Exact 200,000-char long article passes create & revise; 200,001 rejected
    const maxBody = '长'.repeat(ARTICLE_BODY_MAX_LENGTH)
    expect(
      createArticleSchema.safeParse({
        title: '二十万字超长技术文档',
        body_md: maxBody,
      }).success,
    ).toBe(true)
    expect(
      reviseArticleSchema.safeParse({
        body_md: maxBody,
        message: '修订二十万字长文',
      }).success,
    ).toBe(true)
    expect(
      createArticleSchema.safeParse({
        title: '超出上限文章',
        body_md: `${maxBody}超`,
      }).success,
    ).toBe(false)

    // Sentence splitting stays fast & deterministic on ~100,000-char Markdown with headings, quotes, lists & code
    const chapter = [
      '## 章节标题',
      '',
      '> 引用段落：所有内容公开写入 GitHub 账本，任何人都可独立验证。',
      '',
      '第一句话包含 **加粗** 与 `inline_code()`。第二句讨论 [开源协作](https://github.com/ChaiJohn216/sudo)。',
      '',
      '```ts',
      'export const root = "#Sudo"',
      '```',
      '',
      '- 列表项一：绝不公关删帖。',
      '- 列表项二：投票权重公开透明。',
    ].join('\n')
    const hugeMarkdown = Array.from({ length: 500 }, () => chapter).join('\n\n')
    expect(hugeMarkdown.length).toBeGreaterThan(80_000)
    const t0 = Date.now()
    const blocks = parseArticleBlocks(hugeMarkdown)
    const sentences = extractSentences(hugeMarkdown)
    const elapsedMs = Date.now() - t0
    expect(blocks.length).toBe(500 * 5)
    expect(sentences.length).toBeGreaterThan(2500)
    expect(elapsedMs).toBeLessThan(2000)
  })
})

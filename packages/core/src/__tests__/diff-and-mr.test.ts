import { describe, expect, it } from 'vitest'
import {
  DEFAULT_GOVERNANCE,
  computeGenesisHash,
  computeRollingRoot,
  createEventEnvelope,
  diffArticleDocuments,
  diffInlineText,
  extractSentences,
  reduceLedger,
  resolveSentenceViewForRevision,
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
    github_public_repos: 15,
    github_followers: 25,
  }
}

async function buildChain() {
  const genesis: GenesisBlock = {
    protocol_version: 1,
    chain_id: 'sudo-v3-diff-mr-test',
    repo_hint: 'ChaiJohn216/sudo-ledger',
    created_at: '2026-12-30T00:00:00.000Z',
    default_governance: { ...DEFAULT_GOVERNANCE },
    compliance_maintainers: [],
  }
  const genesisHash = await computeGenesisHash(genesis)
  const entries: LedgerEntry[] = []
  let prevHash = genesisHash
  let rollingRoot = genesisHash
  let seq = 0

  async function append<T extends LedgerEventType>(
    actor: ActorSnapshot,
    type: T,
    payload: EventPayloadMap[T],
  ): Promise<LedgerEvent> {
    seq += 1
    const ts = new Date(Date.parse('2026-12-30T01:00:00.000Z') + seq * 60_000).toISOString()
    const ev = await createEventEnvelope({
      seq,
      prev_hash: prevHash,
      timestamp: ts,
      type,
      actor,
      payload,
    })
    prevHash = ev.event_hash
    rollingRoot = await computeRollingRoot(rollingRoot, ev.event_hash)
    entries.push(ev)
    return ev
  }

  function head(): HeadPointer {
    return {
      latest_seq: seq,
      latest_hash: prevHash,
      rolling_root: rollingRoot,
      chunks: ['0000'],
      updated_at: '2026-12-30T02:00:00.000Z',
    }
  }

  return { genesis, entries, append, head }
}

describe('#Sudo v3 — diff engine, sentence comment lineage & Merge Requests', () => {
  it('computes token-level inline diff accurately for Chinese + English edits', () => {
    const segs = diffInlineText(
      'Rust 的所有权很安全。',
      'Rust 的所有权非常安全且高效。',
    )
    expect(segs.some((s) => s.op === 'delete' && s.text === '很')).toBe(true)
    expect(segs.some((s) => s.op === 'insert' && s.text === '非常')).toBe(true)
    expect(segs.some((s) => s.op === 'insert' && s.text === '且高效')).toBe(true)
    expect(segs.filter((s) => s.op !== 'delete').map((s) => s.text).join('')).toBe(
      'Rust 的所有权非常安全且高效。',
    )
    expect(segs.filter((s) => s.op !== 'insert').map((s) => s.text).join('')).toBe(
      'Rust 的所有权很安全。',
    )
  })

  it('diffs Markdown blocks, pairs modified sentences, detects deletions/additions & code line diffs', () => {
    const v1 = [
      '## 核心观点',
      '',
      'Rust 非常适合写后端服务。微服务是所有团队的银弹。',
      '',
      '```ts',
      'const mode = "fast"',
      '```',
    ].join('\n')

    const v2 = [
      '## 核心观点',
      '',
      'Rust 非常合适写高并发后端服务。微服务并不是所有团队的银弹。补充一条：先压测再拆分。',
      '',
      '```ts',
      'const mode = "safe"',
      'const strict = true',
      '```',
    ].join('\n')

    const diff = diffArticleDocuments(v1, v2)
    expect(diff.stats.hasChanges).toBe(true)
    expect(diff.stats.modifiedSentences).toBe(2)
    expect(diff.stats.addedSentences).toBe(1)
    expect(diff.stats.deletedSentences).toBe(0)
    expect(diff.modifiedPairs[0].oldSentence.text).toContain('非常适合')
    expect(diff.modifiedPairs[0].newSentence.text).toContain('非常合适')
    expect(diff.modifiedPairs[1].oldSentence.text).toContain('是所有团队的银弹')
    expect(diff.modifiedPairs[1].newSentence.text).toContain('并不是所有团队的银弹')

    const codeBlock = diff.blocks.find((b) => b.type === 'codeblock')
    expect(codeBlock?.type).toBe('codeblock')
    if (codeBlock?.type === 'codeblock') {
      expect(codeBlock.status).toBe('modified')
      expect(codeBlock.lines).toContainEqual({ op: 'delete', line: 'const mode = "fast"' })
      expect(codeBlock.lines).toContainEqual({ op: 'insert', line: 'const mode = "safe"' })
      expect(codeBlock.lines).toContainEqual({ op: 'insert', line: 'const strict = true' })
    }
  })

  it('isolates comments on edited sentences by default (anti-hijacking) and supports explicit opt-in carryover with full provenance', async () => {
    const chain = await buildChain()
    const author = makeActor(101, 'alice-author')
    const reader = makeActor(102, 'bob-reader')

    const v1Body = '我完全支持方案 A。这段话有个错别字得修改。'
    const v2Body = '我坚决反对方案 A。这段话有个错别字已修改。'
    const v3Body = '我坚决反对方案 A。这段话有个错别字已彻底修改。'

    const s1 = extractSentences(v1Body)
    const s2 = extractSentences(v2Body)
    const s3 = extractSentences(v3Body)

    // v1 created (seq 1)
    await chain.append(author, 'article.created', {
      article_id: 'art_1',
      title: '立场与错字测试',
      summary: '测试防评论劫持与显式保留评论',
      body_md: v1Body,
      tags: ['测试'],
    })

    // Reader agrees with BOTH sentences in v1 (seq 2, 3)
    await chain.append(reader, 'sentence.annotated', {
      annotation_id: 'ann_2',
      article_id: 'art_1',
      revision_seq: 1,
      sentence_index: 0,
      sentence_hash: s1[0].hash,
      sentence_text: s1[0].text,
      stance: 'agree',
      reason: '方案 A 确实好！',
    })
    await chain.append(reader, 'sentence.annotated', {
      annotation_id: 'ann_3',
      article_id: 'art_1',
      revision_seq: 1,
      sentence_index: 1,
      sentence_hash: s1[1].hash,
      sentence_text: s1[1].text,
      stance: 'agree',
      reason: '发现错字了但观点赞同',
    })

    // v2: author flips sentence 0 meaning (NO carryover!) and fixes typo in sentence 1 (WITH carryover!)
    await chain.append(author, 'article.revised', {
      article_id: 'art_1',
      body_md: v2Body,
      message: '改写第一句观点并修正第二句错字',
      sentence_carryovers: [
        {
          from_sentence_hash: s1[1].hash,
          to_sentence_hash: s2[1].hash,
          from_sentence_text: s1[1].text,
          to_sentence_text: s2[1].text,
        },
      ],
    })

    // v3: author polishes sentence 1 again WITH chained carryover v2 -> v3
    await chain.append(author, 'article.revised', {
      article_id: 'art_1',
      body_md: v3Body,
      message: '进一步润色第二句',
      sentence_carryovers: [
        {
          from_sentence_hash: s2[1].hash,
          to_sentence_hash: s3[1].hash,
          from_sentence_text: s2[1].text,
          to_sentence_text: s3[1].text,
        },
      ],
    })

    const state = reduceLedger(chain.genesis, chain.entries)
    const article = state.articlesById['art_1']
    const anns = article.annotation_ids.map((id) => state.annotationsById[id])
    const reps = Object.values(state.repliesById)

    // Viewing v3 (seq 5):
    const viewV3 = resolveSentenceViewForRevision(article, 5, anns, reps)

    // Sentence 0 was flipped WITHOUT carryover -> v3 sentence 0 has ZERO annotations!
    expect(viewV3.effectiveAggregatesByHash[s3[0].hash]).toBeUndefined()
    // Meanwhile old v1 sentence 0 STILL preserves its exact historical comment!
    expect(viewV3.directAggregatesByHash[s1[0].hash]?.agree).toBe(1)

    // Sentence 1 was carried over v1 -> v2 -> v3 -> v3 sentence 1 inherits ann_3 with full provenance!
    expect(viewV3.effectiveAggregatesByHash[s3[1].hash]?.agree).toBe(1)
    const carried = viewV3.annotationsByEffectiveHash[s3[1].hash]
    expect(carried).toHaveLength(1)
    expect(carried[0].carriedOver).toBe(true)
    expect(carried[0].originalSentenceText).toBe(s1[1].text)
    expect(carried[0].revision_seq).toBe(1)
    expect(carried[0].carriedByRevisionSeq).toBe(5)

    // Viewing historical v1 (seq 1): neither future carryovers nor edits pollute v1
    const viewV1 = resolveSentenceViewForRevision(article, 1, anns, reps)
    expect(viewV1.effectiveAggregatesByHash[s1[0].hash]?.agree).toBe(1)
    expect(viewV1.effectiveAggregatesByHash[s1[1].hash]?.agree).toBe(1)
    expect(viewV1.effectiveAggregatesByHash[s3[1].hash]).toBeUndefined()
  })

  it('reduces full Merge Request lifecycle (open, comment, reactions, unauthorized merge ignored, author merge creates revision with contributor + carryovers, close/reopen) and verifies chain', async () => {
    const chain = await buildChain()
    const author = makeActor(201, 'author-main')
    const contributor = makeActor(202, 'reader-pr')
    const bystander = makeActor(203, 'bystander')

    const v1Body = '第一版正文：这里有一个参数写错了。'
    const proposedBody = '第一版正文：这里把参数修正为正确值了。'
    const s1 = extractSentences(v1Body)
    const s2 = extractSentences(proposedBody)

    await chain.append(author, 'article.created', {
      article_id: 'art_1',
      title: '原始技术文章',
      summary: '摘要',
      body_md: v1Body,
      tags: ['工程'],
    })

    // Contributor opens MR (seq 2)
    await chain.append(contributor, 'mr.opened', {
      mr_id: 'mr_2',
      article_id: 'art_1',
      base_revision_seq: 1,
      title: '修正文章里的错误参数',
      description: '已本地实测，修改为正确值。',
      proposed_body_md: proposedBody,
    })

    // Author comments on MR (seq 3) and adds rocket reaction on MR (seq 4)
    await chain.append(author, 'mr.commented', {
      comment_id: 'mrc_3',
      mr_id: 'mr_2',
      body_md: '感谢指正，马上合并！',
    })
    await chain.append(author, 'reaction.toggled', {
      target_type: 'mr',
      target_id: 'mr_2',
      emoji: 'rocket',
      active: true,
    })

    // Unauthorized bystander attempts merge -> reducer MUST ignore (seq 5)
    await chain.append(bystander, 'mr.merged', {
      mr_id: 'mr_2',
      article_id: 'art_1',
      merge_message: 'illegal merge',
      merged_body_md: proposedBody,
    })

    // Author merges MR with explicit carryover (seq 6)
    await chain.append(author, 'mr.merged', {
      mr_id: 'mr_2',
      article_id: 'art_1',
      merge_message: 'Merge MR #2: 修正参数',
      merged_body_md: proposedBody,
      sentence_carryovers: [
        {
          from_sentence_hash: s1[0].hash,
          to_sentence_hash: s2[0].hash,
          from_sentence_text: s1[0].text,
          to_sentence_text: s2[0].text,
        },
      ],
    })

    // Second MR opened by bystander and closed by author (seq 7, 8)
    await chain.append(bystander, 'mr.opened', {
      mr_id: 'mr_7',
      article_id: 'art_1',
      base_revision_seq: 6,
      title: '一个不需要的改动',
      description: '测试关闭流程',
      proposed_body_md: '无关内容替换。',
    })
    await chain.append(author, 'mr.state_changed', {
      mr_id: 'mr_7',
      state: 'closed',
      note: '暂不采纳',
    })

    const verified = await verifyLedgerChain(chain.genesis, chain.entries, chain.head())
    expect(verified.status).toBe('VERIFIED')
    expect(verified.errors).toEqual([])

    const state = reduceLedger(chain.genesis, chain.entries)
    const art = state.articlesById['art_1']
    expect(art.mr_ids).toEqual(['mr_2', 'mr_7'])
    expect(art.revisions).toHaveLength(2)
    expect(art.latest_revision_seq).toBe(6)
    expect(art.revisions[1].merged_mr_id).toBe('mr_2')
    expect(art.revisions[1].contributor?.github_login).toBe('reader-pr')
    expect(art.revisions[1].sentence_carryovers).toHaveLength(1)

    const mr2 = state.mergeRequestsById['mr_2']
    expect(mr2.status).toBe('merged')
    expect(mr2.merged_by?.github_login).toBe('author-main')
    expect(mr2.merged_revision_seq).toBe(6)
    expect(mr2.comments).toHaveLength(1)
    expect(mr2.reactions.rocket?.count).toBe(1)

    const mr7 = state.mergeRequestsById['mr_7']
    expect(mr7.status).toBe('closed')
    expect(mr7.closed_note).toBe('暂不采纳')
  })
})

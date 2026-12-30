import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  extractSentences,
  getWeightPolicy,
  resolveSentenceViewForRevision,
  verifyLedgerChain,
  type ArticleState,
  type GenesisBlock,
  type HeadPointer,
  type LedgerEntry,
  type MergeRequestState,
  type RevisionRecord,
} from '@ireport/core'
import { createApp } from '../app.js'
import type { ServerConfig } from '../config.js'
import { LocalGitLedgerStore } from '../ledger/local-git-store.js'
import { LedgerService } from '../ledger/store.js'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

async function buildTestApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sudo-mr-carryover-test-'))
  tempDirs.push(dir)
  const store = new LocalGitLedgerStore(dir)
  const ledger = new LedgerService(store, {
    weightPolicy: getWeightPolicy('v2-reputation'),
  })
  await ledger.init()

  const config: ServerConfig = {
    nodeEnv: 'development',
    port: 8080,
    publicOrigin: 'http://localhost:8080',
    sessionSecret: 'test-session-secret-key-at-least-32-chars',
    ledgerMode: 'local-git',
    localLedgerDir: dir,
    githubBranch: 'main',
    enableDevAuth: true,
    syncIntervalMs: 0,
    weightPolicy: 'v2-reputation',
  }
  const app = createApp({ config, ledger })
  return { app, ledger }
}

async function loginDev(app: ReturnType<typeof createApp>, github_id: number, github_login: string) {
  const res = await app.request('/api/auth/dev-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ github_id, github_login }),
  })
  expect(res.status).toBe(200)
  return res.headers.get('set-cookie')!.split(';')[0]
}

describe('#Sudo v3 API — revision sentence carryovers & GitHub-style Merge Requests', () => {
  it('validates sentence_carryovers on article revision and supports full MR open/comment/react/merge/close lifecycle', async () => {
    const { app } = await buildTestApp()
    const author = await loginDev(app, 5001, 'alice-author')
    const contributor = await loginDev(app, 5002, 'bob-contributor')
    const bystander = await loginDev(app, 5003, 'carol-bystander')

    const v1Body = '我们推荐优先使用 PostgreSQL。这里有一个小错别字得修。'
    const v2Body = '我们坚决不推荐使用 PostgreSQL。这里有一个小错别字已修。'
    const s1 = extractSentences(v1Body)
    const s2 = extractSentences(v2Body)

    // 1. Author publishes v1
    const createRes = await app.request('/api/articles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: author },
      body: JSON.stringify({
        title: '数据库选型指南',
        summary: '初版选型建议',
        body_md: v1Body,
        tags: ['数据库'],
      }),
    })
    expect(createRes.status).toBe(201)
    const artId = ((await createRes.json()) as { article: ArticleState }).article.article_id

    // 2. Contributor agrees with BOTH sentences in v1
    for (const s of s1) {
      const annRes = await app.request(`/api/articles/${artId}/annotations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: contributor },
        body: JSON.stringify({
          revision_seq: 1,
          sentence_index: s.index,
          sentence_hash: s.hash,
          stance: 'agree',
          reason: `赞同：${s.text}`,
        }),
      })
      expect(annRes.status).toBe(201)
    }

    // 3. Forged carryover hash MUST be rejected with 400
    const badCarryoverRes = await app.request(`/api/articles/${artId}/revisions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: author },
      body: JSON.stringify({
        body_md: v2Body,
        message: '伪造原句哈希',
        sentence_carryovers: [
          { from_sentence_hash: '0123456789abcdef', to_sentence_hash: s2[1].hash },
        ],
      }),
    })
    expect(badCarryoverRes.status).toBe(400)

    // 4. Author revises: flips sentence 0 (NO carryover), fixes typo in sentence 1 (WITH carryover)
    const reviseRes = await app.request(`/api/articles/${artId}/revisions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: author },
      body: JSON.stringify({
        body_md: v2Body,
        message: '调整选型结论并修正错别字',
        sentence_carryovers: [
          { from_sentence_hash: s1[1].hash, to_sentence_hash: s2[1].hash },
        ],
      }),
    })
    expect(reviseRes.status).toBe(201)
    const rev2 = ((await reviseRes.json()) as { revision: RevisionRecord }).revision
    expect(rev2.sentence_carryovers).toEqual([
      {
        from_sentence_hash: s1[1].hash,
        to_sentence_hash: s2[1].hash,
        from_sentence_text: s1[1].text,
        to_sentence_text: s2[1].text,
      },
    ])

    // 5. Contributor tries to open a no-op MR -> 400
    const noopMrRes = await app.request(`/api/articles/${artId}/mrs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: contributor },
      body: JSON.stringify({
        base_revision_seq: rev2.seq,
        title: '空改动 MR',
        description: '什么也没改',
        proposed_body_md: v2Body,
      }),
    })
    expect(noopMrRes.status).toBe(400)

    // 6. Contributor opens a real MR improving sentence 1 + adding a new sentence
    const v3Body = '我们坚决不推荐使用 PostgreSQL。这里有一个小错别字已彻底修好。补充一条：请结合读写比评估。'
    const s3 = extractSentences(v3Body)
    const openMrRes = await app.request(`/api/articles/${artId}/mrs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: contributor },
      body: JSON.stringify({
        base_revision_seq: rev2.seq,
        title: '补充读写比评估维度并润色语句',
        description: '纯文字润色 + 补充一条工程实践建议。',
        proposed_body_md: v3Body,
      }),
    })
    expect(openMrRes.status).toBe(201)
    const mr1 = ((await openMrRes.json()) as { mr: MergeRequestState }).mr
    expect(mr1.status).toBe('open')

    // Article detail exposes mr_count & open_mr_count
    const detailBeforeMerge = (await (
      await app.request(`/api/articles/${artId}`)
    ).json()) as { mr_count: number; open_mr_count: number }
    expect(detailBeforeMerge.mr_count).toBe(1)
    expect(detailBeforeMerge.open_mr_count).toBe(1)

    // 7. Comment & react on MR + MR comment
    const commentRes = await app.request(`/api/mrs/${mr1.mr_id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: author },
      body: JSON.stringify({ body_md: '这条补充很有价值，马上合并！' }),
    })
    expect(commentRes.status).toBe(201)
    const mrcId = ((await commentRes.json()) as { comment: { comment_id: string } }).comment
      .comment_id

    expect(
      (
        await app.request('/api/reactions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: author },
          body: JSON.stringify({ target_type: 'mr', target_id: mr1.mr_id, emoji: 'rocket', active: true }),
        })
      ).status,
    ).toBe(201)
    expect(
      (
        await app.request('/api/reactions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: contributor },
          body: JSON.stringify({ target_type: 'mr_comment', target_id: mrcId, emoji: 'heart', active: true }),
        })
      ).status,
    ).toBe(201)

    // 8. Non-author cannot merge MR -> 403
    const illegalMerge = await app.request(`/api/mrs/${mr1.mr_id}/merge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: contributor },
      body: JSON.stringify({}),
    })
    expect(illegalMerge.status).toBe(403)

    // 9. Author merges MR WITH carryover on sentence 1 -> 201 creates v3 revision!
    const mergeRes = await app.request(`/api/mrs/${mr1.mr_id}/merge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: author },
      body: JSON.stringify({
        merge_message: 'Merge MR: 补充读写比建议',
        sentence_carryovers: [{ from_sentence_hash: s2[1].hash, to_sentence_hash: s3[1].hash }],
      }),
    })
    expect(mergeRes.status).toBe(201)
    const merged = (await mergeRes.json()) as {
      mr: MergeRequestState
      article: ArticleState
      revision: RevisionRecord
    }
    expect(merged.mr.status).toBe('merged')
    expect(merged.revision.merged_mr_id).toBe(mr1.mr_id)
    expect(merged.revision.contributor?.github_login).toBe('bob-contributor')
    expect(merged.article.revisions).toHaveLength(3)

    // Verify comment isolation vs chained carryover on v3!
    const detailAfter = (await (await app.request(`/api/articles/${artId}`)).json()) as {
      article: ArticleState
      annotations: Array<any>
      replies: Array<any>
      open_mr_count: number
    }
    expect(detailAfter.open_mr_count).toBe(0)
    const resolvedV3 = resolveSentenceViewForRevision(
      detailAfter.article,
      merged.revision.seq,
      detailAfter.annotations,
      detailAfter.replies,
    )
    // Sentence 0 (flipped in v2 without carryover) has 0 annotations on new sentence, 1 preserved on old v1 hash
    expect(resolvedV3.effectiveAggregatesByHash[s3[0].hash]).toBeUndefined()
    expect(resolvedV3.directAggregatesByHash[s1[0].hash]?.agree).toBe(1)
    // Sentence 1 (carried over v1 -> v2 -> v3) retains v1 annotation with carriedOver=true & originalSentenceText!
    expect(resolvedV3.effectiveAggregatesByHash[s3[1].hash]?.agree).toBe(1)
    expect(resolvedV3.annotationsByEffectiveHash[s3[1].hash]?.[0].carriedOver).toBe(true)
    expect(resolvedV3.annotationsByEffectiveHash[s3[1].hash]?.[0].originalSentenceText).toBe(
      s1[1].text,
    )

    // 10. Double merge & state change on merged MR both return 409
    expect(
      (
        await app.request(`/api/mrs/${mr1.mr_id}/merge`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: author },
          body: JSON.stringify({}),
        })
      ).status,
    ).toBe(409)
    expect(
      (
        await app.request(`/api/mrs/${mr1.mr_id}/state`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: author },
          body: JSON.stringify({ state: 'closed' }),
        })
      ).status,
    ).toBe(409)

    // 11. Open second MR -> bystander cannot close (403), author closes (201), opener reopens (201)
    const openMr2 = await app.request(`/api/articles/${artId}/mrs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: contributor },
      body: JSON.stringify({
        base_revision_seq: merged.revision.seq,
        title: '第二份提案',
        description: '测试关闭和重开',
        proposed_body_md: `${v3Body}\n\n附加段落。`,
      }),
    })
    expect(openMr2.status).toBe(201)
    const mr2Id = ((await openMr2.json()) as { mr: MergeRequestState }).mr.mr_id

    expect(
      (
        await app.request(`/api/mrs/${mr2Id}/state`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: bystander },
          body: JSON.stringify({ state: 'closed' }),
        })
      ).status,
    ).toBe(403)
    expect(
      (
        await app.request(`/api/mrs/${mr2Id}/state`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: author },
          body: JSON.stringify({ state: 'closed', note: '先讨论下' }),
        })
      ).status,
    ).toBe(201)
    expect(
      (
        await app.request(`/api/mrs/${mr2Id}/state`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: contributor },
          body: JSON.stringify({ state: 'open' }),
        })
      ).status,
    ).toBe(201)

    // 12. Full ledger SHA-256 chain verifies cleanly!
    const exported = (await (await app.request('/api/ledger/export')).json()) as {
      genesis: GenesisBlock
      head: HeadPointer
      entries: LedgerEntry[]
    }
    const verified = await verifyLedgerChain(exported.genesis, exported.entries, exported.head)
    expect(verified.status).toBe('VERIFIED')
    expect(verified.errors).toEqual([])
  })
})

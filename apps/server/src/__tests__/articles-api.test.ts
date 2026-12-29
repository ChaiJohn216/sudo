import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_GOVERNANCE,
  extractSentences,
  generateEd25519Keypair,
  getWeightPolicy,
  verifyLedgerChain,
  type ActorSnapshot,
  type AnnotationState,
  type ArticleCardDto,
  type ArticleState,
  type GenesisBlock,
  type HeadPointer,
  type IssueState,
  type LedgerEntry,
  type ReactionSummary,
  type RevisionRecord,
  type SentenceAggregate,
} from '@ireport/core'
import { createApp } from '../app.js'
import type { ServerConfig, WeightPolicyId } from '../config.js'
import { executeComplianceTombstone } from '../ledger/compliance-tool.js'
import { LocalGitLedgerStore } from '../ledger/local-git-store.js'
import { LedgerService } from '../ledger/store.js'
import { RATE_LIMIT_RULES } from '../middleware/rate-limit.js'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

async function buildTestApp(opts?: {
  weightPolicy?: WeightPolicyId
  defaultGenesis?: GenesisBlock
}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sudo-articles-api-test-'))
  tempDirs.push(dir)
  const weightPolicy = opts?.weightPolicy ?? 'v2-reputation'
  const store = new LocalGitLedgerStore(dir)
  const ledger = new LedgerService(store, {
    weightPolicy: getWeightPolicy(weightPolicy),
    defaultGenesis: opts?.defaultGenesis,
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
    weightPolicy,
  }
  const app = createApp({ config, ledger })
  return { app, ledger, store, config }
}

async function loginDev(
  app: ReturnType<typeof createApp>,
  github_id: number,
  github_login: string,
  extra?: Partial<
    Pick<ActorSnapshot, 'github_created_at' | 'github_public_repos' | 'github_followers'>
  >,
): Promise<string> {
  const res = await app.request('/api/auth/dev-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ github_id, github_login, ...extra }),
  })
  expect(res.status).toBe(200)
  const setCookie = res.headers.get('set-cookie')
  expect(setCookie).toBeTruthy()
  return setCookie!.split(';')[0]
}

describe('#Sudo v2 Articles API — end-to-end TDD suite', () => {
  it('defines all SPEC §6 rate-limit buckets and corresponding .ip buckets', () => {
    const required = [
      'article.create',
      'article.revise',
      'sentence.annotate',
      'comment.reply',
      'reaction.toggle',
      'issue.open',
      'issue.comment',
      'articleVote',
    ] as const
    for (const bucket of required) {
      expect(RATE_LIMIT_RULES[bucket]).toBeDefined()
      expect(RATE_LIMIT_RULES[`${bucket}.ip`]).toBeDefined()
    }
    expect(RATE_LIMIT_RULES['article.create'].max).toBe(5)
    expect(RATE_LIMIT_RULES['article.revise'].max).toBe(20)
    expect(RATE_LIMIT_RULES['sentence.annotate'].max).toBe(30)
    expect(RATE_LIMIT_RULES['comment.reply'].max).toBe(30)
    expect(RATE_LIMIT_RULES['reaction.toggle'].max).toBe(60)
    expect(RATE_LIMIT_RULES['issue.open'].max).toBe(10)
    expect(RATE_LIMIT_RULES['issue.comment'].max).toBe(30)
    expect(RATE_LIMIT_RULES.articleVote.max).toBe(60)
  })

  it('rejects unauthenticated writes (401), cross-origin POST (403), and >1MB body (413), while accepting long-form Markdown articles (>64KB UTF-8)', async () => {
    const { app } = await buildTestApp()

    const unauth = await app.request('/api/articles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '未登录测试文章',
        summary: '摘要内容',
        body_md: '这是一篇用于测试鉴权拦截至少二十个字符的 Markdown 正文。',
        tags: ['Rust'],
      }),
    })
    expect(unauth.status).toBe(401)

    const alice = await loginDev(app, 1001, 'alice-sudo')

    const badOrigin = await app.request('/api/articles', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: alice,
        Origin: 'https://evil.example.com',
      },
      body: JSON.stringify({
        title: '跨站测试文章',
        summary: '',
        body_md: '这是一篇用于测试 Origin 校验至少二十个字符的 Markdown 正文。',
        tags: [],
      }),
    })
    expect(badOrigin.status).toBe(403)

    // Long Chinese Markdown article (~50,000 Chinese chars ~= 150 KB UTF-8, > old 20k char & 64KB body limits)
    const longParagraph = '在 #Sudo 社区里，所有信息都由社区成员通过公开账本共同维护与校验。'
    const longBody = Array.from({ length: 1400 }, (_, i) => `## 第 ${i + 1} 节\n\n${longParagraph}`).join('\n\n')
    expect(longBody.length).toBeGreaterThan(50_000)
    expect(Buffer.byteLength(longBody, 'utf8')).toBeGreaterThan(140 * 1024)

    const longCreateRes = await app.request('/api/articles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alice },
      body: JSON.stringify({
        title: '长文章发布、修订与 Fork 全链路验证',
        summary: '验证超过 5 万中文字符、超过 140 KB UTF-8 体积的长文可以完整上链。',
        body_md: longBody,
        tags: ['长文章', '架构'],
      }),
    })
    expect(longCreateRes.status).toBe(201)
    const longCreated = (await longCreateRes.json()) as { article: ArticleState }
    expect(longCreated.article.revisions[0].body_md.length).toBe(longBody.length)

    // Revise long article
    const longReviseRes = await app.request(`/api/articles/${longCreated.article.article_id}/revisions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alice },
      body: JSON.stringify({
        body_md: `${longBody}\n\n## 尾声\n\n长文章修订同样支持。`,
        message: '补充长文尾声章节',
      }),
    })
    expect(longReviseRes.status).toBe(201)

    // Fork long article with long body override
    const bob = await loginDev(app, 1002, 'bob-long-fork')
    const longForkRes = await app.request(`/api/articles/${longCreated.article.article_id}/fork`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bob },
      body: JSON.stringify({
        title: '长文章 Fork 派生版',
        body_md: `${longBody}\n\n> Fork 补充说明。`,
      }),
    })
    expect(longForkRes.status).toBe(201)

    // Payloads exceeding 1 MB still get rejected with 413
    const oversized = await app.request('/api/articles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alice },
      body: JSON.stringify({
        title: '超大请求体测试',
        summary: '',
        body_md: 'a'.repeat(1100 * 1024),
        tags: [],
      }),
    })
    expect(oversized.status).toBe(413)
  })

  it('runs full lifecycle: article -> revision -> annotations (hash check + re-anchor) -> replies (reply_to check) -> reactions -> fork -> star -> issues/discussions -> raw YAML download -> chain VERIFIED', async () => {
    const { app } = await buildTestApp()
    const alice = await loginDev(app, 2001, 'alice-author')
    const bob = await loginDev(app, 2002, 'bob-reviewer')
    const carol = await loginDev(app, 2003, 'carol-reader')

    const bodyV1 = `## 架构核心原则

所有权模型能把数据竞争提前到编译期暴露。微服务并不是所有团队的银弹。

\`\`\`rust
fn main() { println!("hello sudo"); }
\`\`\`

纯文本 Markdown 是最长寿的写作格式。`

    const bodyV2 = `## 架构核心原则

所有权模型能把数据竞争提前到编译期暴露。微服务并不是所有团队的银弹。补充一条：压测必须先于重写。

\`\`\`rust
fn main() { println!("hello sudo v2"); }
\`\`\`

纯文本 Markdown 是最长寿的写作格式。`

    // 1. Create article
    const createRes = await app.request('/api/articles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alice },
      body: JSON.stringify({
        title: 'Rust 与模块化单体的架构思考',
        summary: '探讨所有权模型与务实服务拆分。',
        body_md: bodyV1,
        tags: ['Rust', '架构'],
        cover: { palette: 'aurora', emoji: '⚡', layout: 'code' },
      }),
    })
    expect(createRes.status).toBe(201)
    const created = (await createRes.json()) as {
      article: ArticleState
      card: ArticleCardDto
      seq: number
      event_hash: string
    }
    expect(created.article.article_id).toBe('art_1')
    expect(created.seq).toBe(1)
    expect(created.event_hash).toMatch(/^[0-9a-f]{64}$/)

    // Verify GET /api/articles returns ArticleCardDto without body_md or revisions
    const listRes = await app.request('/api/articles?tab=latest')
    expect(listRes.status).toBe(200)
    const listJson = (await listRes.json()) as {
      items: Array<Record<string, unknown>>
      total: number
      hasMore: boolean
    }
    expect(listJson.total).toBe(1)
    expect(listJson.hasMore).toBe(false)
    expect(listJson.items[0].body_md).toBeUndefined()
    expect(listJson.items[0].revisions).toBeUndefined()
    expect(listJson.items[0].article_id).toBe('art_1')

    // 2. Sentence annotations: wrong hash -> 400, wrong index -> 400, valid -> 201 with server-computed sentence_text
    const v1Sentences = extractSentences(bodyV1)
    const targetSentence = v1Sentences.find((s) => s.text.includes('所有权模型'))!
    const otherSentence = v1Sentences.find((s) => s.text.includes('微服务并不是'))!
    expect(targetSentence).toBeDefined()
    expect(otherSentence).toBeDefined()

    const badHashRes = await app.request('/api/articles/art_1/annotations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bob },
      body: JSON.stringify({
        revision_seq: 1,
        sentence_index: targetSentence.index,
        sentence_hash: '0123456789abcdef',
        stance: 'agree',
        reason: 'hash mismatch should fail',
      }),
    })
    expect(badHashRes.status).toBe(400)

    const badIdxRes = await app.request('/api/articles/art_1/annotations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bob },
      body: JSON.stringify({
        revision_seq: 1,
        sentence_index: 999,
        sentence_hash: targetSentence.hash,
        stance: 'agree',
      }),
    })
    expect(badIdxRes.status).toBe(400)

    const ann1Res = await app.request('/api/articles/art_1/annotations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bob },
      body: JSON.stringify({
        revision_seq: 1,
        sentence_index: targetSentence.index,
        sentence_hash: targetSentence.hash,
        stance: 'agree',
        reason: '编译期暴露竞争确实省心',
      }),
    })
    expect(ann1Res.status).toBe(201)
    const ann1Json = (await ann1Res.json()) as {
      annotation: { annotation_id: string; sentence_text: string; sentence_hash: string }
      sentenceAggregate: SentenceAggregate
      seq: number
      event_hash: string
    }
    expect(ann1Json.annotation.sentence_text).toBe(targetSentence.text)
    expect(ann1Json.sentenceAggregate.agree).toBe(1)
    expect(ann1Json.sentenceAggregate.agreeRatio).toBe(1)

    // Create second annotation on another sentence (to test cross-annotation reply_to_id rejection!)
    const ann2Res = await app.request('/api/articles/art_1/annotations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: carol },
      body: JSON.stringify({
        revision_seq: 1,
        sentence_index: otherSentence.index,
        sentence_hash: otherSentence.hash,
        stance: 'argue',
        reason: '大团队边界清晰时微服务很有价值',
      }),
    })
    expect(ann2Res.status).toBe(201)
    const ann2Id = ((await ann2Res.json()) as { annotation: { annotation_id: string } }).annotation
      .annotation_id
    const ann1Id = ann1Json.annotation.annotation_id

    // 3. Threaded replies + cross-annotation reply_to_id -> 400
    const rep1Res = await app.request(`/api/annotations/${ann1Id}/replies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: carol },
      body: JSON.stringify({ body_md: '同感，尤其是多线程异步场景。' }),
    })
    expect(rep1Res.status).toBe(201)
    const rep1Id = ((await rep1Res.json()) as { reply: { reply_id: string } }).reply.reply_id

    // Valid nested reply on same annotation
    const rep2Res = await app.request(`/api/annotations/${ann1Id}/replies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alice },
      body: JSON.stringify({ reply_to_id: rep1Id, body_md: '谢谢认同，特别是 channel 模型。' }),
    })
    expect(rep2Res.status).toBe(201)

    // Invalid cross-annotation reply_to_id -> MUST return 400!
    const badReplyToRes = await app.request(`/api/annotations/${ann2Id}/replies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bob },
      body: JSON.stringify({ reply_to_id: rep1Id, body_md: '试图跨批注引用' }),
    })
    expect(badReplyToRes.status).toBe(400)

    // 4. Reactions toggle on annotation and reply (active true -> false)
    const rxOnRes = await app.request('/api/reactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alice },
      body: JSON.stringify({
        target_type: 'annotation',
        target_id: ann1Id,
        emoji: 'rocket',
        active: true,
      }),
    })
    expect(rxOnRes.status).toBe(201)
    const rxOnJson = (await rxOnRes.json()) as { reactions: ReactionSummary }
    expect(rxOnJson.reactions.rocket?.count).toBe(1)
    expect(rxOnJson.reactions.rocket?.users).toEqual([2001])

    const rxOffRes = await app.request('/api/reactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alice },
      body: JSON.stringify({
        target_type: 'annotation',
        target_id: ann1Id,
        emoji: 'rocket',
        active: false,
      }),
    })
    expect(rxOffRes.status).toBe(201)
    const rxOffJson = (await rxOffRes.json()) as { reactions: ReactionSummary }
    expect(rxOffJson.reactions.rocket).toBeUndefined()

    const rxReplyRes = await app.request('/api/reactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bob },
      body: JSON.stringify({
        target_type: 'reply',
        target_id: rep1Id,
        emoji: 'heart',
        active: true,
      }),
    })
    expect(rxReplyRes.status).toBe(201)

    // 5. Revisions: non-author -> 403, author -> 201, old ?revision= still readable & annotations stay anchored by hash
    const nonAuthorRev = await app.request('/api/articles/art_1/revisions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bob },
      body: JSON.stringify({
        body_md: bodyV2,
        message: '非作者试图修改',
      }),
    })
    expect(nonAuthorRev.status).toBe(403)

    const authorRev = await app.request('/api/articles/art_1/revisions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alice },
      body: JSON.stringify({
        title: 'Rust 与模块化单体的架构思考（修订版）',
        body_md: bodyV2,
        message: '新增压测先行原则',
      }),
    })
    expect(authorRev.status).toBe(201)
    const revJson = (await authorRev.json()) as { revision: RevisionRecord; seq: number }
    const rev2Seq = revJson.seq

    // Fetch latest revision vs historical revision=1
    const latestDetailRes = await app.request('/api/articles/art_1')
    expect(latestDetailRes.status).toBe(200)
    const latestDetail = (await latestDetailRes.json()) as {
      article: ArticleState
      revision: RevisionRecord
      sentenceAggregates: SentenceAggregate[]
      annotations: Array<{ annotation_id: string }>
      replies: Array<{ reply_id: string }>
      forks: ArticleCardDto[]
    }
    expect(latestDetail.revision.seq).toBe(rev2Seq)
    expect(latestDetail.revision.body_md).toContain('压测必须先于重写')
    // Cross-revision re-anchor: targetSentence hash from V1 is still in V2 and present in sentenceAggregates
    const v2Target = extractSentences(bodyV2).find((s) => s.text.includes('所有权模型'))!
    expect(v2Target.hash).toBe(targetSentence.hash)
    expect(
      latestDetail.sentenceAggregates.find((a) => a.sentence_hash === v2Target.hash)?.comment_count,
    ).toBe(3) // 1 annotation + 2 replies

    const oldDetailRes = await app.request('/api/articles/art_1?revision=1')
    expect(oldDetailRes.status).toBe(200)
    const oldDetail = (await oldDetailRes.json()) as { revision: RevisionRecord }
    expect(oldDetail.revision.seq).toBe(1)
    expect(oldDetail.revision.body_md).not.toContain('压测必须先于重写')

    // 6. Fork (empty body clones latest revision) & verify source/forks linkage
    const forkRes = await app.request('/api/articles/art_1/fork', {
      method: 'POST',
      headers: { Cookie: bob },
    })
    expect(forkRes.status).toBe(201)
    const forked = (await forkRes.json()) as {
      article: ArticleState
      source: ArticleCardDto
      seq: number
      event_hash: string
    }
    expect(forked.article.forked_from).toEqual({ article_id: 'art_1', revision_seq: rev2Seq })
    expect(forked.source.article_id).toBe('art_1')

    const forkDetailRes = await app.request(`/api/articles/${forked.article.article_id}`)
    const forkDetail = (await forkDetailRes.json()) as { source?: ArticleCardDto }
    expect(forkDetail.source?.article_id).toBe('art_1')

    const origAfterFork = (await (await app.request('/api/articles/art_1')).json()) as {
      forks: ArticleCardDto[]
    }
    expect(origAfterFork.forks.map((f) => f.article_id)).toContain(forked.article.article_id)

    // 7. Star toggle (true -> false -> true)
    const starOn = await app.request('/api/articles/art_1/star', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bob },
      body: JSON.stringify({ starred: true }),
    })
    expect(starOn.status).toBe(201)
    expect(((await starOn.json()) as { star_count: number }).star_count).toBe(1)

    const starOff = await app.request('/api/articles/art_1/star', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bob },
      body: JSON.stringify({ starred: false }),
    })
    expect(starOff.status).toBe(201)
    expect(((await starOff.json()) as { star_count: number }).star_count).toBe(0)

    await app.request('/api/articles/art_1/star', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: carol },
      body: JSON.stringify({ starred: true }),
    })

    // 8. Issues & Discussions: open, filter by kind, comment, reaction, unauthorized close (403), authorized close (201)
    const openIssRes = await app.request('/api/articles/art_1/issues', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bob },
      body: JSON.stringify({
        kind: 'issue',
        title: '建议补充压测机器规格',
        body_md: '没有 CPU 核数和内存限制的话很难复现延迟数据。',
      }),
    })
    expect(openIssRes.status).toBe(201)
    const issueId = ((await openIssRes.json()) as { issue: IssueState }).issue.issue_id

    const openDiscRes = await app.request('/api/articles/art_1/issues', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: carol },
      body: JSON.stringify({
        kind: 'discussion',
        title: '团队多大适合拆微服务？',
        body_md: '大家在 30 人以下团队踩过什么坑？',
      }),
    })
    expect(openDiscRes.status).toBe(201)

    const issuesOnly = (await (
      await app.request('/api/articles/art_1/issues?kind=issue')
    ).json()) as { items: IssueState[]; total: number }
    expect(issuesOnly.total).toBe(1)
    expect(issuesOnly.items[0].kind).toBe('issue')

    const discOnly = (await (
      await app.request('/api/articles/art_1/issues?kind=discussion')
    ).json()) as { items: IssueState[]; total: number }
    expect(discOnly.total).toBe(1)
    expect(discOnly.items[0].kind).toBe('discussion')

    const commentRes = await app.request(`/api/issues/${issueId}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alice },
      body: JSON.stringify({ body_md: '收到，8 核 16GB 容器压测，下个版本补上！' }),
    })
    expect(commentRes.status).toBe(201)
    const commentId = ((await commentRes.json()) as { comment: { comment_id: string } }).comment
      .comment_id

    // Reaction on issue & issue_comment
    expect(
      (
        await app.request('/api/reactions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: carol },
          body: JSON.stringify({
            target_type: 'issue',
            target_id: issueId,
            emoji: '+1',
            active: true,
          }),
        })
      ).status,
    ).toBe(201)
    expect(
      (
        await app.request('/api/reactions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: bob },
          body: JSON.stringify({
            target_type: 'issue_comment',
            target_id: commentId,
            emoji: 'hooray',
            active: true,
          }),
        })
      ).status,
    ).toBe(201)

    // Unrelated user (carol) cannot close bob's issue on alice's article -> 403
    const forbiddenClose = await app.request(`/api/issues/${issueId}/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: carol },
      body: JSON.stringify({ state: 'closed' }),
    })
    expect(forbiddenClose.status).toBe(403)

    // Article author (alice) CAN close issue -> 201
    const authorClose = await app.request(`/api/issues/${issueId}/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alice },
      body: JSON.stringify({ state: 'closed' }),
    })
    expect(authorClose.status).toBe(201)
    expect(((await authorClose.json()) as { issue: IssueState }).issue.state).toBe('closed')

    // GET /api/issues/:id returns full issue with comments & reactions
    const getIssueRes = await app.request(`/api/issues/${issueId}`)
    expect(getIssueRes.status).toBe(200)
    const getIssueJson = (await getIssueRes.json()) as { issue: IssueState }
    expect(getIssueJson.issue.state).toBe('closed')
    expect(getIssueJson.issue.comments.length).toBe(1)
    expect(getIssueJson.issue.reactions['+1']?.count).toBe(1)
    expect(getIssueJson.issue.comments[0].reactions.hooray?.count).toBe(1)

    // 9. Raw Markdown download with YAML front matter & safe ASCII Content-Disposition
    const rawRes = await app.request('/api/articles/art_1/raw')
    expect(rawRes.status).toBe(200)
    expect(rawRes.headers.get('content-type')).toContain('text/markdown')
    const disposition = rawRes.headers.get('content-disposition') ?? ''
    expect(disposition).toMatch(/^attachment; filename="[a-z0-9_-]+\.md"/)
    const rawText = await rawRes.text()
    expect(rawText.startsWith('---\n')).toBe(true)
    expect(rawText).toContain('title: "Rust 与模块化单体的架构思考（修订版）"')
    expect(rawText).toContain('author: "alice-author"')
    expect(rawText).toContain('article_id: "art_1"')
    expect(rawText).toContain(`revision_seq: ${rev2Seq}`)
    expect(rawText).toContain(`event_hash: "${revJson.revision.event_hash}"`)
    expect(rawText).toContain('source_url: "http://localhost:8080/#/a/art_1"')
    expect(rawText).toContain('压测必须先于重写')

    // Raw download for historical revision=1
    const rawV1Res = await app.request('/api/articles/art_1/raw?revision=1')
    expect(rawV1Res.status).toBe(200)
    const rawV1Text = await rawV1Res.text()
    expect(rawV1Text).toContain('revision_seq: 1')
    expect(rawV1Text).toContain('source_url: "http://localhost:8080/#/a/art_1?revision=1"')
    expect(rawV1Text).not.toContain('压测必须先于重写')

    // 10. Chain status & full exported ledger verification
    const statusRes = await app.request('/api/chain/status')
    expect(statusRes.status).toBe(200)
    const statusJson = (await statusRes.json()) as {
      stats: { totalArticles: number; totalAnnotations: number; totalIssues: number }
    }
    expect(statusJson.stats.totalArticles).toBe(2)
    expect(statusJson.stats.totalAnnotations).toBe(2)
    expect(statusJson.stats.totalIssues).toBe(2)

    const exportRes = await app.request('/api/ledger/export')
    expect(exportRes.status).toBe(200)
    const exported = (await exportRes.json()) as {
      genesis: GenesisBlock
      head: HeadPointer
      entries: LedgerEntry[]
    }
    const verified = await verifyLedgerChain(exported.genesis, exported.entries, exported.head)
    expect(verified.status).toBe('VERIFIED')
    expect(verified.errors).toEqual([])
    expect(verified.verifiedCount).toBe(exported.entries.length)
  })

  it('sorts feed by recommend / hot / latest, supports search & tag filter, and handles pure-Chinese raw slug cleanly', async () => {
    const { app } = await buildTestApp()
    const u1 = await loginDev(app, 3001, 'writer-one')
    const u2 = await loginDev(app, 3002, 'writer-two')
    const u3 = await loginDev(app, 3003, 'writer-three')

    // Article A: pure Chinese title, will receive 2 stars (recommend leader: 2*2 = 4)
    const bodyA = '第一篇文章正文足够二十个字符。这里有一句可批注的观点。'
    const aRes = await app.request('/api/articles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u1 },
      body: JSON.stringify({
        title: '纯中文标题的高星文章',
        summary: '高星摘要关键字alpha',
        body_md: bodyA,
        tags: ['架构', '数据库'],
      }),
    })
    const artA = ((await aRes.json()) as { article: ArticleState }).article.article_id

    // Article B: will receive 1 annotation + 3 replies (hot leader: 1 + 3 + 0 = 4; recommend: 0 + 1 = 1)
    const bodyB = '第二篇文章正文足够二十个字符。这里讨论分布式一致性协议。'
    const bRes = await app.request('/api/articles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u2 },
      body: JSON.stringify({
        title: '热议讨论最多的文章',
        summary: '热议摘要关键字beta',
        body_md: bodyB,
        tags: ['分布式'],
      }),
    })
    const artB = ((await bRes.json()) as { article: ArticleState }).article.article_id

    // Article C: newest, zero engagement
    const cRes = await app.request('/api/articles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u3 },
      body: JSON.stringify({
        title: '最新发布但暂无互动的文章',
        summary: '最新摘要',
        body_md: '第三篇文章正文足够二十个字符，测试最新排序。',
        tags: ['Rust'],
      }),
    })
    const artC = ((await cRes.json()) as { article: ArticleState }).article.article_id

    // Give A 2 stars -> recommend score base = 4, hot = 2
    await app.request(`/api/articles/${artA}/star`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u2 },
      body: JSON.stringify({ starred: true }),
    })
    await app.request(`/api/articles/${artA}/star`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u3 },
      body: JSON.stringify({ starred: true }),
    })

    // Give B 1 annotation + 3 replies -> hot score = 4, recommend base = 1
    const sB = extractSentences(bodyB)[0]!
    const annBRes = await app.request(`/api/articles/${artB}/annotations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: u1 },
      body: JSON.stringify({
        revision_seq: Number(artB.replace('art_', '')),
        sentence_index: sB.index,
        sentence_hash: sB.hash,
        stance: 'agree',
      }),
    })
    const annBId = ((await annBRes.json()) as { annotation: { annotation_id: string } }).annotation
      .annotation_id
    for (let i = 0; i < 3; i++) {
      await app.request(`/api/annotations/${annBId}/replies`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: u3 },
        body: JSON.stringify({ body_md: `热议回复 #${i + 1}` }),
      })
    }

    const latest = (await (await app.request('/api/articles?tab=latest')).json()) as {
      items: ArticleCardDto[]
    }
    expect(latest.items.map((x) => x.article_id)).toEqual([artC, artB, artA])

    const hot = (await (await app.request('/api/articles?tab=hot')).json()) as {
      items: ArticleCardDto[]
    }
    expect(hot.items[0].article_id).toBe(artB)
    expect(hot.items[1].article_id).toBe(artA)

    const recommend = (await (await app.request('/api/articles?tab=recommend')).json()) as {
      items: ArticleCardDto[]
    }
    expect(recommend.items[0].article_id).toBe(artA)

    // Filter by tag & search q & pagination
    const byTag = (await (
      await app.request('/api/articles?tag=%E5%88%86%E5%B8%83%E5%BC%8F')
    ).json()) as { items: ArticleCardDto[]; total: number }
    expect(byTag.total).toBe(1)
    expect(byTag.items[0].article_id).toBe(artB)

    const bySearch = (await (await app.request('/api/articles?q=alpha')).json()) as {
      items: ArticleCardDto[]
      total: number
    }
    expect(bySearch.total).toBe(1)
    expect(bySearch.items[0].article_id).toBe(artA)

    const paged = (await (
      await app.request('/api/articles?tab=latest&page=1&limit=2')
    ).json()) as { items: ArticleCardDto[]; total: number; hasMore: boolean }
    expect(paged.items.length).toBe(2)
    expect(paged.total).toBe(3)
    expect(paged.hasMore).toBe(true)

    // Pure Chinese title raw download falls back cleanly to ASCII article_id slug
    const rawA = await app.request(`/api/articles/${artA}/raw`)
    expect(rawA.status).toBe(200)
    expect(rawA.headers.get('content-disposition')).toContain(`filename="${artA}.md"`)
  })

  it('validates schema BEFORE consuming article.create quota and enforces 5/h limit with 429', async () => {
    const { app } = await buildTestApp()
    const author = await loginDev(app, 4001, 'quota-author')

    // 6 invalid requests must return 400 and NEVER burn quota
    for (let i = 0; i < 6; i++) {
      const bad = await app.request('/api/articles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: author },
        body: JSON.stringify({ title: 'x', summary: '', body_md: 'too short', tags: [] }),
      })
      expect(bad.status).toBe(400)
    }

    // 5 valid articles succeed
    for (let i = 1; i <= 5; i++) {
      const ok = await app.request('/api/articles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: author },
        body: JSON.stringify({
          title: `限流测试文章第 ${i} 篇`,
          summary: '',
          body_md: `这是第 ${i} 篇用于验证每小时五篇限流的合法正文内容。`,
          tags: ['测试'],
        }),
      })
      expect(ok.status).toBe(201)
    }

    // 6th article within the hour returns 429 with Retry-After
    const blocked = await app.request('/api/articles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: author },
      body: JSON.stringify({
        title: '第六篇应被限流拦截',
        summary: '',
        body_md: '这篇合法文章应当触发 article.create 每小时 5 次的限流保护。',
        tags: ['测试'],
      }),
    })
    expect(blocked.status).toBe(429)
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0)
  })

  it('supports v2.1 weighted voting, /api/me vote_weight, self-vote 403, redacted 410, DTO fields & recommend weighting', async () => {
    const keypair = await generateEd25519Keypair()
    const genesis: GenesisBlock = {
      protocol_version: 1,
      chain_id: 'ireport-v21-test',
      repo_hint: 'test/ireport-ledger',
      created_at: '2026-12-29T00:00:00.000Z',
      default_governance: { ...DEFAULT_GOVERNANCE },
      compliance_maintainers: [
        {
          github_id: 9901,
          github_login: 'ops-maintainer',
          ed25519_public_key_hex: keypair.publicKeyHex,
        },
      ],
    }

    const { app, ledger, store } = await buildTestApp({
      weightPolicy: 'v2-reputation',
      defaultGenesis: genesis,
    })

    // Unauthenticated /api/me & /api/auth/me return user: null, vote_weight: null
    const anonMeRes = await app.request('/api/me')
    expect(anonMeRes.status).toBe(200)
    const anonMe = (await anonMeRes.json()) as { user: null; vote_weight: null }
    expect(anonMe.user).toBeNull()
    expect(anonMe.vote_weight).toBeNull()

    const authorCookie = await loginDev(app, 5001, 'article-owner', {
      github_created_at: '2023-01-01T00:00:00Z',
      github_public_repos: 15,
      github_followers: 25,
    })
    const veteranCookie = await loginDev(app, 5002, 'veteran-voter', {
      github_created_at: '2012-01-01T00:00:00Z',
      github_public_repos: 120,
      github_followers: 1500,
    })
    const rookieCookie = await loginDev(app, 5003, 'rookie-voter', {
      github_created_at: new Date().toISOString(),
      github_public_repos: 0,
      github_followers: 0,
    })

    // Add 1 valid AI attestation + 1 expired AI attestation for veteran-voter
    const veteranActor: ActorSnapshot = {
      github_id: 5002,
      github_login: 'veteran-voter',
      avatar_url: 'https://avatars.githubusercontent.com/u/5002?v=4',
      github_created_at: '2012-01-01T00:00:00Z',
      github_public_repos: 120,
      github_followers: 1500,
    }
    await ledger.append(veteranActor, 'identity.attested', () => ({
      provider: 'openai_codex',
      tier: 'pro',
      proof_commitment: 'sha256:valid-codex',
      expires_at: new Date(Date.now() + 365 * 86_400_000).toISOString(),
    }))
    await ledger.append(veteranActor, 'identity.attested', () => ({
      provider: 'google_gemini',
      tier: 'ai-pro',
      proof_commitment: 'sha256:expired-gemini',
      expires_at: new Date(Date.now() - 86_400_000).toISOString(),
    }))

    // Verify /api/me & /api/auth/me vote_weight for veteran (4.0) vs rookie (1.0)
    const vetMeRes = await app.request('/api/me', { headers: { Cookie: veteranCookie } })
    expect(vetMeRes.status).toBe(200)
    const vetMe = (await vetMeRes.json()) as {
      user: ActorSnapshot
      vote_weight: {
        policy_id: string
        policy_label: string
        weight: number
        breakdown: Record<string, number>
      }
    }
    const vetAuthMe = (await (
      await app.request('/api/auth/me', { headers: { Cookie: veteranCookie } })
    ).json()) as typeof vetMe
    expect(vetMe.vote_weight.policy_id).toBe('v2-reputation')
    expect(vetMe.vote_weight.policy_label).toBe('v2 声誉加权')
    expect(vetMe.vote_weight.weight).toBe(4)
    expect(vetMe.vote_weight.breakdown.ai_attestations).toBe(1)
    expect(vetAuthMe.vote_weight.weight).toBe(vetMe.vote_weight.weight)

    const rookieMe = (await (
      await app.request('/api/me', { headers: { Cookie: rookieCookie } })
    ).json()) as typeof vetMe
    expect(rookieMe.vote_weight.weight).toBe(1)

    // Create two articles by article-owner
    const body1 = '第一句是用于测试加权句子评议的核心论点。第二句补充上下文。'
    const a1Res = await app.request('/api/articles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
      body: JSON.stringify({
        title: '加权投票测试文章甲',
        summary: '用于验证赞同反对改票撤回与推荐排序',
        body_md: body1,
        tags: ['Rust'],
      }),
    })
    expect(a1Res.status).toBe(201)
    const art1Id = ((await a1Res.json()) as { article: ArticleState }).article.article_id

    const a2Res = await app.request('/api/articles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
      body: JSON.stringify({
        title: '加权投票测试文章乙（将被脱敏）',
        summary: '用于验证脱敏文章投票返回 410 与推荐对比',
        body_md: '这是一篇用来测试推荐排序对比以及合规脱敏后 410 状态码的文章正文。',
        tags: ['Rust'],
      }),
    })
    expect(a2Res.status).toBe(201)
    const art2Created = (await a2Res.json()) as { article: ArticleState; seq: number }
    const art2Id = art2Created.article.article_id

    // Unauthenticated vote -> 401
    expect(
      (
        await app.request(`/api/articles/${art1Id}/vote`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stance: 'up' }),
        })
      ).status,
    ).toBe(401)

    // Invalid stance -> 400
    expect(
      (
        await app.request(`/api/articles/${art1Id}/vote`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: veteranCookie },
          body: JSON.stringify({ stance: 'invalid' }),
        })
      ).status,
    ).toBe(400)

    // Non-existent article -> 404
    expect(
      (
        await app.request('/api/articles/art_9999/vote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: veteranCookie },
          body: JSON.stringify({ stance: 'up' }),
        })
      ).status,
    ).toBe(404)

    // Author self-vote -> 403 SELF_VOTE_FORBIDDEN
    const selfVoteRes = await app.request(`/api/articles/${art1Id}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: authorCookie },
      body: JSON.stringify({ stance: 'up' }),
    })
    expect(selfVoteRes.status).toBe(403)
    const selfVoteJson = (await selfVoteRes.json()) as { error: string; code?: string }
    expect(selfVoteJson.code).toBe('SELF_VOTE_FORBIDDEN')

    // Veteran votes 'up' (+4.0), rookie votes 'down' (-1.0) => score = +3.0
    const vetVoteRes = await app.request(`/api/articles/${art1Id}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: veteranCookie },
      body: JSON.stringify({ stance: 'up' }),
    })
    expect(vetVoteRes.status).toBe(201)
    const vetVoteJson = (await vetVoteRes.json()) as {
      ok: boolean
      seq: number
      vote: {
        vote_up_weight: number
        vote_down_weight: number
        vote_up_count: number
        vote_down_count: number
        vote_score: number
        viewer_vote: 'up' | 'down' | null
      }
    }
    expect(vetVoteJson.ok).toBe(true)
    expect(vetVoteJson.vote).toEqual({
      vote_up_weight: 4,
      vote_down_weight: 0,
      vote_up_count: 1,
      vote_down_count: 0,
      vote_score: 4,
      viewer_vote: 'up',
    })

    const rookieVoteRes = await app.request(`/api/articles/${art1Id}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: rookieCookie },
      body: JSON.stringify({ stance: 'down' }),
    })
    expect(rookieVoteRes.status).toBe(201)
    const rookieVoteJson = (await rookieVoteRes.json()) as typeof vetVoteJson
    expect(rookieVoteJson.vote).toEqual({
      vote_up_weight: 4,
      vote_down_weight: 1,
      vote_up_count: 1,
      vote_down_count: 1,
      vote_score: 3,
      viewer_vote: 'down',
    })

    // Check GET /api/articles (recommend tab ranks art1 above art2 due to +2*vote_score) & viewer_vote per caller
    const vetList = (await (
      await app.request('/api/articles?tab=recommend', { headers: { Cookie: veteranCookie } })
    ).json()) as { items: ArticleCardDto[] }
    expect(vetList.items[0].article_id).toBe(art1Id)
    expect(vetList.items[0].vote_up_weight).toBe(4)
    expect(vetList.items[0].vote_down_weight).toBe(1)
    expect(vetList.items[0].vote_score).toBe(3)
    expect(vetList.items[0].viewer_vote).toBe('up')

    const anonList = (await (await app.request('/api/articles?tab=recommend')).json()) as {
      items: ArticleCardDto[]
    }
    expect(anonList.items[0].viewer_vote).toBeNull()

    // Check GET /api/articles/:id includes vote fields + viewer_vote + weighted sentence annotations
    const s0 = extractSentences(body1)[0]!
    await app.request(`/api/articles/${art1Id}/annotations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: veteranCookie },
      body: JSON.stringify({
        revision_seq: Number(art1Id.replace('art_', '')),
        sentence_index: s0.index,
        sentence_hash: s0.hash,
        stance: 'agree',
        reason: '高票权赞同',
      }),
    })
    await app.request(`/api/articles/${art1Id}/annotations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: rookieCookie },
      body: JSON.stringify({
        revision_seq: Number(art1Id.replace('art_', '')),
        sentence_index: s0.index,
        sentence_hash: s0.hash,
        stance: 'argue',
        reason: '低票权反对',
      }),
    })

    const detailForRookie = (await (
      await app.request(`/api/articles/${art1Id}`, { headers: { Cookie: rookieCookie } })
    ).json()) as {
      article: ArticleState & { viewer_vote: 'up' | 'down' | null }
      viewer_vote: 'up' | 'down' | null
      sentenceAggregates: SentenceAggregate[]
      annotations: AnnotationState[]
    }
    expect(detailForRookie.viewer_vote).toBe('down')
    expect(detailForRookie.article.viewer_vote).toBe('down')
    expect(detailForRookie.article.vote_score).toBe(3)
    expect(detailForRookie.sentenceAggregates[0].agreeWeight).toBe(4)
    expect(detailForRookie.sentenceAggregates[0].argueWeight).toBe(1)
    expect(detailForRookie.sentenceAggregates[0].agreeRatio).toBeCloseTo(0.8, 4)
    expect(detailForRookie.annotations.map((a) => a.weight)).toEqual([4, 1])

    // Change vote (veteran switches up -> down => score = -5) then withdraw (none => score = -1)
    const switchRes = await app.request(`/api/articles/${art1Id}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: veteranCookie },
      body: JSON.stringify({ stance: 'down' }),
    })
    expect(switchRes.status).toBe(201)
    expect(((await switchRes.json()) as typeof vetVoteJson).vote).toEqual({
      vote_up_weight: 0,
      vote_down_weight: 5,
      vote_up_count: 0,
      vote_down_count: 2,
      vote_score: -5,
      viewer_vote: 'down',
    })

    const withdrawRes = await app.request(`/api/articles/${art1Id}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: veteranCookie },
      body: JSON.stringify({ stance: 'none' }),
    })
    expect(withdrawRes.status).toBe(201)
    expect(((await withdrawRes.json()) as typeof vetVoteJson).vote).toEqual({
      vote_up_weight: 0,
      vote_down_weight: 1,
      vote_up_count: 0,
      vote_down_count: 1,
      vote_score: -1,
      viewer_vote: null,
    })

    // Redact art2 via compliance tombstone -> voting on redacted article MUST return 410
    await executeComplianceTombstone({
      store,
      targetSeq: art2Created.seq,
      reasonCode: 'pii_redaction',
      publicNote: 'Test redaction for 410 article vote check',
      redactedFields: ['body_md'],
      maintainer: {
        github_id: 9901,
        github_login: 'ops-maintainer',
        avatar_url: 'https://avatars.githubusercontent.com/u/9901?v=4',
        github_created_at: '2018-01-01T00:00:00Z',
        github_public_repos: 10,
        github_followers: 20,
      },
      privateKeyPkcs8Base64: keypair.privateKeyPkcs8Base64,
    })
    await ledger.syncFromStore()

    const redactedVoteRes = await app.request(`/api/articles/${art2Id}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: veteranCookie },
      body: JSON.stringify({ stance: 'up' }),
    })
    expect(redactedVoteRes.status).toBe(410)

    // Verify v1-uniform policy mode via /api/me returns weight 1
    const { app: uniformApp } = await buildTestApp({ weightPolicy: 'v1-uniform' })
    const uniformCookie = await loginDev(uniformApp, 5002, 'veteran-voter', {
      github_created_at: '2012-01-01T00:00:00Z',
      github_public_repos: 120,
      github_followers: 1500,
    })
    const uniformMe = (await (
      await uniformApp.request('/api/me', { headers: { Cookie: uniformCookie } })
    ).json()) as typeof vetMe
    expect(uniformMe.vote_weight.policy_id).toBe('v1-uniform')
    expect(uniformMe.vote_weight.weight).toBe(1)
  })
})

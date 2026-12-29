import path from 'node:path'
import {
  extractSentences,
  getWeightPolicy,
  verifyLedgerChain,
  type ActorSnapshot,
  type AnnotationStance,
  type ArticleVoteStance,
  type AttestationProvider,
  type ReactionEmoji,
  type ReactionTargetType,
  type Sentence,
} from '@ireport/core'
import { DEV_PERSONAS } from '../apps/server/src/auth/github-oauth.js'
import { LocalGitLedgerStore } from '../apps/server/src/ledger/local-git-store.js'
import { LedgerService } from '../apps/server/src/ledger/store.js'

const SEED_ACTORS: ActorSnapshot[] = [
  ...DEV_PERSONAS,
  {
    github_id: 10005,
    github_login: 'llm-bench-ops',
    avatar_url: 'https://avatars.githubusercontent.com/u/14957082?v=4',
    github_created_at: '2023-09-01T00:00:00Z',
    github_public_repos: 44,
    github_followers: 192,
  },
  {
    github_id: 10006,
    github_login: 'sec-zero-day',
    avatar_url: 'https://avatars.githubusercontent.com/u/4223?v=4',
    github_created_at: '2015-03-19T00:00:00Z',
    github_public_repos: 85,
    github_followers: 410,
  },
  {
    github_id: 10007,
    github_login: 'db-kernel-wu',
    avatar_url: 'https://avatars.githubusercontent.com/u/66577?v=4',
    github_created_at: '2025-07-01T00:00:00Z',
    github_public_repos: 9,
    github_followers: 18,
  },
  {
    github_id: 10008,
    github_login: 'fe-glass-lin',
    avatar_url: 'https://avatars.githubusercontent.com/u/499550?v=4',
    github_created_at: '2026-10-15T00:00:00Z',
    github_public_repos: 1,
    github_followers: 2,
  },
]

function findSentence(md: string, needle: string): Sentence {
  const sentences = extractSentences(md)
  const hit = sentences.find((s) => s.text.includes(needle))
  if (!hit) {
    throw new Error(`[seed] Could not locate sentence matching "${needle}"`)
  }
  return hit
}

async function main() {
  const dir = path.resolve(process.env.LOCAL_LEDGER_DIR ?? '.local-ledger')
  const store = new LocalGitLedgerStore(dir)
  const ledger = new LedgerService(store, {
    weightPolicy: getWeightPolicy(process.env.WEIGHT_POLICY ?? 'v2-reputation'),
  })
  await ledger.init()

  if (ledger.getHead().latest_seq > 0) {
    console.log(
      `[seed] Ledger already contains ${ledger.getHead().latest_seq} events at ${dir}; skipping.`,
    )
    return
  }

  const [linus, ada, k8s, rust, bench, sec, dbWu, feLin] = SEED_ACTORS

  const attest = async (
    actor: ActorSnapshot,
    provider: Exclude<AttestationProvider, 'github_profile'>,
    tier: string,
    daysFromNow: number,
  ) => {
    const expires_at = new Date(Date.now() + daysFromNow * 86_400_000).toISOString()
    await ledger.append(actor, 'identity.attested', (seq) => ({
      provider,
      tier,
      proof_commitment: `sha256:seed-${actor.github_id}-${provider}-${seq}`,
      expires_at,
    }))
  }

  const vote = async (
    actor: ActorSnapshot,
    article_id: string,
    stance: ArticleVoteStance,
  ) => {
    await ledger.append(actor, 'article.voted', () => ({ article_id, stance }))
  }

  // =========================================================================
  // Seed AI Developer Attestations (covering all 3 AI providers + expired records)
  // =========================================================================
  // linus-geek: 3 active AI providers (hits 6.0 cap)
  await attest(linus, 'openai_codex', 'pro', 365)
  await attest(linus, 'google_gemini', 'ai-pro', 365)
  await attest(linus, 'anthropic_claude', 'max', 365)
  // ada-auditor: 2 active + 1 expired (expired google_gemini must NOT count)
  await attest(ada, 'openai_codex', 'plus', 300)
  await attest(ada, 'anthropic_claude', 'pro', 300)
  await attest(ada, 'google_gemini', 'ai-pro', -45)
  // k8s-nightowl: 1 active provider
  await attest(k8s, 'google_gemini', 'ai-pro', 180)
  // llm-bench-ops: 1 active provider
  await attest(bench, 'openai_codex', 'pro', 240)
  // sec-zero-day: 2 active providers
  await attest(sec, 'anthropic_claude', 'max', 300)
  await attest(sec, 'google_gemini', 'ai-pro', 300)
  // fe-glass-lin: 1 expired provider only (must yield 0 AI bonus)
  await attest(feLin, 'openai_codex', 'plus', -60)

  const star = async (actor: ActorSnapshot, article_id: string, starred = true) => {
    await ledger.append(actor, 'article.starred', () => ({ article_id, starred }))
  }

  const react = async (
    actor: ActorSnapshot,
    target_type: ReactionTargetType,
    target_id: string,
    emoji: ReactionEmoji,
    active = true,
  ) => {
    await ledger.append(actor, 'reaction.toggled', () => ({
      target_type,
      target_id,
      emoji,
      active,
    }))
  }

  const annotate = async (
    actor: ActorSnapshot,
    article_id: string,
    revision_seq: number,
    md: string,
    needle: string,
    stance: AnnotationStance,
    reason?: string,
  ): Promise<string> => {
    const sentence = findSentence(md, needle)
    const committed = await ledger.append(actor, 'sentence.annotated', (seq) => ({
      annotation_id: `ann_${seq}`,
      article_id,
      revision_seq,
      sentence_index: sentence.index,
      sentence_hash: sentence.hash,
      sentence_text: sentence.text.slice(0, 500),
      stance,
      ...(reason ? { reason } : {}),
    }))
    return (committed.event.payload as { annotation_id: string }).annotation_id
  }

  const reply = async (
    actor: ActorSnapshot,
    annotation_id: string,
    body_md: string,
    reply_to_id?: string,
  ): Promise<string> => {
    const committed = await ledger.append(actor, 'comment.replied', (seq) => ({
      reply_id: `rep_${seq}`,
      annotation_id,
      ...(reply_to_id ? { reply_to_id } : {}),
      body_md,
    }))
    return (committed.event.payload as { reply_id: string }).reply_id
  }

  const openIssue = async (
    actor: ActorSnapshot,
    article_id: string,
    kind: 'issue' | 'discussion',
    title: string,
    body_md: string,
  ): Promise<string> => {
    const committed = await ledger.append(actor, 'issue.opened', (seq) => ({
      issue_id: `iss_${seq}`,
      article_id,
      kind,
      title,
      body_md,
    }))
    return (committed.event.payload as { issue_id: string }).issue_id
  }

  const commentIssue = async (
    actor: ActorSnapshot,
    issue_id: string,
    body_md: string,
  ): Promise<string> => {
    const committed = await ledger.append(actor, 'issue.commented', (seq) => ({
      comment_id: `ic_${seq}`,
      issue_id,
      body_md,
    }))
    return (committed.event.payload as { comment_id: string }).comment_id
  }

  // =========================================================================
  // Article 1: Rust borrow checker & backend architecture (3 revisions, rich annotations, issues, discussions, forked)
  // =========================================================================
  const art1BodyV1 = `## 为什么说所有权是一种架构约束

过去五年我用 Go 和 Java 写过不少高并发网关，真正写完三个生产级 Rust 服务之后才意识到，借用检查器解决的远不止内存安全。

它强迫你在写第一行代码之前就想清楚数据归属权。凡是需要到处 \`Arc<Mutex<T>>\` 才能过编译的模块，十有八九本身就存在糟糕的状态耦合。

## 真实迁移收益与代价

- 峰值内存从 \`1.8 GB\` 降到 \`210 MB\`，P99 尾延迟不再受 GC 停顿影响。
- 编译期就把 80% 的数据竞争消灭在本地终端，而不是凌晨三点的告警群里。
- 任何业务团队都应该把核心网关无条件重写成 Rust，越早越好。

\`\`\`rust
pub async fn handle_batch(rx: &mut tokio::sync::mpsc::Receiver<Event>) {
    while let Some(ev) = rx.recv().await {
        process_owned(ev); // 所有权单向流动，无共享可变状态
    }
}
\`\`\`

## 结语

好的系统设计本质上是把隐式约定变成显式边界，而 Rust 只是把这个过程提前到了 \`cargo check\` 阶段。`

  const art1BodyV2 = `## 为什么说所有权是一种架构约束

过去五年我用 Go 和 Java 写过不少高并发网关，真正写完三个生产级 Rust 服务之后才意识到，借用检查器解决的远不止内存安全。

它强迫你在写第一行代码之前就想清楚数据归属权。凡是需要到处 \`Arc<Mutex<T>>\` 才能过编译的模块，十有八九本身就存在糟糕的状态耦合。

## 真实迁移收益与代价（补充 8 核压测数据）

在 v1.2 压测环境下（32 并发连接，平均报文 4.5 KB），我们对比了旧版网关与 Rust 重写版本：

- 峰值内存从 \`1.8 GB\` 降到 \`210 MB\`，P99 尾延迟不再受 GC 停顿影响。
- 编译期就把 80% 的数据竞争消灭在本地终端，而不是凌晨三点的告警群里。
- 任何业务团队都应该把核心网关无条件重写成 Rust，越早越好。

\`\`\`rust
pub async fn handle_batch(rx: &mut tokio::sync::mpsc::Receiver<Event>) {
    while let Some(ev) = rx.recv().await {
        process_owned(ev); // 所有权单向流动，无共享可变状态
    }
}
\`\`\`

## 结语

好的系统设计本质上是把隐式约定变成显式边界，而 Rust 只是把这个过程提前到了 \`cargo check\` 阶段。`

  const art1BodyV3 = `## 为什么说所有权是一种架构约束

过去五年我用 Go 和 Java 写过不少高并发网关，真正写完三个生产级 Rust 服务之后才意识到，借用检查器解决的远不止内存安全。

它强迫你在写第一行代码之前就想清楚数据归属权。凡是需要到处 \`Arc<Mutex<T>>\` 才能过编译的模块，十有八九本身就存在糟糕的状态耦合。

## 真实迁移收益与代价（补充 8 核压测数据）

在 v1.2 压测环境下（32 并发连接，平均报文 4.5 KB），我们对比了旧版网关与 Rust 重写版本，也结合了社区评议修正了选型边界：

- 峰值内存从 \`1.8 GB\` 降到 \`210 MB\`，P99 尾延迟不再受 GC 停顿影响。
- 编译期就把 80% 的数据竞争消灭在本地终端，而不是凌晨三点的告警群里。
- 任何业务团队都应该把核心网关无条件重写成 Rust，越早越好。
- 更稳妥的落地路径是先从 CPU/内存热点边界模块切入，再用火焰图验证收益。

\`\`\`rust
pub async fn handle_batch(rx: &mut tokio::sync::mpsc::Receiver<Event>) {
    while let Some(ev) = rx.recv().await {
        process_owned(ev); // 所有权单向流动，无共享可变状态
    }
}
\`\`\`

## 结语

好的系统设计本质上是把隐式约定变成显式边界，而 Rust 只是把这个过程提前到了 \`cargo check\` 阶段。`

  const art1Res = await ledger.append(linus, 'article.created', (seq) => ({
    article_id: `art_${seq}`,
    title: '为什么 Rust 借用检查器彻底改变了我的后端架构观',
    summary:
      '写完三个生产级 Rust 网关后复盘：所有权不仅是内存安全，更是强迫团队拆分隐式共享状态的架构尺子。',
    body_md: art1BodyV1,
    tags: ['Rust', '架构', '系统编程'],
    cover: { palette: 'aurora', emoji: '⚡', layout: 'code' },
  }))
  const art1Id = (art1Res.event.payload as { article_id: string }).article_id
  const art1Rev1 = art1Res.event.seq

  // Annotations on Rev 1 (these sentences remain unchanged in Rev 2 & Rev 3 to showcase cross-revision re-anchoring!)
  // Green sentence (100% agree)
  const ann1A = await annotate(
    rust,
    art1Id,
    art1Rev1,
    art1BodyV1,
    'Arc<Mutex<T>>',
    'agree',
    '这句话太真实了！每次试图给整个 AppState 套一层大锁，借用检查器就会直接逼着你改成消息通道（actor/channel）模式。',
  )
  const ann1B = await annotate(
    dbWu,
    art1Id,
    art1Rev1,
    art1BodyV1,
    'Arc<Mutex<T>>',
    'agree',
    '写存储引擎同样适用，所有权模型天然对应分片无共享（shared-nothing）架构。',
  )
  await annotate(
    sec,
    art1Id,
    art1Rev1,
    art1BodyV1,
    'Arc<Mutex<T>>',
    'agree',
    '而且代码审查时一眼就能看出哪些跨线程边界存在共享可变性。',
  )

  // Threaded replies (楼中楼) on ann1A + reactions on both annotation & replies
  const rep1A1 = await reply(
    ada,
    ann1A,
    '深有同感，我们把共享缓存改成单写协程 + `tokio::sync::watch` 广播后，锁竞争直接归零。',
  )
  const rep1A2 = await reply(
    linus,
    ann1A,
    '没错，`watch` 通道配不可变快照 `Arc<Snapshot>` 是 Rust 网关里最香的模式之一！',
    rep1A1,
  )
  const rep1A3 = await reply(
    k8s,
    ann1A,
    '顺便提醒下，如果快照很大，记得用 `arc-swap` 避免读路径短暂克隆开销。',
    rep1A2,
  )

  await react(linus, 'annotation', ann1A, '+1')
  await react(ada, 'annotation', ann1A, 'heart')
  await react(k8s, 'annotation', ann1A, 'rocket')
  await react(feLin, 'annotation', ann1A, 'hooray')
  await react(bench, 'annotation', ann1A, 'eyes')
  await react(rust, 'annotation', ann1B, '+1')

  await react(rust, 'reply', rep1A1, 'heart')
  await react(linus, 'reply', rep1A1, 'rocket')
  await react(dbWu, 'reply', rep1A1, '+1')
  await react(ada, 'reply', rep1A2, 'hooray')
  await react(rust, 'reply', rep1A2, 'laugh')
  await react(linus, 'reply', rep1A3, '+1')
  await react(sec, 'reply', rep1A3, 'eyes')

  // Mixed sentence (yellow: 2 agree vs 2 argue)
  const ann1Mix1 = await annotate(
    ada,
    art1Id,
    art1Rev1,
    art1BodyV1,
    '峰值内存从',
    'agree',
    '我们线上 Envoy/Rust proxy 对比 Java 网关也有接近 6 倍的内存下降。',
  )
  await annotate(
    k8s,
    art1Id,
    art1Rev1,
    art1BodyV1,
    '峰值内存从',
    'argue',
    '这个对比要看 Go 开了 `GOMEMLIMIT` 没有，很多旧网关只是没调 GC 目标百分比导致虚高。',
  )
  await annotate(
    bench,
    art1Id,
    art1Rev1,
    art1BodyV1,
    '峰值内存从',
    'agree',
    '即使调了 GOMEMLIMIT，零拷贝字节切片在长连接场景下依然省内存。',
  )
  await annotate(
    feLin,
    art1Id,
    art1Rev1,
    art1BodyV1,
    '峰值内存从',
    'argue',
    '建议补上原始 Go 版本的 runtime 参数与 pprof 截图，单看数字容易误导。',
  )
  const rep1Mix = await reply(
    linus,
    ann1Mix1,
    '好建议，我在 v2 修订里补充了 8 核 32 并发的压测口径说明。',
  )
  await react(k8s, 'annotation', ann1Mix1, 'eyes')
  await react(bench, 'annotation', ann1Mix1, '+1')
  await react(ada, 'reply', rep1Mix, 'rocket')

  // Red sentence (mostly argue: 3 argue vs 1 agree)
  const ann1Red1 = await annotate(
    k8s,
    art1Id,
    art1Rev1,
    art1BodyV1,
    '无条件重写成 Rust',
    'argue',
    '反对「无条件重写」！中小团队如果招不到熟悉异步 Rust 的人，招聘和迭代成本远超省下来的几台机器钱。',
  )
  await annotate(
    feLin,
    art1Id,
    art1Rev1,
    art1BodyV1,
    '无条件重写成 Rust',
    'argue',
    '业务快速试错期 Go/TypeScript 的交付速度优势明显，重写核心网关风险极高。',
  )
  await annotate(
    ada,
    art1Id,
    art1Rev1,
    art1BodyV1,
    '无条件重写成 Rust',
    'argue',
    '技术选型必须看瓶颈是否在 CPU/内存，IO 密集且 QPS < 2000 的网关完全没必要重来。',
  )
  await annotate(
    rust,
    art1Id,
    art1Rev1,
    art1BodyV1,
    '无条件重写成 Rust',
    'agree',
    '如果团队已经有 Rust 基础设施，其实新立项网关直接上 Rust 长期维护很省心。',
  )
  const rep1Red1 = await reply(
    linus,
    ann1Red1,
    '被各位敲醒了，原文措辞确实太绝对！我在 v3 修订里新增了一条渐进式切入建议，但保留原句让评议脉络完整。',
  )
  const rep1Red2 = await reply(
    k8s,
    ann1Red1,
    '赞赏作者保留原句+补充修订的做法，这才是 #Sudo 账本透明讨论的意义！',
    rep1Red1,
  )
  await react(feLin, 'annotation', ann1Red1, '+1')
  await react(ada, 'annotation', ann1Red1, 'confused')
  await react(k8s, 'annotation', ann1Red1, '-1')
  await react(k8s, 'reply', rep1Red1, 'heart')
  await react(ada, 'reply', rep1Red1, 'hooray')
  await react(linus, 'reply', rep1Red2, 'heart')

  // Revisions 2 & 3 on Article 1
  const art1Rev2Res = await ledger.append(linus, 'article.revised', () => ({
    article_id: art1Id,
    body_md: art1BodyV2,
    message: '补充 8 核 32 并发压测口径说明',
  }))
  const art1Rev2 = art1Rev2Res.event.seq

  await ledger.append(linus, 'article.revised', () => ({
    article_id: art1Id,
    summary:
      '写完三个生产级 Rust 网关后复盘：所有权强迫团队拆分共享状态，并附社区评议后的渐进式落地建议。',
    body_md: art1BodyV3,
    message: '吸收社区逐句评议，补充渐进式热点切入建议',
  }))

  // Issues & Discussions on Article 1
  const iss1Open = await openIssue(
    dbWu,
    art1Id,
    'issue',
    '补充 Tokio 多线程调度下 Arc<Mutex<T>> 跨 await 持锁的陷阱说明',
    '正文中提到了 `Arc<Mutex<T>>` 导致状态耦合，建议顺便提醒读者：标准库 `std::sync::Mutex` 跨 `.await` 会直接导致编译器报错或阻塞工作线程。',
  )
  const ic1A = await commentIssue(
    linus,
    iss1Open,
    '很好的补充！我打算在下个修订版本里专门加一个小节讲 `parking_lot` 与短临界区技巧。',
  )
  await commentIssue(
    rust,
    iss1Open,
    '还可以贴一下 `clippy::await_holding_lock` 这条 lint 规则，CI 开启后能兜底。',
  )
  await react(rust, 'issue', iss1Open, '+1')
  await react(ada, 'issue', iss1Open, 'eyes')
  await react(dbWu, 'issue_comment', ic1A, 'hooray')

  const iss1Closed = await openIssue(
    rust,
    art1Id,
    'issue',
    'v1 正文缺少压测环境配置说明',
    '只写内存从 1.8GB 降到 210MB 缺少并发数和报文大小背景，建议补全。',
  )
  await commentIssue(linus, iss1Closed, '已在第二次修订中补齐 8 核 32 并发压测参数，感谢指出！')
  await ledger.append(linus, 'issue.state_changed', () => ({
    issue_id: iss1Closed,
    state: 'closed',
  }))

  const disc1 = await openIssue(
    k8s,
    art1Id,
    'discussion',
    '中型业务团队到底该不该把核心网关从 Go 迁到 Rust？',
    '大家所在团队实际落地 Rust 的临界点是什么？是成本、延迟抖动，还是纯粹核心工程师驱动？欢迎分享真实案例。',
  )
  await commentIssue(
    ada,
    disc1,
    '我们只在网关的 WAF 规则匹配和流式压缩层用 Rust，通过 FFI/Sidecar 接入，业务路由还是 Go，两边团队都很开心。',
  )
  const disc1C2 = await commentIssue(
    sec,
    disc1,
    '安全解析类组件（协议解码、证书校验、WASM 沙箱）最值得先迁 Rust，收益立竿见影。',
  )
  await react(linus, 'issue', disc1, 'rocket')
  await react(k8s, 'issue_comment', disc1C2, '+1')

  // Stars on Article 1
  for (const u of [ada, k8s, rust, bench, sec, dbWu]) {
    await star(u, art1Id, true)
  }

  // =========================================================================
  // Article 2: Production LLM Gateway Anti-Downgrade Canary (2 revisions, forked)
  // =========================================================================
  const art2BodyV1 = `## 为什么你的 AI 功能半夜突然变笨了

最近半年，几乎每个接入大模型 API 的团队都遇到过灵异事件：代码和 Prompt 一行没改，晚上九点之后 JSON Schema 违规率却莫名飙升。

经过连续 72 小时抓包与评测，我们发现部分中转商会在高峰期静默路由到低精度量化实例，e.g. 从 FP16 降级到 INT4，而 HTTP 状态码依然是 200。

## 落地金丝雀探针的三条原则

1. 每 15 分钟用 \`temperature=0\` 和固定 \`seed=42\` 跑 10 道高区分度推理题，记录精确 logprob 漂移。
2. 在 Prometheus 里同时监控首字延迟（TTFT）和通过率，延迟骤降 40% 往往不是优化，而是被偷换了小模型。
3. 超过阈值 \`0.85\` 失败率即自动熔断并切换备用供应商，绝不依赖供应商的口头 SLA。

\`\`\`python
def check_canary(pass_rate: float, baseline: float = 0.92) -> bool:
    # 连续两次低于基线 12% 触发自动切流
    return (baseline - pass_rate) < 0.12
\`\`\`

## 写在最后

大模型时代的可观测性不能只看 HTTP 200 和延迟，输出质量本身必须成为一等监控指标。`

  const art2BodyV2 = `## 为什么你的 AI 功能半夜突然变笨了

最近半年，几乎每个接入大模型 API 的团队都遇到过灵异事件：代码和 Prompt 一行没改，晚上九点之后 JSON Schema 违规率却莫名飙升。

经过连续 72 小时抓包与评测，我们发现部分中转商会在高峰期静默路由到低精度量化实例，e.g. 从 FP16 降级到 INT4，而 HTTP 状态码依然是 200。

## 落地金丝雀探针的三条原则（v2.0 增补成本测算）

1. 每 15 分钟用 \`temperature=0\` 和固定 \`seed=42\` 跑 10 道高区分度推理题，记录精确 logprob 漂移。
2. 在 Prometheus 里同时监控首字延迟（TTFT）和通过率，延迟骤降 40% 往往不是优化，而是被偷换了小模型。
3. 超过阈值 \`0.85\` 失败率即自动熔断并切换备用供应商，绝不依赖供应商的口头 SLA。
4. 整套探针每天消耗不足 $1.20，却能帮线上业务避开数小时隐性事故。

\`\`\`python
def check_canary(pass_rate: float, baseline: float = 0.92) -> bool:
    # 连续两次低于基线 12% 触发自动切流
    return (baseline - pass_rate) < 0.12
\`\`\`

## 写在最后

大模型时代的可观测性不能只看 HTTP 200 和延迟，输出质量本身必须成为一等监控指标。`

  const art2Res = await ledger.append(ada, 'article.created', (seq) => ({
    article_id: `art_${seq}`,
    title: '给生产环境 LLM 网关加「防静默降级」金丝雀探针的实战手记',
    summary:
      'HTTP 200 不代表模型没被暗中降级：分享一套每天成本不到 $1.20 的定时金丝雀探针与自动熔断方案。',
    body_md: art2BodyV1,
    tags: ['LLM', 'AI工程', '评测'],
    cover: { palette: 'neon', emoji: '🤖', layout: 'quote' },
  }))
  const art2Id = (art2Res.event.payload as { article_id: string }).article_id
  const art2Rev1 = art2Res.event.seq

  const ann2A = await annotate(
    bench,
    art2Id,
    art2Rev1,
    art2BodyV1,
    '延迟骤降 40%',
    'agree',
    '太精准的洞察了！我们就是先在 Grafana 看到 P50 延迟突然好看了一大截，顺藤摸瓜抓出上游晚高峰切了小模型。',
  )
  await annotate(
    linus,
    art2Id,
    art2Rev1,
    art2BodyV1,
    '延迟骤降 40%',
    'agree',
    '异常变快 = 异常信号，这条经验值得写进每个 SRE 手册。',
  )
  const rep2A1 = await reply(
    sec,
    ann2A,
    '顺便建议把响应头里的 `x-request-id` 和模型指纹字段一起打进审计日志，维权举证很有用。',
  )
  const rep2A2 = await reply(
    ada,
    ann2A,
    '已经在我们的网关中间件里默认落盘脱敏后的响应头哈希了！',
    rep2A1,
  )
  await react(ada, 'annotation', ann2A, 'rocket')
  await react(linus, 'annotation', ann2A, '+1')
  await react(k8s, 'annotation', ann2A, 'laugh')
  await react(bench, 'reply', rep2A1, '+1')
  await react(bench, 'reply', rep2A2, 'heart')

  const ann2B = await annotate(
    dbWu,
    art2Id,
    art2Rev1,
    art2BodyV1,
    '输出质量本身必须成为一等监控指标',
    'agree',
    '跟数据库监控不能只看 ping 必须看复制延迟一个道理。',
  )
  await react(feLin, 'annotation', ann2B, 'heart')
  await react(rust, 'annotation', ann2B, '+1')

  await ledger.append(ada, 'article.revised', () => ({
    article_id: art2Id,
    body_md: art2BodyV2,
    message: '补充探针每日 Token 成本测算',
  }))

  const iss2 = await openIssue(
    bench,
    art2Id,
    'issue',
    '部分模型供应商忽略 seed 参数，如何降低单次探针抖动误报？',
    '实测部分 MoE 架构模型即使设置 `temperature=0` 和固定 `seed` 仍有非确定性，建议给出滑动窗口判据。',
  )
  await commentIssue(
    ada,
    iss2,
    '我们目前用 30 分钟内连续 2 次探针均低于基线 12% 才触发切流，MoE 抖动误报率降到了 0.1% 以下。',
  )
  const disc2 = await openIssue(
    feLin,
    art2Id,
    'discussion',
    '大家用哪些公开题集来做生产 LLM 金丝雀测试？',
    '除了结构化 JSON 提取和代码单测修复，还有哪些低 token 成本、高区分度的探针题型推荐？',
  )
  await commentIssue(
    bench,
    disc2,
    '强烈推荐 32k 长上下文 Needle-in-a-Haystack + 严格嵌套 JSON Schema 约束组合，INT4 量化一测就现形。',
  )
  for (const u of [linus, k8s, bench, sec, feLin]) {
    await star(u, art2Id, true)
  }

  // =========================================================================
  // Article 3: Microservices back to modular monolith (hot debate!)
  // =========================================================================
  const art3Body = `## 40 个微服务是如何拖垮 15 人研发团队的

两年前为了追求「云原生最佳实践」，我们把一个日活 8 万的社区系统拆成了 40 个独立微服务，每个服务配齐独立仓库、独立 Proto、独立 Helm Chart 和独立值班告警。

结果一个普通的需求需要提 6 个跨仓 PR，一次首页请求要穿透 9 跳 RPC，P99 延迟常年徘徊在 380ms。

## 合并回模块化单体的实测结果

- 把 32 个高频同步调用的领域服务合并进一个模块化单体后，P99 延迟从 380ms 暴跌至 42ms。
- 本地 \`docker compose up\` 从 16 GB 内存爆表变成 3 秒冷启动，新人第一天就能跑通全链路断点调试。
- 绝大多数 100 人以下的研发团队根本不配谈微服务，强上微服务只是简历驱动开发。

\`\`\`yaml
# 从 40 个 Deployment 收敛为 3 个边界清晰的服务单元
services:
  - core-monolith   # 核心业务与读写路径
  - media-worker    # 异步转码与队列消费
  - edge-gateway    # 鉴权与限流入口
\`\`\`

## 不是反微服务，是反过早分布式

只有当两个模块在团队组织边界、扩缩容曲线或故障隔离上真正不可调和时，跨进程网络边界才值回票价。`

  const art3Res = await ledger.append(k8s, 'article.created', (seq) => ({
    article_id: `art_${seq}`,
    title: '我们把 40 个微服务合回单体后，P99 延迟从 380ms 降到 42ms',
    summary:
      '15 人团队维护 40 个微服务的真实血泪复盘：合并回模块化单体后，延迟降九成、研发效率翻倍。',
    body_md: art3Body,
    tags: ['Kubernetes', '云原生', '架构'],
    cover: { palette: 'ocean', emoji: '☸️', layout: 'code' },
  }))
  const art3Id = (art3Res.event.payload as { article_id: string }).article_id
  const art3Rev1 = art3Res.event.seq

  // Hotly debated sentence (yellow/red mix)
  const ann3A = await annotate(
    linus,
    art3Id,
    art3Rev1,
    art3Body,
    '简历驱动开发',
    'agree',
    '话糙理不糙，15 个人拆 40 个服务，平均每人养 2.6 个分布式节点，光升级依赖就能把人耗干。',
  )
  await annotate(
    dbWu,
    art3Id,
    art3Rev1,
    art3Body,
    '简历驱动开发',
    'argue',
    '也不能一棍子打死，有些 30 人团队确实有支付/风控强合规隔离需求，按合规边界拆 4~5 个服务很合理。',
  )
  await annotate(
    sec,
    art3Id,
    art3Rev1,
    art3Body,
    '简历驱动开发',
    'argue',
    '同意按安全域隔离，密钥管理和公开渲染层绝对不能放进同一个进程内存里。',
  )
  await annotate(
    feLin,
    art3Id,
    art3Rev1,
    art3Body,
    '简历驱动开发',
    'agree',
    '前端每次联调要配 12 个测试环境路由，合回单体之后全组欢呼！',
  )
  const rep3A1 = await reply(
    k8s,
    ann3A,
    '完全同意安全域和异步重计算要拆开，就像文末 YAML 里我们保留了 `edge-gateway` 和 `media-worker`。',
  )
  const rep3A2 = await reply(
    sec,
    ann3A,
    '看到这 3 单元拆分结构了，非常务实，这才是合理的粗粒度服务边界。',
    rep3A1,
  )
  await react(feLin, 'annotation', ann3A, 'laugh')
  await react(linus, 'annotation', ann3A, '+1')
  await react(dbWu, 'annotation', ann3A, 'confused')
  await react(rust, 'annotation', ann3A, 'eyes')
  await react(k8s, 'reply', rep3A2, 'heart')
  await react(linus, 'reply', rep3A1, 'rocket')

  const ann3B = await annotate(
    rust,
    art3Id,
    art3Rev1,
    art3Body,
    'P99 延迟从 380ms 暴跌至 42ms',
    'agree',
    '省掉 8 次序列化 + TLS + Service Mesh sidecar 转发，这个收益完全符合预期。',
  )
  await react(k8s, 'annotation', ann3B, 'hooray')

  await openIssue(
    dbWu,
    art3Id,
    'discussion',
    '模块化单体怎么防止半年后重新腐化成「大泥球」？',
    '合并之后最怕不同模块的同学直接跨包 JOIN 别人的表，大家在 CI 里怎么强制约束模块边界？',
  )
  for (const u of [linus, ada, rust, feLin, bench]) {
    await star(u, art3Id, true)
  }

  // =========================================================================
  // Article 4: PostgreSQL MVCC bloat & Vacuum tuning
  // =========================================================================
  const art4Body = `## 一次深夜磁盘告警引发的 MVCC 深潜

上周三凌晨，一张实际有效行数只有 1200 万的订单状态表占满了 \`140 GB\` 磁盘空间，而它的索引体积比表本身还要大两倍。

罪魁祸首并不是没有开 \`autovacuum\`，而是业务代码里有一个 45 分钟未提交的报表长事务，把全局 \`xmin\` 钉死在原地，导致整整一小时内产生的死元组一个都回收不了。

## 三个立刻见效的 PostgreSQL 16.4 止血参数

- 对高频 UPDATE 的热表把 \`fillfactor\` 调到 \`70\`，尽量触发 HOT（Heap-Only Tuple）更新，绕开索引写放大。
- 设置 \`idle_in_transaction_session_timeout = '60s'\`，无情杀掉忘记提交的悬空事务。
- 单独调低该表的 \`autovacuum_vacuum_scale_factor = 0.02\`，别等死元组堆到 20% 才动工。

\`\`\`sql
ALTER TABLE order_states SET (
  fillfactor = 70,
  autovacuum_vacuum_scale_factor = 0.02,
  autovacuum_vacuum_cost_limit = 2000
);
\`\`\`

## 经验教训

所有关系型数据库的性能事故，追溯到底层 70% 都和长事务、锁升级或后台回收被阻塞有关。`

  const art4Res = await ledger.append(dbWu, 'article.created', (seq) => ({
    article_id: `art_${seq}`,
    title: 'PostgreSQL MVCC 膨胀排查：为什么 Vacuum 永远追不上高频更新表',
    summary:
      '1200 万行表膨胀到 140 GB 的一线排障笔记：长事务钉死 xmin 与 HOT 更新调优实操。',
    body_md: art4Body,
    tags: ['数据库', 'PostgreSQL', '性能优化'],
    cover: { palette: 'sunset', emoji: '🗄️', layout: 'title' },
  }))
  const art4Id = (art4Res.event.payload as { article_id: string }).article_id
  const art4Rev1 = art4Res.event.seq

  const ann4A = await annotate(
    linus,
    art4Id,
    art4Rev1,
    art4Body,
    'idle_in_transaction_session_timeout',
    'agree',
    '强烈赞同！线上库不配这个参数就像开车不系安全带，一个 BI 慢查询就能把主库 Vacuum 卡死。',
  )
  await annotate(
    k8s,
    art4Id,
    art4Rev1,
    art4Body,
    'idle_in_transaction_session_timeout',
    'agree',
    '我们顺便把只读报表全部切到了独立逻辑备库，彻底隔离 OLAP 长事务。',
  )
  const rep4A = await reply(
    dbWu,
    ann4A,
    '注意备库开启 `hot_standby_feedback = on` 时同样会把备库长事务的 xmin 传回主库，切备库也要留意这个坑！',
  )
  await react(linus, 'annotation', ann4A, '+1')
  await react(ada, 'annotation', ann4A, 'heart')
  await react(k8s, 'reply', rep4A, 'eyes')
  await react(linus, 'reply', rep4A, 'rocket')

  await openIssue(
    k8s,
    art4Id,
    'issue',
    '建议补充 pg_repack 在线瘦身的注意事项',
    '发现表已经膨胀到 140 GB 后，普通 VACUUM 不会把空间还给操作系统，可以补充一下 `pg_repack` 的锁行为说明。',
  )
  for (const u of [linus, k8s, ada, rust]) {
    await star(u, art4Id, true)
  }

  // =========================================================================
  // Article 5: Mobile Liquid Glass 60fps performance
  // =========================================================================
  const art5Body = `## 为什么毛玻璃在手机上容易掉帧

\`backdrop-filter: blur()\` 是现代移动端 UI 最迷人的质感来源，但一旦把十几个大面积模糊层塞进滚动列表里，中端机上的帧率会立刻从 60fps 跌到 24fps。

根本原因在于每次滚动合成时，GPU 都需要对玻璃底层的离屏纹理重复执行多趟高斯模糊采样。

## 保持丝滑 60fps 的四条工程纪律

- 玻璃材质只用在**悬浮导航层、顶栏、抽屉和交互胶囊**，长列表卡片本体用半透明实色渐变替代实时模糊。
- 所有动画只驱动 \`transform\` 和 \`opacity\`，绝不在滚动监听里动态修改 \`blur()\` 半径。
- 贴纸装饰层必须设置 \`pointer-events: none\` 且限制单容器数量，确保既不挡字也不触发额外重排。
- 亮暗双主题下文字对比度必须单独校验，浅色背景上的玻璃需要更明显的描边和阴影锚定层次。

\`\`\`css
.glass-floating-pill {
  backdrop-filter: blur(18px) saturate(160%);
  will-change: transform;
  contain: layout paint;
}
\`\`\`

## 总结

克制使用特效才是高级感的来源：让 Liquid Glass 成为操作焦点的舞台，而不是每一像素的负担。`

  const art5Res = await ledger.append(feLin, 'article.created', (seq) => ({
    article_id: `art_${seq}`,
    title: '移动端 Liquid Glass 动效性能优化：60fps 下的 backdrop-filter 避坑指南',
    summary:
      '如何在 390px 移动视口同时保住通透玻璃质感与 60fps 滚动流畅度？总结四条实战渲染纪律。',
    body_md: art5Body,
    tags: ['TypeScript', '前端', '设计系统'],
    cover: { palette: 'grape', emoji: '✨', layout: 'quote' },
  }))
  const art5Id = (art5Res.event.payload as { article_id: string }).article_id
  const art5Rev1 = art5Res.event.seq

  const ann5A = await annotate(
    ada,
    art5Id,
    art5Rev1,
    art5Body,
    '玻璃材质只用在悬浮导航层',
    'agree',
    '这点太重要了，列表里每张卡片都挂 backdrop-filter 在 iOS Safari 上甚至会直接触发白屏重绘。',
  )
  await annotate(
    linus,
    art5Id,
    art5Rev1,
    art5Body,
    '玻璃材质只用在悬浮导航层',
    'agree',
    '视觉层级上也更合理，焦点按钮和静态内容立刻分出前后景。',
  )
  await react(feLin, 'annotation', ann5A, 'heart')
  await react(rust, 'annotation', ann5A, '+1')
  await openIssue(
    rust,
    art5Id,
    'discussion',
    '暗色模式下荧光笔高亮怎么同时兼顾可读性与情绪辨识度？',
    '在深黑背景上如果荧光笔亮度太高会刺眼，太低又看不出红黄绿渐变，你们怎么调 HSL 亮度？',
  )
  for (const u of [linus, ada, rust, dbWu]) {
    await star(u, art5Id, true)
  }

  // =========================================================================
  // Article 6: Hash-chain public discourse ledger philosophy
  // =========================================================================
  const art6Body = `## 「不作恶」承诺为什么永远不如数学可验证

中心化内容平台最脆弱的地方，不是服务器宕机，而是历史记录可以在用户毫无察觉的情况下被静默改写、限流甚至凭空蒸发。

当每一篇文章、每一次修订、每一句赞同或反对评议都封装成带 \`prev_hash\` 的不可变事件，并用 SHA-256 串成滚动默克尔根（rolling root）提交到公开 Git 仓库后，平台自身就失去了「悄悄篡改历史」的权限。

## 透明账本如何兼顾合规底线

- 任何合法合规脱敏（例如误发 PII 或 DMCA）都必须由创世块公示的维护者公钥使用 Ed25519 签名写入 \`compliance.tombstone\`。
- 脱敏只擦除白名单内的文本字段，事件序号、时间戳、原始事件哈希与链式指纹全部保留在公开记录里。
- 任何读者只需在浏览器点击一次验证，即可离线重算从创世块到最新高度的每一环哈希。

\`\`\`ts
// 浏览器端独立验证整条账本，无需信任网关返回值
const result = await verifyLedgerChain(genesis, entries, head)
if (result.status === 'TAMPER_DETECTED') throw new Error('账本遭到篡改')
\`\`\`

## 做自己话语权的管理员

当你随时可以把自己的 Markdown 连同 YAML 存证头一键导出、随时可以 Fork 他人的观点并保留完整溯源，话语权才真正回到了创作者手里。`

  const art6Res = await ledger.append(sec, 'article.created', (seq) => ({
    article_id: `art_${seq}`,
    title: '为什么公共话语账本必须用哈希链 + 客户端独立验签，而不是相信服务器',
    summary:
      '拆解 #Sudo 账本背后的安全模型：SHA-256 哈希链、Git 公开存证与 Ed25519 合规脱敏如何共存。',
    body_md: art6Body,
    tags: ['安全', '密码学', '开源'],
    cover: { palette: 'mono', emoji: '🔐', layout: 'code' },
  }))
  const art6Id = (art6Res.event.payload as { article_id: string }).article_id
  const art6Rev1 = art6Res.event.seq

  const ann6A = await annotate(
    linus,
    art6Id,
    art6Rev1,
    art6Body,
    '平台自身就失去了',
    'agree',
    '把「不作恶」从道德口号降维成可被浏览器 10 毫秒验证的哈希等式，这就是密码学工程的美感。',
  )
  await annotate(
    ada,
    art6Id,
    art6Rev1,
    art6Body,
    '平台自身就失去了',
    'agree',
    '哪怕哪天前端站点关停，任何人拉下公开 Git 账本依然能完整重建全部文章和批注。',
  )
  const rep6A = await reply(
    sec,
    ann6A,
    '而且客户端验签完全运行在 Web Crypto API 里，零第三方依赖，离线也能跑。',
  )
  await react(ada, 'annotation', ann6A, 'heart')
  await react(rust, 'annotation', ann6A, 'rocket')
  await react(dbWu, 'annotation', ann6A, 'hooray')
  await react(linus, 'reply', rep6A, '+1')
  for (const u of [linus, ada, k8s, bench]) {
    await star(u, art6Id, true)
  }

  // =========================================================================
  // Article 7: Sentence-level engineering critique culture
  // =========================================================================
  const art7Body = `## 为什么传统评论区总是滑向情绪宣泄

普通技术博客底部的评论区有一个结构性缺陷：评论和正文在空间上是割裂的。

读者往往只凭标题或某一句刺眼的结论就在底部开喷，既说不清自己在反对哪一段论证，也让后来的读者完全看不出上下文。

## 推行「逐句评议」三个月后的真实变化

1. 把立场聚焦到单句之后，大家开始精准区分「认同你的问题拆解，但反对第三条方案」。
2. 一篇文章里同时出现绿色（高度共识）和红色（激烈争议）荧光笔，反而比一片点赞更有信息量。
3. 作者根据标红句子提交新修订时，未改动的句子批注通过内容哈希自动重新锚定，历史讨论绝不白费。

## 给团队的一条小建议

不要害怕文章里出现红色高亮，真正没有价值的文档，是一篇从头到尾没人愿意划下一笔的文档。`

  const art7Res = await ledger.append(rust, 'article.created', (seq) => ({
    article_id: `art_${seq}`,
    title: '删掉 90% 的 LGTM：我们在团队推行「逐句评议」设计文档三个月后的复盘',
    summary:
      '当赞同与反对精确落到单句，技术讨论终于不再鸡同鸭讲：分享逐句荧光笔共识机制的团队实践。',
    body_md: art7Body,
    tags: ['开源', '工程文化', '架构'],
    cover: { palette: 'mint', emoji: '🦀', layout: 'title' },
  }))
  const art7Id = (art7Res.event.payload as { article_id: string }).article_id
  const art7Rev1 = art7Res.event.seq

  const ann7A = await annotate(
    feLin,
    art7Id,
    art7Rev1,
    art7Body,
    '真正没有价值的文档',
    'agree',
    '金句！没人划线的 RFC 往往意味着根本没人认真读过。',
  )
  await annotate(
    bench,
    art7Id,
    art7Rev1,
    art7Body,
    '评论和正文在空间上是割裂的',
    'agree',
    'GitHub PR 的行级 Review 能成为行业标准，就是因为把讨论锚定到了具体上下文。',
  )
  await react(linus, 'annotation', ann7A, 'heart')
  await react(ada, 'annotation', ann7A, '+1')
  for (const u of [linus, ada, feLin]) {
    await star(u, art7Id, true)
  }

  // =========================================================================
  // Article 8: Local-First Markdown manifesto
  // =========================================================================
  const art8Body = `## 别把十年工程思考锁进私有数据库

过去十年我换过四个云笔记平台，每次迁移都要和残缺的导出格式、失效的图片外链以及私有块级 JSON 搏斗。

只有纯文本 Markdown 经受住了二十年的时间考验：它既是人类可直接阅读的散文，也是 Git 可以精确做 diff 和 merge 的源码。

## 一篇好文章应该像一个小型 Git 仓库

- 可以被一键下载成带 YAML Front Matter 的 \`.md\` 文件，随时带走。
- 可以被其他程序员 Fork 过去补充新的基准测试或反方视角，同时清晰保留上游出处。
- 可以用 Issue 追踪事实勘误，用 Discussion 沉淀开放式架构辩论。

## 结语

工具会过时，平台会起落，但属于你自己的纯文本与加密签名会一直活下去。`

  const art8Res = await ledger.append(bench, 'article.created', (seq) => ({
    article_id: `art_${seq}`,
    title: '写给 2026 年程序员的本地优先宣言：别把十年思考锁进封闭 SaaS',
    summary:
      '为什么纯文本 Markdown + YAML Front Matter + Git 溯源是技术写作唯一经得起十年考验的载体。',
    body_md: art8Body,
    tags: ['开源', '工程文化', '分布式'],
    cover: { palette: 'peach', emoji: '📝', layout: 'quote' },
  }))
  const art8Id = (art8Res.event.payload as { article_id: string }).article_id
  const art8Rev1 = art8Res.event.seq

  const ann8A = await annotate(
    sec,
    art8Id,
    art8Rev1,
    art8Body,
    '纯文本 Markdown 经受住了二十年的时间考验',
    'agree',
    '纯文本 + 开放协议永远是抗衰退的最优解。',
  )
  await react(linus, 'annotation', ann8A, '+1')
  for (const u of [linus, sec]) {
    await star(u, art8Id, true)
  }

  // =========================================================================
  // Article 9: Fork of Article 1 (from Rev 2) by rust-verifier
  // =========================================================================
  const art9Body = `## 基于 @linus-geek 原文的 Go 工程师对照注释

Fork 自原文章第二次修订，保留核心观点并补上 Go 1.24 团队的对照实践，方便正在评估技术栈的同学双向参考。

它强迫你在写第一行代码之前就想清楚数据归属权。凡是需要到处 \`Arc<Mutex<T>>\` 才能过编译的模块，十有八九本身就存在糟糕的状态耦合。

## Go 侧的同等优化手段

- 开启 \`GOMEMLIMIT\` 并复用 \`sync.Pool\` 缓冲后，大多数 IO 密集型网关能把 P99 压在 15ms 以内。
- 当业务真正触及零拷贝解析、确定性亚毫秒尾延迟或受限容器内存时，Rust 的优势才不可替代。

\`\`\`go
// Go 中通过单写 goroutine 同样可以践行所有权单一归属
func actorLoop(ch <-chan Event) {
    for ev := range ch {
        processOwned(ev)
    }
}
\`\`\`

## 结论

语言只是强制力的强弱不同：Rust 把纪律写进编译器，Go 把纪律留给团队工程规范。`

  const art9Res = await ledger.append(rust, 'article.created', (seq) => ({
    article_id: `art_${seq}`,
    title: 'Rust 借用检查器架构观（Go 工程师对照注释 Fork 版）',
    summary:
      'Fork 自 @linus-geek 原文：补充 Go 1.24 的 GOMEMLIMIT 与单写协程对照实践，客观看待边界选型。',
    body_md: art9Body,
    tags: ['Rust', '架构', '系统编程'],
    cover: { palette: 'mint', emoji: '🔀', layout: 'code' },
    forked_from: {
      article_id: art1Id,
      revision_seq: art1Rev2,
    },
  }))
  const art9Id = (art9Res.event.payload as { article_id: string }).article_id
  const art9Rev1 = art9Res.event.seq

  const ann9A = await annotate(
    linus,
    art9Id,
    art9Rev1,
    art9Body,
    'Rust 把纪律写进编译器',
    'agree',
    '非常棒的 Fork 补充！把两个生态各自的甜点区讲透了。',
  )
  await reply(rust, ann9A, '感谢原作者点赞，这就是文章可 Fork 协作的魅力！')
  await react(k8s, 'annotation', ann9A, 'rocket')
  await react(linus, 'annotation', ann9A, 'heart')
  for (const u of [linus, k8s, ada]) {
    await star(u, art9Id, true)
  }

  // =========================================================================
  // Article 10: Fork of Article 2 (from Rev 1) by llm-bench-ops
  // =========================================================================
  const art10Body = `## 基于 @ada-auditor 金丝雀探针的开源评测集扩展

Fork 自原文章首版，我们在生产环境落地后额外开源了多模型横向基线脚本，方便大家直接跑通 CI 巡检。

## 新增三类高敏感探针题型

- **长上下文精确回溯**：在 32k 技术日志中埋入 3 处版本号差异，INT4 量化错误率会直接翻三倍。
- **严格 Diff 补丁生成**：要求模型输出可直接被 \`git apply\` 接受的统一 diff，对推理精度极度敏感。
- **多工具并发规划**：校验函数参数类型与必填字段完整性，第一时间捕获静默降级。

\`\`\`bash
# 每 15 分钟执行一次金丝雀基准并输出 Prometheus 指标
./llm-canary --seed 42 --temperature 0 --suite core-v2
\`\`\`

欢迎提 Issue 补充更多容易区分模型真实精度的最小题例。`

  const art10Res = await ledger.append(bench, 'article.created', (seq) => ({
    article_id: `art_${seq}`,
    title: 'LLM 网关防静默降级探针（多模型开源基准 Fork 扩展版）',
    summary:
      'Fork 自 @ada-auditor 实战手记：补充 32k 召回、git apply diff 等三类高区分度探针套件。',
    body_md: art10Body,
    tags: ['LLM', '评测', '开源'],
    cover: { palette: 'sunset', emoji: '🧪', layout: 'code' },
    forked_from: {
      article_id: art2Id,
      revision_seq: art2Rev1,
    },
  }))
  const art10Id = (art10Res.event.payload as { article_id: string }).article_id
  const art10Rev1 = art10Res.event.seq

  const ann10A = await annotate(
    ada,
    art10Id,
    art10Rev1,
    art10Body,
    'git apply',
    'agree',
    '用 `git apply` 能否打上作为自动化判据太聪明了，零人工标注成本！',
  )
  await react(bench, 'annotation', ann10A, 'hooray')
  await react(linus, 'annotation', ann10A, '+1')
  await star(ada, art10Id, true)
  await star(linus, art10Id, true)

  // =========================================================================
  // Seed Weighted Article Votes (32 events across all 10 articles:
  // includes vote changes, withdrawals, diverse weights, and net-negative article)
  // =========================================================================
  // Article 1 (author: linus) — strong positive consensus + vote change from k8s (down -> up)
  await vote(ada, art1Id, 'up')
  await vote(k8s, art1Id, 'down')
  await vote(k8s, art1Id, 'up')
  await vote(rust, art1Id, 'up')
  await vote(sec, art1Id, 'up')
  await vote(feLin, art1Id, 'down')

  // Article 2 (author: ada) — strong positive + vote withdrawal by feLin (down -> none)
  await vote(linus, art2Id, 'up')
  await vote(bench, art2Id, 'up')
  await vote(sec, art2Id, 'up')
  await vote(feLin, art2Id, 'down')
  await vote(feLin, art2Id, 'none')

  // Article 3 (author: k8s) — controversial monolith take -> NET NEGATIVE vote_score < 0!
  // down: sec (~4.98) + ada (~4.81) + dbWu (~1.87) + bench (~3.58) > up: linus (6.0) + feLin (~1.24)
  await vote(sec, art3Id, 'down')
  await vote(ada, art3Id, 'down')
  await vote(dbWu, art3Id, 'down')
  await vote(bench, art3Id, 'down')
  await vote(linus, art3Id, 'up')
  await vote(feLin, art3Id, 'up')

  // Article 4 (author: dbWu) — solid positive
  await vote(linus, art4Id, 'up')
  await vote(k8s, art4Id, 'up')
  await vote(rust, art4Id, 'up')

  // Article 5 (author: feLin) — positive with 1 minority downvote
  await vote(ada, art5Id, 'up')
  await vote(linus, art5Id, 'up')
  await vote(dbWu, art5Id, 'down')

  // Article 6 (author: sec) — high consensus positive
  await vote(linus, art6Id, 'up')
  await vote(ada, art6Id, 'up')
  await vote(k8s, art6Id, 'up')

  // Article 7 (author: rust) — mixed positive
  await vote(ada, art7Id, 'up')
  await vote(bench, art7Id, 'down')
  await vote(feLin, art7Id, 'up')

  // Article 8 (author: bench) — positive
  await vote(sec, art8Id, 'up')
  await vote(dbWu, art8Id, 'up')

  // Article 9 (fork of art1, author: rust) — positive
  await vote(linus, art9Id, 'up')
  await vote(k8s, art9Id, 'up')

  // Article 10 (fork of art2, author: bench) — positive + vote switch (up -> down by dbWu)
  await vote(ada, art10Id, 'up')
  await vote(dbWu, art10Id, 'up')
  await vote(dbWu, art10Id, 'down')

  const exported = ledger.exportLedger()
  const verified = await verifyLedgerChain(exported.genesis, exported.entries, exported.head)
  if (verified.status !== 'VERIFIED') {
    throw new Error(
      `[seed] Chain verification failed: ${verified.status} (${JSON.stringify(verified.errors)})`,
    )
  }

  const state = ledger.getState()
  const negativeArticles = state.articleOrder.filter((id) => state.articlesById[id].vote_score < 0)
  if (negativeArticles.length === 0) {
    throw new Error('[seed] Expected at least one seeded article with negative vote_score')
  }
  console.log(
    `[seed] Seeded ${exported.entries.length} events across ${state.articleOrder.length} articles ` +
      `(negative score articles: ${negativeArticles.join(',')}), ` +
      `${Object.keys(state.annotationsById).length} annotations, ` +
      `${Object.keys(state.repliesById).length} replies, ` +
      `${Object.keys(state.issuesById).length} issues/discussions. Verification: ${verified.status}`,
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

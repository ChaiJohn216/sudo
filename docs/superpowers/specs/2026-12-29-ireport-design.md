# iReport 设计文档

- **日期**：2026-12-29
- **状态**：待最终确认（已通过独立工程评审并补齐边界规则）
- **项目目录**：`/home/chaijohn/.gemini/antigravity/scratch/ireport`

---

## 1. 背景与目标（Intent & Why）

**iReport** 是一个面向极客与程序员群体的移动端优先公开爆料与事实核查论坛。核心诉求是构建一个**永不被公关、收买、贿赂或恶意举报暗箱操纵**的社区信息平台：

- **可信数据基座**：依托 GitHub 与 Git 原生数据结构实现类似区块链的只增不减（append-only）哈希链账本；任何未经公开合规流程的修改、删帖或篡改历史行为都会破坏哈希链并被浏览器端校验工具立即发现，且任何社区成员都可以一键 Fork 镜像完整数据。
- **社区共享置信度**：每条报告的可信度不由平台管理员或单一举报决定，而是由社区成员共同投票，通过开源、确定性的纯函数实时计算得出。
- **面向极客的抗女巫（Sybil-Resistant）演进路径**：目标用户天然拥有 GitHub 账号以及 Codex（OpenAI）、Gemini（Google）、Claude Code（Anthropic）等具备开通/付费门槛的 AI 工具账号。首期采用 GitHub 账号登录 + 全员均权（`1.0`）投票，同时在账本与算法架构中完整预留 **AI 工具账号认证与权重插件接口**，以便后续平滑接入自定义权重公式，阻挡小号与水军。
- **液态玻璃移动端体验**：参考并直接采用 [`liquidglass.onemorethink.dev`](https://liquidglass.onemorethink.dev/docs) 的开源液态玻璃组件库（WebGL2 实时折射 + 弹簧物理交互），打造接近原生手感的手机端 Web 应用（PWA）。

---

## 2. 目标、非目标与反目标

### 目标（Goals）
1. **防篡改与防失联**：所有发帖、补充证据、投票、争议提案、合规存根均以规范化 JSON 事件追加写入公开 GitHub 账本仓库，包含连续序号 `seq`、`prev_hash`、`event_hash`（SHA-256）及滚动哈希 `rolling_root`，每次写入形成独立原子 Git 提交。
2. **前端独立直连验算**：内置链上审计页面，支持浏览器**直接拉取 `raw.githubusercontent.com`（包括任意社区 Fork 仓库）**的创世块、链头与分块事件流，使用 Web Crypto API 重算整条哈希链与全部置信度，并与后端导出数据交叉比对，无需信任后端服务器。
3. **动态可逆的防恶意举报合议**：取消“单次举报即自动隐藏/删帖”；举报作为公开争议提案进入社区动态实时投票，被多数驳回的恶意举报永久公示并触发冷却；即使帖子被折叠，后续反票或未来接入 AI 权重后支持率跌破阈值时自动平反恢复展示。
4. **权重热插拔且历史免迁移**：首期全员权重 `1.0`，投票事件完整记录投票人 GitHub 公开资历快照与认证引用字段；未来切换或新增 Codex/Gemini/Claude Code 权重策略时无需修改创世块或迁移历史账本。
5. **移动端高质感 Liquid Glass UI**：严格遵守 `liquidglass.onemorethink.dev` 组件规范，适配主流手机屏幕（360px–430px 优先，桌面端居中自适应呈现）与亮/暗双主题。
6. **低成本云端上线**：打包为无状态单容器，可直接部署到 **Google Cloud Run**（同时内置本地真实 Git 仓库开发模式，方便上线前全流程验收）。

### 非目标（Non-Goals）
1. **首期不实现具体的 AI 账号验证对接与加权公式**：本次仅落好数据结构、接口契约与前端占位预览，待后续单独设计具体验证方式与权重曲线。
2. **不做重型媒体图床/对象存储**：首期不引入 GCS 图床、也不向 Git 仓库存入二进制图片/视频，采用纯安全外链 + 本地文件 SHA-256 存证指纹，同时禁止正文自动加载第三方外链图片以保护读者 IP 隐私。
3. **不接入公链 Gas 付费或加密货币钱包**：通过 Git Merkle DAG + 应用层 SHA-256 哈希链实现免 Gas、低门槛的区块链式防篡改效果。
4. **不支持匿名发帖/匿名投票**：全部写入动作必须经过 GitHub OAuth 身份验证。

### 反目标（Anti-Goals — 即使功能跑通也算失败的情况）
1. **任何静默删除或暗改**：不存在 HTTP 后台删帖接口，任何极端合规脱敏都必须由创世公示维护者通过离线签名脚本留痕，并在校验器中透明标示。
2. **伪造液态玻璃样式**：不得手写简陋 CSS 替代 `liquidglass.onemorethink.dev` 官方组件，也不得修改其 WebGL2 引擎与 shader 源码（遵循官方“verbatim copy，仅通过 props/className 定制”原则）。
3. **强依赖中心化数据库**：若后端容器销毁或迁移，只要 GitHub 账本仓库（或其任意 Fork）存在，新实例拉取仓库即可 100% 恢复全部论坛状态与置信度。
4. **泄露读者隐私 IP**：正文 Markdown 不得自动渲染任意第三方外链 `<img>`，防止恶意发帖者通过追踪像素收集全站读者 IP。

---

## 3. 约束与现实边界（Constraints）

1. **GitHub 规则合规边界**：GitHub 可接受使用政策（AUP）禁止发布个人隐私信息（PII/人肉搜索）、恶意软件、违法或侵权内容，以及滥用 Git 仓库做无限垃圾存储。常规争议永不修改原文件；仅在极端触犯 GitHub 强制下架红线（如人肉隐私/DMCA/违法内容）时，启用第 5.2 节定义的**双层透明合规存根**流程。
2. **GitHub API 并发与速率限制**：
   - 写操作需防止多用户或多实例并发提交导致 `prev_hash` 分叉。
   - 浏览器审计直连与常规阅读不能依赖受 60 次/小时限制的匿名 GitHub REST API。
3. **Liquid Glass UI 依赖与规范**：
   - 必须使用 **React 19 + Tailwind CSS v4** 及 `@/` 路径别名。
   - 依赖 `@ui-sdk/core@0.1.0-beta.13` 和 `@ui-sdk/react@0.1.0-beta.13`。
   - 组件源码通过 `https://liquidglass.onemorethink.dev/r/liquid-glass.json` 原样引入 `components/liquid-glass/`，禁止修改 `engine.ts` 与 shader 参数；不支持 WebGL2 或开启“减弱动态”时自动降级为 CSS。
4. **部署环境现状**：当前开发机已装 Node 24 / pnpm / git，尚未安装登录 `gcloud` 或 `gh` CLI；正式上线前需用户配合提供目标 GitHub 账本仓库、GitHub OAuth App 凭据及 Google Cloud 项目授权。

---

## 4. 方案比选（Approaches）

| 方案 | 架构方式 | 优点 | 代价与风险 |
| :--- | :--- | :--- | :--- |
| **方案 A（用户已选定）** | **GitHub OAuth 登录 + 无状态中继网关 + 只增不减 Git 哈希链账本仓库** | 天然实名门槛（契合极客与后续 AI 账号加权）；严格线性哈希链防篡改；任意 Fork 可独立重建论坛与重算置信度；读取走内存缓存毫秒级响应；无数据库成本 | 需要一个轻量无状态后端承载 OAuth Secret 与串行写入（可用 Cloud Run 免费额度承载） |
| **方案 B（放弃）** | 匿名/本地密钥发帖 + GitHub 账本 | 匿名性强 | 极易遭遇水军恶意刷帖刷票，防女巫与 GitHub 合规风险过高 |
| **方案 C（放弃）** | 直接用 GitHub Discussions / Issues 当后台 + 定时哈希归档 | 几乎纯静态零服务器 | 交互受限于 GitHub 原生结构，难做灵活的动态置信度与合议折叠，且管理员可删原帖 |

---

## 5. 系统架构设计

### 5.1 整体拓扑

```text
[ 手机浏览器 / PWA ]
   │  React 19 + Tailwind v4 + Liquid Glass UI
   │  (含浏览器端独立 Web Crypto SHA-256 链校验器)
   │
   ├── (静态资源 + /api/* 读写) ──▶ [ Google Cloud Run 单容器 (Node 24 + Hono) ]
   │                                    ├─ GitHub OAuth 认证 (HttpOnly 签名 Cookie)
   │                                    ├─ 内存物化状态缓存 (启动加载 + 定期/写后同步)
   │                                    ├─ 确定性置信度与权重计算引擎 (共享纯函数包)
   │                                    └─ 串行写入队列 + Git Ref CAS 乐观重试
   │                                           │
   │                                           ▼ (GitHub Git Data API 3-Blob 原子提交)
   └── (独立审计直连 raw CORS) ──▶ [ 公开 GitHub 账本仓库: ireport-ledger ]
                                        ├─ ledger/genesis.json
                                        ├─ ledger/head.json
                                        ├─ ledger/chunks/0000.ndjson   (每 500 条分块)
                                        └─ ledger/events/0000/00000001.json
```

- **单一真相来源（Single Source of Truth）**：所有持久化数据完全存于公开 GitHub 仓库 `ireport-ledger`。Cloud Run 容器完全无状态。
- **共享核心包（`packages/core`）**：规范化 JSON 序列化、SHA-256 哈希链验证、事件归约器（Event Reducer）、置信度与权重策略引擎、合议状态机全部沉淀在 `packages/core`，前后端复用同一份代码，保证浏览器验算与后端结果逐位一致。

### 5.2 链式账本数据结构与双层布局

#### 仓库目录布局（工程拍板：单事件 + 分块 NDJSON 双层布局）
```text
ireport-ledger/
├── README.md
└── ledger/
    ├── genesis.json                     # 永久不可变创世配置（锚定为 seq=1 的 prev_hash）
    ├── head.json                        # 当前链头指针：{ latest_seq, latest_hash, rolling_root, chunks, updated_at }
    ├── chunks/
    │   └── 0000.ndjson                  # 每 500 条事件一个 NDJSON 分块，供浏览器直连 raw.githubusercontent.com 全量验算
    └── events/
        └── 0000/                        # 每 1000 条分目录，文件名确定性无 hash 后缀，方便 GitHub 单文件直达阅读
            ├── 00000001.json
            ├── 00000002.json
            └── ...
```

- **设计理由（我的架构拍板）**：GitHub tarball 不支持浏览器 CORS，而逐条拉取数百个单文件会卡顿且触发匿名 API 限流。通过每次原子提交同步写入单事件文件 `events/XXXX/NNNNNNNN.json`、追加分块文件 `chunks/XXXX.ndjson`（每块上限 500 条）与 `head.json`，手机浏览器仅需向 `raw.githubusercontent.com`（支持 CORS、无 60 次/小时 REST API 限制）发 2–3 个请求即可直连全量验算主库或**任意社区 Fork 仓库**。

#### 创世区块 `genesis.json`（工程拍板：最小永久锚定）
`genesis.json` 一旦存在 `seq = 1` 即永久锁定，只保存不可变锚点与初始默认治理参数，**不绑定服务端热私钥**（避免 Cloud Run 密钥轮换锁死创世块）：

```json
{
  "protocol_version": 1,
  "chain_id": "ireport-mainnet-v1",
  "repo_hint": "owner/ireport-ledger",
  "created_at": "2026-12-29T07:00:00.000Z",
  "default_governance": {
    "confidence_prior_m": 3.0,
    "high_confidence_min_weight": 3.0,
    "high_confidence_threshold": 0.72,
    "low_confidence_threshold": 0.38,
    "dispute_min_weight": 5.0,
    "dispute_sustain_ratio": 0.75,
    "dispute_reject_majority": 0.5,
    "dispute_rejected_cooldown_days": 30,
    "initial_weight_policy": "v1-uniform"
  },
  "compliance_maintainers": [
    {
      "github_id": 123456,
      "github_login": "owner",
      "ed25519_public_key_hex": "..."
    }
  ]
}
```
- `genesis_hash = sha256(canonicalJson(genesis))`，作为 `seq = 1` 的 `prev_hash` 与 `rolling_root` 初始值。
- `compliance_maintainers` 中的 Ed25519 公钥**仅用于离线合规存根脚本签名**，私钥绝不部署到 Cloud Run 线上服务器。

#### 通用事件信封（Canonical Event Envelope）
所有事件采用按键名递归字典序排列的确定性 JSON 序列化：

```json
{
  "v": 1,
  "seq": 1,
  "prev_hash": "<genesis_hash_or_prev_event_hash>",
  "timestamp": "2026-12-29T07:01:00.000Z",
  "type": "report.created",
  "actor": {
    "github_id": 123456,
    "github_login": "octocat",
    "avatar_url": "https://avatars.githubusercontent.com/u/123456?v=4",
    "github_created_at": "2018-05-10T00:00:00Z",
    "github_public_repos": 42,
    "github_followers": 128
  },
  "payload": { "...": "..." },
  "event_hash": "sha256_hex_of_canonical_envelope_without_event_hash"
}
```
- **工程拍板（`actor` 公开资历快照）**：同一次 GitHub OAuth `/user` 请求即可免费拿到 `github_created_at`、`github_public_repos`、`github_followers`（均为 GitHub 公开字段），写入事件快照后，未来 v2 权重策略即可在不迁移 v1 历史账本的前提下，同时回溯投票当时的账号年限与基础公开活跃度。

#### 七类核心事件
1. **`report.created`**（发布新报告）
   - `report_id`: `rpt_<seq>`
   - `subject`: 被报告对象名称（2–80 字）
   - `category`: `ai-service` | `open-source` | `cloud-saas` | `career` | `security` | `other`
   - `title`: 标题（5–120 字）
   - `summary`: 摘要（10–280 字）
   - `body_md`: 正文 Markdown（20–10,000 字）
   - `evidence`: 数组（0–10 条），每条含 `{ label, url?, sha256?, filename?, note? }`
2. **`report.addendum`**（追加补充证据或反证）
   - `report_id`: 目标报告 ID
   - `kind`: `author_update` | `community_evidence` | `counter_evidence`
   - `body_md`: 补充内容（10–5,000 字）
   - `evidence`: 附加证据数组（0–5 条）
3. **`vote.cast`**（社区置信度投票）
   - `report_id`: 目标报告 ID
   - `stance`: `credible`（可信）| `uncertain`（存疑）| `disputed`（不实）
   - `reason`: 可选说明（0–500 字）
   - `attestation_refs`: 字符串数组（v1 为 `[]`）
   - **归约规则**：同一用户可再次投票修改立场；仅最新一条计入当前置信度，历史修改完整保留在审计时间线。
4. **`dispute.opened`**（发起防恶意举报的公开合议）
   - `dispute_id`: `dsp_<seq>`
   - `report_id`: 目标报告 ID
   - `reason_code`: `pii_doxxing` | `fabricated_evidence` | `spam_ad` | `duplicate` | `github_tos`
   - `detail`: 公开举证理由（15–1,000 字）
5. **`dispute.voted`**（合议投票）
   - `dispute_id`: 目标合议 ID
   - `decision`: `sustain`（支持折叠）| `reject`（驳回举报）
   - `reason`: 可选说明（0–300 字）
6. **`identity.attested`**（v2 权重认证预留事件，v1 仅定义 schema 与只读展示）
   - `provider`: `github_profile` | `openai_codex` | `google_gemini` | `anthropic_claude`
   - `tier`: 字符串（如 `verified` / `plus` / `pro` / `max`）
   - `proof_commitment`: 隐私保护校验哈希（绝不写入 API Key、Token 或邮箱明文）
   - `expires_at`: ISO 时间戳
7. **`compliance.tombstone`**（双层透明合规存根 — 用户已确认）
   - `target_seq`: 被合规脱敏的事件序号
   - `original_event_hash`: 被脱敏事件的原始 `event_hash`
   - `reason_code`: `legal_dmca` | `pii_redaction` | `github_tos_mandatory`
   - `public_note`: 公开合规说明
   - `redacted_fields`: 被脱敏的字段名列表（如 `["body_md", "summary", "evidence"]`）
   - `maintainer_sig`: 维护者使用离线 Ed25519 私钥对 `{ target_seq, original_event_hash, reason_code, public_note, redacted_fields }` 规范化 JSON 的签名（公钥锚定在 `genesis.json` 的 `compliance_maintainers` 中）。

### 5.3 双层透明合规存根协议与校验语义（用户已确认）

- **执行入口**：不暴露任何线上 HTTP 删帖 API；仅提供离线运维脚本 `scripts/compliance-tombstone.ts`，由 `genesis.json` 公示维护者在本地签名并提交。
- **双层落库格式**：
  1. 追加一条新的 `compliance.tombstone` 正常事件（计入 `seq` 与 `rolling_root`）。
  2. 将 `target_seq` 对应的单事件文件与所在分块 NDJSON 行替换为确定性**脱敏存根信封**：保留 `v`、`seq`、`prev_hash`、`timestamp`、`type`、`actor`、原始 `event_hash`（记在 `original_event_hash`）与 `redacted: true`、`tombstone_seq`，仅将涉密文本字段清空或替换为 `"[REDACTED_FOR_COMPLIANCE]"`。
- **校验器语义（`packages/core`）**：
  - 对未脱敏事件：严格比对 `sha256(canonical) === event_hash`、`prev_hash === prev.event_hash` 与 `rolling_root`。
  - 对 `redacted: true` 的脱敏存根：校验器**必须**在后续事件中找到对应的 `compliance.tombstone` 事件，同时验证：① `actor.github_id` 属于 `genesis.json` 的 `compliance_maintainers`；② `maintainer_sig` 通过对应 Ed25519 公钥验签；③ `original_event_hash` 精确衔接 `seq + 1` 的 `prev_hash` 与整条 `rolling_root`。全部满足时校验返回 `VERIFIED_WITH_TOMBSTONES`（前端透明展示“全链结构完整 · 含 N 条公开合规脱敏”）；任何一项不符立刻报 `TAMPER_DETECTED`。
- **归约器处理规则**：
  - `report.created` 被脱敏 → 报告状态变为 `redacted`，正文/摘要/证据显示公开合规说明，锁定该报告后续新投票/补充/合议。
  - `report.addendum` 被脱敏 → 隐藏该条补充的正文与证据，保留时间线存根。
  - `vote.cast` / `dispute.opened` / `dispute.voted` 被脱敏 → 仅隐藏其 `reason`/`detail` 文本，**完整保留立场与票权权重**，防止合规流程被滥用于操纵置信度票数。

### 5.4 动态可逆社区合议状态机（用户已确认）

为彻底防止恶意举报与水军偷袭，同时让未来接入 AI 权重后能自动平反：
- **实时动态结算（无固定截止锁死）**：每条 `dispute` 按所有投票人最新一条 `dispute.voted`（支持改票，历史改票全程留痕；报告作者与合议发起人均可参与，界面明确标注其身份标签）结合当前生效的 `WeightPolicy` 实时计算：
  - $W_{\text{sustain}}$ = 支持折叠总权重，$W_{\text{reject}}$ = 驳回总权重，$W_{\text{disp\_total}} = W_{\text{sustain}} + W_{\text{reject}}$。
- **三种实时状态**：
  1. `active`（合议进行中）：尚未达到触发阈值，报告保持正常展示，顶部给出“有公开争议合议正在投票”入口。
  2. `sustained`（合议通过 → 报告 `collapsed`）：$W_{\text{disp\_total}} \ge 5.0$ 且 $W_{\text{sustain}} / W_{\text{disp\_total}} \ge 0.75$。此时报告在列表中默认折叠并显示透明原因与票数，点击仍可展开查验哈希与内容。
  3. `rejected`（多数驳回）：$W_{\text{disp\_total}} \ge 5.0$ 且 $W_{\text{reject}} / W_{\text{disp\_total}} > 0.50$。合议结果与发起人永久公示在报告审计区。
- **自动可逆平反**：若已处于 `collapsed` 的报告因后续社区成员投出 `reject` 票、改票，或未来切换 v2 AI 权重公式导致 $W_{\text{sustain}} / W_{\text{disp\_total}} < 0.75$ 或 $W_{\text{disp\_total}} < 5.0$，该合议自动退出 `sustained`，报告**立即恢复正常展示**。
- **反骚扰冷却与防重提**：
  - 同一 `(report_id, reason_code)` 存在 `active` 或 `sustained` 合议时，禁止重复发起。
  - 某 `(report_id, reason_code)` 合议处于 `rejected` 状态时，自该合议最后一次使其进入 `rejected` 的投票时间起 **30 天内**禁止同类别重提（通过确定性时间戳检查，纯函数归约以 `asOf` 传入当前时间或最新事件时间）。
- **折叠态交互开放**：报告即使处于 `collapsed` 状态，仍允许社区成员继续投 `vote.cast`、`dispute.voted` 以及提交 `report.addendum`（确保平反与反证通道永不关闭）。

### 5.5 GitHub 原子写入与并发一致性协议

1. 网关收到已登录用户的写入请求，先做参数校验、频率限制和业务规则检查。
2. 进入进程内串行写队列，读取当前内存链头（首次或冲突时同步远端 `refs/heads/main`）。
3. 构造 `seq = latest_seq + 1`、`prev_hash = latest_hash` 的事件，计算 `event_hash` 与新 `rolling_root = sha256(prev_rolling_root + ":" + event_hash)`。
4. 通过 GitHub Git Data API 一次原子提交 **3 个 Blob**：
   - `ledger/events/<dir>/<seq8>.json`
   - `ledger/chunks/<chunk4>.ndjson`（追加新行）
   - `ledger/head.json`
   基于当前 `headCommitSha` 创建 Tree 与 Commit，调用 `PATCH /repos/{owner}/{repo}/git/refs/heads/main` 且严格设置 **`force: false`**。
5. 若返回 `422`（并发实例已抢先提交）→ 拉取远端最新 `head.json` 与增量事件，重算 `seq`/`prev_hash`/`event_hash`/`rolling_root` 后自动重试（最多 5 次，带随机退避）。
6. **本地开发模式**：抽象 `LedgerStore` 接口，同时提供 `GitHubLedgerStore`（生产）与 `LocalGitLedgerStore`（本地用真实 `git` 仓库提交，离线可完整验证所有功能与端到端测试）。

### 5.6 社区置信度与可插拔权重引擎

#### 权重接口（`packages/core/src/weights.ts`）
```ts
export interface WeightContext {
  actor: ActorSnapshot
  attestations: IdentityAttestation[]
  report: ReportState
  voteTimestamp: string
}

export interface WeightPolicy {
  readonly id: string          // 如 "v1-uniform" | 未来 "v2-ai-hybrid"
  readonly label: string
  computeWeight(ctx: WeightContext): { weight: number; breakdown: Record<string, number> }
}
```
- **权重策略演进机制（我的架构拍板）**：权重策略属于**读层/客户端可选的开源确定性策略**，不锁死在 `genesis.json` 中；首期运行 `v1-uniform`（每人权重 `1.0`），未来上线 `v2-ai-hybrid`（融合 GitHub 资历与 Codex/Gemini/Claude Code 认证权重）时，前端甚至允许用户切换对比“均权视角”与“AI 认证加权视角”，实现 100% 透明。

#### 置信度计算公式（贝叶斯先验平滑）
对每条报告统计所有去重后的最新有效投票（先验强度 $m = 3.0$，先验均值 `0.5`）：
$$\text{confidence} = \frac{W_{\text{cred}} + 0.5 \cdot W_{\text{unc}} + 0.5 \cdot m}{W_{\text{total}} + m}$$

派生状态：
- `redacted`：存在已验签的 `compliance.tombstone`（最高优先级）
- `collapsed`：存在处于 `sustained` 状态的社区合议（仍可点击展开与继续投票）
- `unverified`（待验证）：$W_{\text{total}} < 3.0$
- `high_confidence`（高置信）：$W_{\text{total}} \ge 3.0$ 且 $\text{confidence} \ge 0.72$
- `low_confidence`（偏不实）：$W_{\text{total}} \ge 3.0$ 且 $\text{confidence} \le 0.38$
- `contested`（争议中）：其余正反分歧报告

---

## 6. 移动端 UI 与 Liquid Glass 交互设计

### 6.1 视觉基调与移动端适配
- **移动端优先（Mobile-First PWA）**：主视觉与触控热区围绕 `390×844` 手机视口设计（触控目标 `>= 44px`，安全区 `env(safe-area-inset-*)` 适配，`manifest.webmanifest` 支持添加到主屏幕）；桌面端优雅居中展示。
- **背景层设计**：柔和克制的极客极光网格背景（支持明/暗双主题），让 Liquid Glass 玻璃边缘呈现真实折射与色散，同时确保正文对比度满足 WCAG AA。
- **严格遵守 Liquid Glass 组件规范**：从 `https://liquidglass.onemorethink.dev/r/liquid-glass.json` 原样引入 `components/liquid-glass/`，禁止修改 `engine.ts` 与 shader；列表分页（每页 15 条）保障低端手机流畅度。

### 6.2 页面结构与组件映射

```text
┌────────────────────────────────────┐
│  iReport   [#142 已校验]   [@user] │  ← 顶部精简栏 (GlassBadge + GlassButton)
│  [ 搜索报告 / 对象 / 哈希...     ] │  ← GlassSearch
│  ( 高置信 | 争议中 | 最新 | 全部 ) │  ← GlassTabs (折射透镜切换)
├────────────────────────────────────┤
│ ┌────────────────────────────────┐ │
│ │ [AI服务] Acme API    #042·8f3a │ │  ← GlassCard (折射边缘)
│ │ 疑似静默降智与限流实测记录      │ │
│ │ ██████████░░ 84% 可信 · 28 票  │ │  ← 置信度条 + GlassCounter
│ └────────────────────────────────┘ │
├────────────────────────────────────┤
│  [ 广场 ] [ 发布 ] [ 审计 ] [ 我的 ] │  ← 底部悬浮 GlassTabBar (弹性拉伸)
└────────────────────────────────────┘
```

1. **广场（Feed）**：顶部 `GlassBadge`（链高度与状态）+ `GlassButton`（登录/头像）、`GlassSearch`、`GlassTabs`（`高置信 / 争议中 / 最新 / 全部`）、`GlassSelect`（分类）、`GlassCard` 报告列表 + `GlassCounter` 置信度与票数；折叠报告默认收起并展示透明合议提示条，点击可展开。
2. **报告详情（Report Detail）**：顶部 `GlassButtonGroup`（返回 / 分享 / 直达 GitHub 文件）、`GlassCard` 报告主体（Markdown 安全渲染，**外链图片统一渲染为防 IP 追踪的安全跳转卡片**）、`GlassAccordion` 证据清单（链接 + 可复制 SHA-256 指纹）、置信度面板（`GlassCounter` + `GlassPopover` 透明公式）、投票交互区（`GlassButtonGroup` 选可信/存疑/不实 + `GlassInput` 理由 + `GlassActionButton` 液滴融合上链）、追加证据/投票/合议全量时间线、`GlassDialog` + `GlassSlideToConfirm` 发起或表决社区合议。
3. **发布报告（Submit）**：对象名、标题、`GlassSelect` 分类、摘要、Markdown 编辑与预览、证据外链列表 + **纯本地浏览器端文件 SHA-256 指纹计算器**、合规提示 `Checkbox`、底部 **`GlassSlideToConfirm`**（“向右滑动 · 永久写入 GitHub 链账本”）。
4. **链上审计（Verify）**：链头概览卡（`GlassCard`），支持填写或使用默认 `owner/repo` 一键触发 **`GlassActionButton`** 直连 `raw.githubusercontent.com` 拉取 `genesis.json`、`head.json` 与 `chunks/*.ndjson` 独立完成全链 SHA-256 与合规存根验算，并与后端返回状态交叉比对；下方提供 `GlassAccordion` 区块浏览器及一键 Fork 镜像备份入口。
5. **我的与权重中心（Profile）**：GitHub 身份卡（头像、账号年限、公开仓库数、当前权重 `1.0x`）、**AI 工具权重认证入口（v2 预留）**（展示 **Codex / OpenAI**、**Gemini / Google**、**Claude Code / Anthropic** 认证槽位与抗水军规划说明）、个人发帖/投票流水、明暗主题切换 `Switch`。
6. **全局提示**：`GlassToaster` 反馈上链成功（含区块号与 GitHub 链接）、校验结果或限流提示。

---

## 7. 安全、防滥用与隐私保护

1. **GitHub OAuth 安全**：Authorization Code Flow + `state` CSRF 防护；服务端签发 `HttpOnly; SameSite=Lax; Secure` 会话 Cookie；OAuth `access_token` 仅在登录瞬间拉取 `/user` 后立即丢弃，最小权限 `read:user`。本地演示登录严格受限于 `NODE_ENV !== 'production' && ENABLE_DEV_AUTH === 'true'`，生产开启时拒绝启动。
2. **写操作限流**：按 `github_id` 与 IP 令牌桶限流（如每小时最多发 3 篇报告、每分钟最多 10 次投票、每天最多发起 3 次合规合议）。
3. **XSS、读者 IP 隐私与 CSP（用户已确认）**：
   - Markdown 禁止 raw HTML，链接仅允许 `http:` / `https:` 且附加 `rel="noopener noreferrer nofollow"`。
   - **禁止自动渲染正文第三方外链图片**：Markdown 中的 `![alt](url)` 转为带域名提示的安全外链跳转卡，避免追踪像素泄露全站读者真实 IP。
   - 严格 CSP 响应头：`img-src 'self' https://avatars.githubusercontent.com data:`、`script-src 'self'`、`object-src 'none'`。
4. **密钥隔离**：线上容器仅持有 `GITHUB_CLIENT_SECRET`、`GITHUB_LEDGER_TOKEN`（细粒度 PAT，仅限单个 `ireport-ledger` 仓库的 `Contents: Read and write`）与 `SESSION_SECRET`；合规存根 Ed25519 私钥仅离线保存，永不上传服务器。

---

## 8. 部署与运维方案（Google Cloud Run + GitHub）

1. **单容器构建**：多阶段 `Dockerfile`（Node 24 Alpine），编译前端静态资源与 Hono API 服务到单一镜像，暴露 `PORT`（默认 `8080`），带 `/api/health` 健康检查。
2. **Google Cloud Run 配置**：`--allow-unauthenticated`、`--min-instances=0`、`--max-instances=2`、`--memory=512Mi --cpu=1`，凭据通过 Secret Manager 或环境变量注入。
3. **配套脚本与文档**：
   - `scripts/init-ledger.ts`：初始化 `ireport-ledger` 仓库（生成 `genesis.json`、`head.json`、`chunks/0000.ndjson`、离线 Ed25519 合规密钥对与 `README.md`）。
   - `scripts/compliance-tombstone.ts`：离线运维合规存根签名与提交工具。
   - `scripts/deploy-cloudrun.sh`：一键构建并部署至 Google Cloud Run。
   - `docs/DEPLOYMENT.md`：GitHub OAuth App、细粒度 Token 与 Cloud Run 完整上线指南。
4. **上线协作**：本地开发、自动化测试与移动端视觉验收完成后，配合你完成 GitHub 账本仓库创建、OAuth 凭据与 Google Cloud 授权，正式部署上线并验证线上真实上链与全链校验。

---

## 9. 交由实现阶段自行决定的细节（Left to Builder）

- 前端路由选型（轻量 history/hash 路由或 React Router）与请求封装。
- 后端入参校验库（如 Zod）与结构化日志格式。
- 内存缓存刷新策略（默认 30s 后台同步 + 写后立即更新 + 手动刷新端点）与冷启动拉取实现。
- 自动化测试框架配置（Vitest + Hono `app.request` 端到端测试）与本地开发种子数据。
- PWA 图标与极光背景具体配色参数微调（确保明暗双主题与 Liquid Glass 折射协调）。

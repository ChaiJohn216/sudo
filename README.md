# #Sudo — 做自己话语权的管理员

<p align="left">
  <img src="./apps/web/public/logo.svg" alt="#Sudo · 做自己话语权的管理员" width="320" />
</p>

基于 **GitHub 只增不减哈希链账本** 与 **Liquid Glass UI (`liquidglass.onemorethink.dev`)** 构建的移动端优先极客 Markdown 文章与逐句评议社区。

- **主代码仓库**：[`https://github.com/ChaiJohn216/sudo`](https://github.com/ChaiJohn216/sudo)
- **公开账本仓库**：[`https://github.com/ChaiJohn216/sudo-ledger`](https://github.com/ChaiJohn216/sudo-ledger)

> **仓库改名兼容性说明**：本仓库与公开账本仓库已由原 `ChaiJohn216/ireport`、`ChaiJohn216/ireport-ledger` 更名为 `ChaiJohn216/sudo`、`ChaiJohn216/sudo-ledger`。旧仓库名均由 GitHub 自动永久重定向，现有线上服务不会受到即时影响；下次更新或重新部署 Google Cloud Run 时，请显式配置 `GITHUB_LEDGER_REPO=sudo-ledger`（部署脚本默认值已同步更新）。同时，为兼容既有云端资源与账本链结构，**内部包名 `@ireport/*`、Cloud Run 服务名 `ireport`、Secret Manager 密钥名 `ireport-*`、`Dockerfile` 与 `genesis.json` 均保持不变**。

## 核心特性

- **像维护代码一样写作与协作**：每篇文章以纯 Markdown 撰写，支持完整修订历史（Revisions）、一键 Fork、下载带 YAML front matter 的 `.md` 源码、Star 收藏，以及类 GitHub 的 Issues 与 Discussions 讨论区。
- **逐句智能选句与荧光笔共识**：确定性中英文混排分句引擎将文章拆分为可寻址句子，点击或划选正文自动吸附整句并表态**赞同（翠绿）**或**反对（绯红）**；句子下方以渐变荧光笔实时呈现加权共识倾向与热度，跨修订版本按句子指纹自动重新锚定，支持楼中楼回复与可调节不透明度的半透明背景表情贴纸。
- **公开透明的声誉加权投票（`v2-reputation`）**：支持文章级赞同/反对加权投票与逐句批注加权汇总，基于公开账本中的 GitHub 资历快照与高门槛 AI 开发者认证槽位（Codex / Gemini / Claude Code）按纯函数确定性计算票权（`1.0×`–`6.0×`），可通过环境变量 `WEIGHT_POLICY` 在 `v2-reputation` 与 `v1-uniform` 之间切换。详见 [docs/voting-weight.md](./docs/voting-weight.md)。
- **类区块链不可篡改账本**：每篇文章、修订、Fork、Star、文章投票、Issue、逐句批注、回复与表情反应都以规范化 JSON 计算 SHA-256 链式哈希（`seq`、`prev_hash`、`event_hash`、`rolling_root`），通过 GitHub Git Data API（`force: false` CAS）原子提交到公开 GitHub 账本仓库（双层目录：`events/` 单事件 + `chunks/*.ndjson` 分块），并完整兼容既有账本协议事件。
- **浏览器端直连独立审计**：手机浏览器内置 Web Crypto SHA-256 校验器，直接从 `raw.githubusercontent.com` 拉取主库或任意社区 Fork 独立重算整链与滚雪球根哈希，并与后端数据交叉验证。
- **双层透明合规存根**：常规争议永不篡改原始记录；仅在极端隐私/法律红线下支持创世公示维护者离线 Ed25519 签名脱敏并留痕，绝不静默删帖。
- **Liquid Glass 移动端体验**：原样集成 `liquidglass.onemorethink.dev` WebGL2 实时光折射组件库，支持 PWA 添加主屏与明/暗双主题，正文禁用第三方自动外链图片防止追踪像素泄露读者 IP。

## 文档索引

- 品牌与视觉规范：[docs/brand.md](./docs/brand.md)（3 个程序员主题 SVG Logo 方案对比、选定「Root Highlight 提权荧光笔」设计说明与 `<Logo />` 组件用法）
- 声誉加权投票机制：[docs/voting-weight.md](./docs/voting-weight.md)（`v2-reputation` 完整公式、`WEIGHT_POLICY` 切换、独立复算与社区治理演进）
- 云端上线部署指南：[docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)（Google Cloud Run 单容器 + `ChaiJohn216/sudo-ledger` 公开账本仓库）

## 本地快速启动

```bash
pnpm install
pnpm build
pnpm dev:seed
ENABLE_DEV_AUTH=true pnpm --filter @ireport/server start
```

打开 `http://localhost:8080`（推荐手机视口 `390×844` 浏览）。如需切换为均权策略本地运行，可设置 `WEIGHT_POLICY=v1-uniform`。

## 测试与类型检查

```bash
pnpm test
pnpm typecheck
pnpm build
```

## 云端部署

详见 [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)（Google Cloud Run 单容器 + 公开 GitHub 账本仓库 `ChaiJohn216/sudo-ledger`；内部包名 `@ireport/*`、Cloud Run 服务名 `ireport`、Secret 名称 `ireport-*`、`Dockerfile` 与 `genesis.json` 保持不变）。

# iReport — 去中心化极客公信力链式论坛

基于 **GitHub 只增不减哈希链账本** 与 **Liquid Glass UI (`liquidglass.onemorethink.dev`)** 构建的移动端优先社区爆料与事实核查平台。

## 核心特性

- **类区块链不可篡改账本**：每条报告、补充证据、投票与社区合议都以规范化 JSON 计算 SHA-256 链式哈希（`seq`、`prev_hash`、`event_hash`、`rolling_root`），通过 GitHub Git Data API（`force: false` CAS）原子提交到公开 GitHub 仓库（双层目录：`events/` 单事件 + `chunks/*.ndjson` 分块）。
- **浏览器端直连独立审计**：手机浏览器内置 Web Crypto SHA-256 校验器，直接从 `raw.githubusercontent.com` 拉取主库或任意社区 Fork 独立重算整链与置信度，并与后端数据交叉验证。
- **防恶意举报动态可逆合议**：单次举报无法删帖；举报作为公开争议提案进入社区动态实时表决，被多数驳回的恶意举报永久公示并触发 30 天同类别冷却；即使被折叠，后续反票或接入 AI 账号权重后跌破阈值即可自动平反。
- **双层透明合规存根**：常规争议永不改原文件；仅在极端隐私/法律红线下支持创世公示维护者离线 Ed25519 签名脱敏并留痕，绝不静默删帖。
- **面向极客的权重扩展接口**：首期采用 GitHub 账号登录 + 均权 `1.0x` 投票，事件完整留存 GitHub 公开资历快照与认证槽位，无缝演进至 **Codex / Gemini / Claude Code** 等高门槛 AI 账号加权体系。
- **Liquid Glass 移动端体验**：原样集成 `liquidglass.onemorethink.dev` WebGL2 实时光折射组件库，支持 PWA 添加主屏与明/暗双主题，且正文禁用第三方自动外链图片防止追踪像素泄露读者 IP。

## 本地快速启动

```bash
pnpm install
pnpm build
pnpm dev:seed
ENABLE_DEV_AUTH=true pnpm --filter @ireport/server start
```

打开 `http://localhost:8080`（推荐手机视口 `390×844` 浏览）。

## 测试与类型检查

```bash
pnpm test
pnpm typecheck
pnpm build
```

## 云端部署

详见 [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)（Google Cloud Run 单容器 + 公开 GitHub 账本仓库）。

# #Sudo 上线部署指南（GitHub 账本 + Google Cloud Run）

**#Sudo（「做自己话语权的管理员」）** 采用**无数据库、单容器**架构：所有 Markdown 文章、修订历史、Fork/Star、文章加权投票、Issues/讨论、逐句荧光笔批注、回复与反应记录全部以 SHA-256 哈希链保存在公开 GitHub 账本仓库，Google Cloud Run 仅运行无状态网关与静态前端，空闲自动缩容至 0（免费额度即可长期运行）。

- **主代码仓库**：[`https://github.com/ChaiJohn216/sudo`](https://github.com/ChaiJohn216/sudo)
- **公开账本仓库**：[`https://github.com/ChaiJohn216/sudo-ledger`](https://github.com/ChaiJohn216/sudo-ledger)

> **仓库改名与已有云资源兼容说明**：
> 1. 原仓库 `ChaiJohn216/ireport` 与 `ChaiJohn216/ireport-ledger` 已更名为 `ChaiJohn216/sudo` 与 `ChaiJohn216/sudo-ledger`。旧仓库名由 GitHub 自动重定向，**既有线上服务不会受到即时影响**；但为了避免依赖重定向，**下次部署或更新 Cloud Run 时请显式设置 `GITHUB_LEDGER_REPO=sudo-ledger`**（`scripts/deploy-cloudrun.sh`、`.env.example` 与 `scripts/init-ledger.ts` 的默认值已同步更新为 `sudo-ledger`）。
> 2. 为无痛衔接既有 Google Cloud 资源与账本协议，**Cloud Run 默认服务名 `ireport`、Google Secret Manager 密钥名 `ireport-*`（`ireport-ledger-token`、`ireport-oauth-secret`、`ireport-session-secret`）、内部包名 `@ireport/*`、`Dockerfile` 以及 `genesis.json` 创世结构均保持不变**。

---

## 第一步：准备公开 GitHub 账本仓库

1. 在 GitHub 创建一个**公开仓库**，推荐命名：`sudo-ledger`（对应示例：`ChaiJohn216/sudo-ledger`；勾选创建空仓库，或包含一个默认 `main` 分支）。若你已将原 `ireport-ledger` 仓库改名为 `sudo-ledger`，可直接使用该仓库并跳过创世初始化。
2. 创建一个 **Fine-grained Personal Access Token (PAT)**：
   - Repository access: 选择 **Only select repositories** → 仅勾选 `sudo-ledger`。
   - Repository permissions: **Contents → Read and write**（其余权限全部留空，最小权限原则）。
3. 初始化创世区块与离线合规密钥（新账本在本地运行一次）：

```bash
export GITHUB_LEDGER_OWNER="你的GitHub用户名"
export GITHUB_LEDGER_REPO="sudo-ledger"
export GITHUB_LEDGER_TOKEN="github_pat_xxx"

pnpm ledger:init \
  --mode github \
  --owner "$GITHUB_LEDGER_OWNER" \
  --repo "$GITHUB_LEDGER_REPO" \
  --maintainer-id 你的GitHub数字ID \
  --maintainer-login 你的GitHub用户名
```

> ⚠️ **安全提醒**：脚本会输出 `COMPLIANCE_PRIVATE_KEY_PKCS8_B64`，请离线妥善保管（如密码管理器），**绝对不要**上传到 Cloud Run 环境变量。该私钥仅在极端触犯 GitHub 合规条款（如人肉隐私 PII）时由本地离线脚本 `pnpm ledger:tombstone` 使用。

---

## 第二步：创建 GitHub OAuth App

1. 打开 `GitHub Settings → Developer settings → OAuth Apps → New OAuth App`。
2. 填写：
   - **Application name**: `#Sudo`
   - **Homepage URL**: 你的 Cloud Run 域名（首次可先填 `https://sudo.example.com`，部署拿到真实 URL 后回来更新）
   - **Authorization callback URL**: `https://<你的Cloud Run域名>/api/auth/callback`
3. 记下 `Client ID` 并生成一个 `Client Secret`。

---

## 第三步：一键部署到 Google Cloud Run

确保已安装并登录 Google Cloud CLI（`gcloud auth login`），并启用 Cloud Run 与 Cloud Build API：

```bash
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com --project 你的GCP项目ID
```

导出必要环境变量后执行部署脚本（复用仓库内既有 `Dockerfile` 与 `scripts/deploy-cloudrun.sh`，默认服务名仍为 `ireport`）：

```bash
export GCP_PROJECT_ID="你的GCP项目ID"
export GCP_REGION="asia-east1"
export GITHUB_LEDGER_OWNER="你的GitHub用户名"
export GITHUB_LEDGER_REPO="sudo-ledger"
export GITHUB_LEDGER_TOKEN="github_pat_xxx"
export GITHUB_CLIENT_ID="Ov23li..."
export GITHUB_CLIENT_SECRET="xxx"
export SESSION_SECRET="$(openssl rand -hex 32)"

bash scripts/deploy-cloudrun.sh
```

> 💡 **使用 Google Secret Manager（推荐）**：设置 `USE_SECRET_MANAGER=true` 时，部署脚本会继续绑定既有的三个密钥名 `ireport-ledger-token`、`ireport-oauth-secret`、`ireport-session-secret`，无需在 GCP 中重建或改名 Secret。

部署完成后脚本会打印线上 HTTPS 地址（例如 `https://ireport-xxxxxx-de.a.run.app`）：
1. 把该地址填入 GitHub OAuth App 的 Callback URL：`https://ireport-xxxxxx-de.a.run.app/api/auth/callback`。
2. 如需单独更新已有 `ireport` 服务的 `PUBLIC_ORIGIN`、改名后的账本仓库名或投票加权策略（默认 `v2-reputation`，可切 `v1-uniform`，详见 [docs/voting-weight.md](./voting-weight.md)）：
   ```bash
   gcloud run services update ireport \
     --project "$GCP_PROJECT_ID" \
     --region "$GCP_REGION" \
     --update-env-vars "PUBLIC_ORIGIN=https://ireport-xxxxxx-de.a.run.app,GITHUB_LEDGER_REPO=sudo-ledger"
   ```

---

## 第四步：线上防篡改验证

1. 手机浏览器访问你的 `#Sudo` 线上地址，用 GitHub 账号登录，发布第一篇 Markdown 测试文章、尝试文章投票并对句子划下赞同/反对荧光笔批注。
2. 打开底部 **「审计」** 页，点击 **「直连 GitHub 独立验算」**，浏览器会绕过后端直接向 `raw.githubusercontent.com` 拉取创世块、链头与分块事件完成 SHA-256 校验，并与后端数据交叉核对。
3. 任何人都可以点击「Fork 镜像备份」，把你的 `sudo-ledger`（如 `ChaiJohn216/sudo-ledger`）复制到自己名下并在审计页粘贴 Fork 仓库地址独立核验。

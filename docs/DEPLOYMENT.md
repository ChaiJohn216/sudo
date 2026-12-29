# iReport 上线部署指南（GitHub 账本 + Google Cloud Run）

iReport 采用**无数据库、单容器**架构：所有真实帖子、证据指纹、投票与合议记录全部以 SHA-256 哈希链保存在公开 GitHub 仓库，Google Cloud Run 仅运行无状态网关与静态前端，空闲自动缩容至 0（免费额度即可长期运行）。

---

## 第一步：创建公开 GitHub 账本仓库

1. 在 GitHub 创建一个**公开仓库**，推荐命名：`ireport-ledger`（勾选创建空仓库，或包含一个默认 `main` 分支）。
2. 创建一个 **Fine-grained Personal Access Token (PAT)**：
   - Repository access: 选择 **Only select repositories** → 仅勾选 `ireport-ledger`。
   - Repository permissions: **Contents → Read and write**（其余权限全部留空，最小权限原则）。
3. 初始化创世区块与离线合规密钥（在本地运行一次）：

```bash
export GITHUB_LEDGER_OWNER="你的GitHub用户名"
export GITHUB_LEDGER_REPO="ireport-ledger"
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
   - **Application name**: `iReport`
   - **Homepage URL**: 你的 Cloud Run 域名（首次可先填 `https://ireport.example.com`，部署拿到真实 URL 后回来更新）
   - **Authorization callback URL**: `https://<你的Cloud Run域名>/api/auth/callback`
3. 记下 `Client ID` 并生成一个 `Client Secret`。

---

## 第三步：一键部署到 Google Cloud Run

确保已安装并登录 Google Cloud CLI（`gcloud auth login`），并启用 Cloud Run 与 Cloud Build API：

```bash
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com --project 你的GCP项目ID
```

导出必要环境变量后执行部署脚本：

```bash
export GCP_PROJECT_ID="你的GCP项目ID"
export GCP_REGION="asia-east1"
export GITHUB_LEDGER_OWNER="你的GitHub用户名"
export GITHUB_LEDGER_REPO="ireport-ledger"
export GITHUB_LEDGER_TOKEN="github_pat_xxx"
export GITHUB_CLIENT_ID="Ov23li..."
export GITHUB_CLIENT_SECRET="xxx"
export SESSION_SECRET="$(openssl rand -hex 32)"

bash scripts/deploy-cloudrun.sh
```

部署完成后脚本会打印线上 HTTPS 地址（例如 `https://ireport-xxxxxx-de.a.run.app`）：
1. 把该地址填入 GitHub OAuth App 的 Callback URL：`https://ireport-xxxxxx-de.a.run.app/api/auth/callback`。
2. 将 Cloud Run 环境变量 `PUBLIC_ORIGIN` 更新为该地址（若首次未预先传入）：
   ```bash
   gcloud run services update ireport \
     --project "$GCP_PROJECT_ID" \
     --region "$GCP_REGION" \
     --update-env-vars "PUBLIC_ORIGIN=https://ireport-xxxxxx-de.a.run.app"
   ```

---

## 第四步：线上防篡改验证

1. 手机浏览器访问你的线上地址，用 GitHub 账号登录，发布第一条测试报告并投票。
2. 打开底部 **「审计」** 页，点击 **「直连 GitHub 独立验算」**，浏览器会绕过后端直接向 `raw.githubusercontent.com` 拉取创世块、链头与分块事件完成 SHA-256 校验，并与后端数据交叉核对。
3. 任何人都可以点击「Fork 镜像备份」，把你的 `ireport-ledger` 复制到自己名下并在审计页粘贴 Fork 仓库地址独立核验。

# #Sudo 声誉加权投票机制（Voting Weight Policy）

> 对应实现：`packages/core/src/weights.ts`（纯函数策略注册表）、`packages/core/src/reducer.ts`（确定性账本归约）、`apps/server/src/config.ts`（`WEIGHT_POLICY` 环境配置）。

---

## 1. 设计目标

`#Sudo` 追求**抗女巫攻击（Anti-Sybil）**与**零黑箱透明（Zero Black-Box）**之间的平衡：
- 如果完全按账号 1 人 1 票，低成本批量注册的新号即可轻易淹没真实开发者的文章排序与逐句荧光笔共识；
- 如果由中心化平台用闭源算法暗箱降权或删帖，又违背了「做自己话语权的管理员」的初心。

因此，`#Sudo` 将投票权重定义为**完全开源、无副作用、仅依赖公开账本快照的纯函数**。所有影响票权的输入字段都永久固化在 GitHub 公开账本 [`ChaiJohn216/sudo-ledger`](https://github.com/ChaiJohn216/sudo-ledger) 的每个事件里，任何社区成员都可以在本地或浏览器端独立复算并逐笔核对。

---

## 2. `v2-reputation` 声誉加权公式（默认策略）

策略标识：`id = 'v2-reputation'`，`label = 'v2 声誉加权'`。

对于任意在事件时间 `voteTimestamp` 发起的表态（`article.voted` 或 `sentence.annotated`），根据该事件内记录的参与者快照 `actor` 与截至该时刻的公开身份认证记录 `attestations`，按以下确定性纯函数计算票权：

```text
ageYears        = max(0, (Date.parse(voteTimestamp) - Date.parse(actor.github_created_at)) / (365.25 * 86400000))
                  （若日期无法解析导致 NaN，则按 0 处理）

base            = 1.00
account_age     = min(1.0, ageYears / 5)
open_source     = min(0.5, log10(1 + max(0, actor.github_public_repos)) / 4)
followers       = min(0.5, log10(1 + max(0, actor.github_followers)) / 4)
ai_attestations = 1.0 × min(3, 满足 expires_at 严格晚于 voteTimestamp 的去重 AI 认证 provider 数量)

weight          = round2(min(6.0, base + account_age + open_source + followers + ai_attestations))
```

### 各项组成说明

| 维度 (`breakdown` 键) | 公式与规则 | 区间范围 | 设计意图 |
| --- | --- | :---: | --- |
| `base`（基础票权） | 固定 `1.0` | `1.00` | 每位完成 GitHub 登录的真实成员都拥有平等起步话语权 |
| `account_age`（账号年龄） | `min(1.0, ageYears / 5)` | `0.00 – 1.00` | 满 5 年账号封顶 `+1.0`，显著提高批量新号成本 |
| `open_source`（开源仓库） | `min(0.5, log10(1 + repos) / 4)` | `0.00 – 0.50` | 对数曲线平滑衰减，鼓励公开创作同时防止靠刷空仓库套利 |
| `followers`（社区关注） | `min(0.5, log10(1 + followers) / 4)` | `0.00 – 0.50` | 对数曲线防止大 V 垄断（100 关注与 10000 关注封顶同为 `0.50`） |
| `ai_attestations`（高门槛 AI 认证） | 支持 `openai_codex`、`google_gemini`、`anthropic_claude`；同一 provider 去重，仅计 `expires_at > voteTimestamp` 的有效认证，每个 `+1.0` | `0.00 – 3.00` | 借助高门槛付费/活跃开发者 AI 生态提供独立抗女巫信誉信号；过期后自动失效 |
| **总计 (`weight`)** | `round2(min(6.0, 上述五项之和))` | **`1.00 – 6.00`** | 严格封顶 `6.0×`，防止单一超级账号形成绝对话语垄断 |

> 数值精度说明：`breakdown` 的各项与 `weight` 均按 `round2` 保留 2 位小数；文章与句子聚合统计值（`vote_up_weight`、`vote_down_weight`、`vote_score` 等）保留 4 位小数；界面展示使用 `formatVoteWeight`（`0` 显示 `"0"`，`<100` 最多 1 位小数并去尾随 `.0`，`100–999` 取整，`>=1000` 显示 `"1.2k"`）。

### 典型账号票权示例

| 账号画像 | `base` | `account_age` | `open_source` | `followers` | `ai_attestations` | 总票权 `weight` |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| 刚注册的全新 GitHub 账号（0 年、0 仓、0 粉、无认证） | `1.00` | `0.00` | `0.00` | `0.00` | `0.00` | **`1.00×`** |
| 3 年活跃开发者（20 公开仓、50 关注、无 AI 认证） | `1.00` | `0.60` | `0.33` | `0.43` | `0.00` | **`2.36×`** |
| 6 年资深开发者（99 公开仓、99 关注、1 项有效 Codex + 1 项已过期 Gemini） | `1.00` | `1.00` | `0.50` | `0.50` | `1.00` | **`4.00×`** |
| 资深开源维护者（10 年、99 仓、99 粉、3 项有效 AI 认证） | `1.00` | `1.00` | `0.50` | `0.50` | `3.00` | **`6.00×`**（触顶） |

### 业务生效边界

1. **文章投票（`article.voted`）**：
   - 支持赞同（`up`）、反对（`down`）与撤回（`none`）；改票覆盖本人既有记录，撤回即删除本人记录；
   - **禁止作者自投**：服务端返回 `403 SELF_VOTE_FORBIDDEN`，账本归约层（`reducer.ts`）同样强制忽略 `actor.github_id === article.author.github_id` 的投票事件；
   - **Fork 不继承票数**：Fork 出的新文章票数从 0 重新累计；
   - 文章净加权得分 `vote_score = vote_up_weight - vote_down_weight` 纳入首页「推荐」排序。
2. **逐句荧光笔批注（`sentence.annotated`）**：
   - 每条批注写入 `weight`，同一句子的 `SentenceAggregate` 同时保留人数计数（`agree` / `argue`）与加权累计（`agreeWeight` / `argueWeight`）；
   - 荧光笔色相由加权比例 `agreeRatio = agreeWeight / (agreeWeight + argueWeight)` 决定（`0` 绯红 → `0.5` 琥珀黄 → `1` 翠绿），跨文章修订版本按 `sentence_hash` 自动重新锚定并保持加权计算一致。

---

## 3. 通过 `WEIGHT_POLICY` 环境变量切换策略

后端通过环境变量 `WEIGHT_POLICY` 选择当前实例生效的归约策略：

| `WEIGHT_POLICY` 值 | 对应策略 | 说明 |
| --- | --- | --- |
| `v2-reputation`（默认） | `ReputationWeightPolicy` | 上述声誉加权公式（`1.0×`–`6.0×`） |
| `v1-uniform` | `UniformWeightPolicy` | 所有已登录 GitHub 成员均等 `1.0×` 票权 |
| 其他任意未知值 | 启动失败 | 服务启动时立即抛出 `CONFIGURATION ERROR`，拒绝静默降级 |

### 本地开发切换示例

```bash
# 使用默认 v2-reputation 声誉加权
ENABLE_DEV_AUTH=true pnpm --filter @ireport/server start

# 切换为 v1-uniform 均权模式
WEIGHT_POLICY=v1-uniform ENABLE_DEV_AUTH=true pnpm --filter @ireport/server start
```

### Google Cloud Run 线上切换示例

```bash
gcloud run services update ireport \
  --project "$GCP_PROJECT_ID" \
  --region "$GCP_REGION" \
  --update-env-vars "WEIGHT_POLICY=v1-uniform"
```

> 切换 `WEIGHT_POLICY` 只改变服务端对账本事件的内存归约视图，**不会修改任何历史账本事件，也不会影响 `genesis.json` 或 SHA-256 哈希链校验**。

---

## 4. 零黑箱独立复算（可验证性保证）

`#Sudo` 账本中记录的是**原始行为与时间戳快照**，而不是仅由服务器背书的黑箱分数：
1. **数据全公开**：每个事件都包含完整的 `actor` 快照（`github_created_at`、`github_public_repos`、`github_followers`）与 `timestamp`，认证事件（`identity.attested`）公开记录 `provider` 与 `expires_at`，全部持久化在 [`ChaiJohn216/sudo-ledger`](https://github.com/ChaiJohn216/sudo-ledger) 的 `events/` 与 `chunks/*.ndjson` 中。
2. **纯函数重放**：`@ireport/core` 中的 `ReputationWeightPolicy.computeWeight` 与 `reduceLedger` 不依赖任何外部状态、随机数或系统当前时钟（完全基于事件自身的 `timestamp`），因此在任何机器、任意时刻重放同一份账本都会得到**逐比特一致**的 `weight`、`vote_score` 与 `agreeRatio`。
3. **浏览器端交叉验算**：打开应用底部「审计」页即可直连 `raw.githubusercontent.com` 拉取主账本或任意社区 Fork 独立完成全链 `verifyLedgerChain` 验算，杜绝服务端篡改事件或伪造票权。

---

## 5. 未来通过社区治理演进策略

权重公式本身并非一成不变。得益于可插拔的 `WeightPolicy` 注册表与不可篡改账本分层，策略演进遵循公开可审计的社区治理路径：

1. **公开提案与历史回测**：任何社区成员都可在 [`https://github.com/ChaiJohn216/sudo`](https://github.com/ChaiJohn216/sudo) 提交新策略提案（如 `v3-*`），拉取公开账本 `ChaiJohn216/sudo-ledger` 跑全量历史回测，量化对比新旧公式对排序与共识的影响，并在 `#Sudo` 社区正文里接受逐句评议。
2. **版本化不可变注册**：新策略以全新不可变 `policy_id`（如 `v3-*`）注册到 `WEIGHT_POLICIES`，保留 `v1-uniform` 与 `v2-reputation` 完整实现，确保历史审计与跨版本对照永远可复现。
3. **链上治理与多视图自由**：未来可通过链上治理参数事件声明社区主实例的默认策略生效高度；同时，因为账本数据完全开放，任何社区镜像或自托管实例依然拥有「用脚投票」的自由——可随时在同一份公开账本上选择自己认同的 `WEIGHT_POLICY`。

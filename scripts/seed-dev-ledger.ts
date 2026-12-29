import path from 'node:path'
import { verifyLedgerChain, type ActorSnapshot } from '@ireport/core'
import { DEV_PERSONAS } from '../apps/server/src/auth/github-oauth.js'
import { LocalGitLedgerStore } from '../apps/server/src/ledger/local-git-store.js'
import { LedgerService } from '../apps/server/src/ledger/store.js'

const EXTRA_DEVS: ActorSnapshot[] = [
  ...DEV_PERSONAS,
  {
    github_id: 10005,
    github_login: 'llm-bench-ops',
    avatar_url: 'https://avatars.githubusercontent.com/u/14957082?v=4',
    github_created_at: '2017-07-07T00:00:00Z',
    github_public_repos: 44,
    github_followers: 192,
  },
  {
    github_id: 10006,
    github_login: 'sec-zero-day',
    avatar_url: 'https://avatars.githubusercontent.com/u/4223?v=4',
    github_created_at: '2015-03-19T00:00:00Z',
    github_public_repos: 53,
    github_followers: 410,
  },
]

async function main() {
  const dir = path.resolve(process.env.LOCAL_LEDGER_DIR ?? '.local-ledger')
  const store = new LocalGitLedgerStore(dir)
  const ledger = new LedgerService(store)
  await ledger.init()

  if (ledger.getHead().latest_seq > 0) {
    console.log(`[seed] Ledger already contains ${ledger.getHead().latest_seq} events at ${dir}; skipping.`)
    return
  }

  const [linus, ada, k8s, rust, bench, sec] = EXTRA_DEVS

  // Report 1: High confidence AI API silent quantization report
  await ledger.append(linus, 'report.created', (seq) => ({
    report_id: `rpt_${seq}`,
    subject: 'NebulaRouter AI API',
    category: 'ai-service',
    title: '疑似夜间高峰静默切换低精度量化模型（附 200 次确定性基准复现）',
    summary:
      '连续 72 小时对标称旗舰 API 跑 temperature=0 代码补全评测，UTC 13:00–17:00 通过率骤降 19.4%，且响应头模型指纹与白昼不同。',
    body_md: `## 复现背景

过去一周内，我们团队在 CI 中使用 **NebulaRouter** 中转旗舰代码模型，发现北京时间晚 21:00 后单元测试生成质量明显下滑。

## 实测数据（200 次固定种子基准）

- **白天窗口（UTC 02:00–08:00）**：SWE-mini 子集通过率 \`78.5%\`，首字延迟 \`420ms\`
- **夜间高峰（UTC 13:00–17:00）**：相同 prompt 与 \`seed=42\` 下通过率跌至 \`59.1%\`，且 logprob 分布明显截断
- **可疑响应特征**：\`x-upstream-route\` 在高峰期变为 \`edge-q4-pool\`

## 诉求

希望服务商公开计费期间的真实后端精度，或至少在控制台允许关闭自动降级。`,
    evidence: [
      {
        label: '200 次基准原始 JSONL 日志指纹',
        filename: 'nebula-bench-2026-12.jsonl',
        sha256: '7f83b1657ff1fc53b92dc18148a1d65dfc2d4b1fa3d677284addd200126d9069',
        note: '本地运行 sha256sum 可核对原始测试日志未曾篡改',
      },
      {
        label: '公开复现评测仓库（GitHub）',
        url: 'https://github.com/example/nebula-benchmark-repro',
        note: '包含完整 harness 脚本与匿名脱敏响应头',
      },
    ],
  }))

  await ledger.append(ada, 'vote.cast', () => ({
    report_id: 'rpt_1',
    stance: 'credible',
    reason: '已用自己的付费 Key 跑完同一份评测脚本，夜间确实复现 16% 左右退化且出现相同路由头。',
    attestation_refs: [],
  }))
  await ledger.append(bench, 'vote.cast', () => ({
    report_id: 'rpt_1',
    stance: 'credible',
    reason: '对比官直连和 NebulaRouter，相同 seed 输出 token 序列在晚间完全偏离。',
    attestation_refs: [],
  }))
  await ledger.append(k8s, 'vote.cast', () => ({
    report_id: 'rpt_1',
    stance: 'credible',
    reason: '我们生产监控里也看到晚高峰 TTFT 变快但 JSON Schema 违规率翻倍。',
    attestation_refs: [],
  }))
  await ledger.append(rust, 'vote.cast', () => ({
    report_id: 'rpt_1',
    stance: 'credible',
    reason: '日志哈希校验无误，复现步骤非常清晰。',
    attestation_refs: [],
  }))
  await ledger.append(sec, 'report.addendum', () => ({
    report_id: 'rpt_1',
    kind: 'community_evidence',
    body_md:
      '补充抓包验证：在 UTC 14:20 发起的 30 次请求中，有 26 次响应耗时比白天快 45%，但长上下文召回测试（Needle-in-a-Haystack 64k）准确率从 96% 跌至 61%。',
    evidence: [
      {
        label: '64k 上下文召回测试报告指纹',
        filename: 'niah-64k-trace.json',
        sha256: '3c469e9d6c5875d37a43f353d4f88e61fcf812c66eee3457465a40b0da4153e0',
      },
    ],
  }))

  // Report 2: Contested open-source benchmark / licensing report with an active community dispute
  await ledger.append(k8s, 'report.created', (seq) => ({
    report_id: `rpt_${seq}`,
    subject: 'HyperVecDB',
    category: 'open-source',
    title: '官方宣传「比竞品快 10x」的基准脚本关闭了竞品索引缓存',
    summary:
      '审查其最新博客基准仓库发现，竞品配置默认禁用了 SIMD 加速与内存映射缓存，而自身开启了有损压缩量化。',
    body_md: `## 核查发现

仔细读完 HyperVecDB 官方发布的 benchmark Dockerfile 与运行脚本，存在两处明显不公平设定：

1. 对比基线数据库传入了 \`--disable-mmap --threads=1\`，而 HyperVecDB 自身默认使用 8 线程 + 预热内存页。
2. 召回率指标（Recall@10）只展示了 Top-100 近似值，实际 0.99 召回门槛下两者 QPS 差距不足 1.3 倍。

欢迎社区同仁下载脚本交叉验证，如果我有看漏官方最新 PR 请直接提交反证。`,
    evidence: [
      {
        label: 'Benchmark 对比 diff 存证哈希',
        filename: 'hypervecdb-bench.patch',
        sha256: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
      },
    ],
  }))

  await ledger.append(linus, 'vote.cast', () => ({
    report_id: 'rpt_7',
    stance: 'credible',
    reason: '确实在 benchmark/run.sh 第 48 行看到了竞品单线程参数。',
    attestation_refs: [],
  }))
  await ledger.append(rust, 'vote.cast', () => ({
    report_id: 'rpt_7',
    stance: 'disputed',
    reason: '官方 4 小时前已经合并 PR 修复了竞品线程数，并补充了 0.99 Recall 曲线。',
    attestation_refs: [],
  }))
  await ledger.append(ada, 'vote.cast', () => ({
    report_id: 'rpt_7',
    stance: 'uncertain',
    reason: '原博首版确实失真，但最新提交已修正，建议在正文补充时间线说明。',
    attestation_refs: [],
  }))
  await ledger.append(bench, 'vote.cast', () => ({
    report_id: 'rpt_7',
    stance: 'disputed',
    reason: '重新拉 main 分支实测，现在双边参数已对齐，原指控略显过时。',
    attestation_refs: [],
  }))
  await ledger.append(rust, 'dispute.opened', (seq) => ({
    dispute_id: `dsp_${seq}`,
    report_id: 'rpt_7',
    reason_code: 'fabricated_evidence',
    detail: '上游仓库已修复基准脚本并更新说明，建议合议评估当前标题是否误导后来读者。',
  }))
  await ledger.append(ada, 'dispute.voted', () => ({
    dispute_id: 'dsp_12',
    decision: 'reject',
    reason: '事后修复不代表发帖当时造假，保留原帖+补充社区反证比折叠更透明。',
  }))
  await ledger.append(linus, 'dispute.voted', () => ({
    dispute_id: 'dsp_12',
    decision: 'reject',
    reason: '反对折叠，历史营销翻车事实应当留档，反证时间线已足够澄清。',
  }))

  // Report 3: Cloud SaaS silent billing / hidden egress report (newly posted, unverified)
  await ledger.append(sec, 'report.created', (seq) => ({
    report_id: `rpt_${seq}`,
    subject: 'EdgeCloud DB',
    category: 'cloud-saas',
    title: '免费版升级 Pro 后取消订阅仍持续按内部备份流量扣费',
    summary:
      '关闭全部计算实例并取消 Pro 订阅 14 天后，账单仍产生按跨区快照同步计费的隐性扣款，控制台无一键关闭入口。',
    body_md: `## 事件经过

12 月 10 日将测试项目从 Pro 降回 Free 并删除所有主库节点，但月底仍收到 \$38.40 账单，明细显示为 \`Cross-Region Cold Snapshot Retention\`。

目前需要工单联系人工客服才能彻底清理孤儿快照。提醒使用该服务的开发者务必在账单页二次核查快照保留策略。`,
    evidence: [
      {
        label: '脱敏账单 PDF 文件哈希',
        filename: 'edgecloud-invoice-redacted.pdf',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      },
    ],
  }))
  await ledger.append(k8s, 'vote.cast', () => ({
    report_id: 'rpt_15',
    stance: 'credible',
    reason: '上个月也踩过同一个快照孤儿计费坑，发工单才退了款。',
    attestation_refs: [],
  }))

  const exported = ledger.exportLedger()
  const verified = await verifyLedgerChain(exported.genesis, exported.entries, exported.head)
  console.log(
    `[seed] Seeded ${exported.entries.length} events across ${Object.keys(ledger.getState().reportsById).length} reports. Verification: ${verified.status}`,
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

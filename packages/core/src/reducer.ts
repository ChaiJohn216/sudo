import { computeConfidence } from './confidence.js'
import {
  REDACTED_PLACEHOLDER,
  getEntryEffectiveHash,
  isRedactedStub,
  type AddendumRecord,
  type DisputeReasonCode,
  type DisputeState,
  type DisputeStatus,
  type DisputeVoteRecord,
  type GenesisBlock,
  type IdentityAttestation,
  type LedgerEntry,
  type LedgerState,
  type ReportState,
  type TombstoneInfo,
  type VoteRecord,
} from './types.js'
import { UniformWeightPolicy, type WeightPolicy } from './weights.js'

const MS_PER_DAY = 24 * 60 * 60 * 1000

function computeDisputeStatus(
  sustainWeight: number,
  rejectWeight: number,
  gov: GenesisBlock['default_governance'],
): DisputeStatus {
  const totalWeight = sustainWeight + rejectWeight
  if (totalWeight < gov.dispute_min_weight) return 'active'
  const sustainRatio = sustainWeight / totalWeight
  const rejectRatio = rejectWeight / totalWeight
  if (sustainRatio >= gov.dispute_sustain_ratio) return 'sustained'
  if (rejectRatio > gov.dispute_reject_majority) return 'rejected'
  return 'active'
}

export function reduceLedger(
  genesis: GenesisBlock,
  entries: LedgerEntry[],
  options: {
    weightPolicy?: WeightPolicy
    asOf?: string
    verifiedTombstoneSeqs?: ReadonlySet<number>
  } = {},
): LedgerState {
  const policy = options.weightPolicy ?? UniformWeightPolicy
  const gov = genesis.default_governance
  const reportsById: Record<string, ReportState> = {}
  const reportOrder: string[] = []
  const disputesById: Record<string, DisputeState> = {}
  const attestationsByUser: Record<number, IdentityAttestation[]> = {}
  const tombstonesByTargetSeq: Record<number, TombstoneInfo> = {}

  const authorizedMaintainerIds = new Set(genesis.compliance_maintainers.map((m) => m.github_id))

  // Collect ONLY authorized (and when provided, cryptographically verified) compliance tombstones
  for (const entry of entries) {
    if (!isRedactedStub(entry) && entry.type === 'compliance.tombstone') {
      const isTrusted = options.verifiedTombstoneSeqs
        ? options.verifiedTombstoneSeqs.has(entry.seq)
        : authorizedMaintainerIds.has(entry.actor.github_id)
      if (isTrusted) {
        tombstonesByTargetSeq[entry.payload.target_seq] = {
          tombstone_seq: entry.seq,
          reason_code: entry.payload.reason_code,
          public_note: entry.payload.public_note,
          redacted_fields: [...entry.payload.redacted_fields],
          timestamp: entry.timestamp,
          maintainer: entry.actor,
        }
      }
    }
  }

  // Collect identity attestations
  for (const entry of entries) {
    if (entry.type === 'identity.attested' && !isRedactedStub(entry)) {
      const uid = entry.actor.github_id
      if (!attestationsByUser[uid]) attestationsByUser[uid] = []
      attestationsByUser[uid].push({
        seq: entry.seq,
        event_hash: entry.event_hash,
        timestamp: entry.timestamp,
        actor_github_id: uid,
        provider: entry.payload.provider,
        tier: entry.payload.tier,
        proof_commitment: entry.payload.proof_commitment,
        expires_at: entry.payload.expires_at,
      })
    }
  }

  // Main chronological reduction
  for (const entry of entries) {
    const hash = getEntryEffectiveHash(entry)
    const tombstone = tombstonesByTargetSeq[entry.seq]
    const redacted = Boolean(tombstone)

    switch (entry.type) {
      case 'report.created': {
        const p = entry.payload
        const rpt: ReportState = {
          report_id: p.report_id,
          seq: entry.seq,
          event_hash: hash,
          timestamp: entry.timestamp,
          author: entry.actor,
          subject:
            redacted && tombstone?.redacted_fields.includes('subject')
              ? REDACTED_PLACEHOLDER
              : p.subject,
          category: p.category,
          title:
            redacted && tombstone?.redacted_fields.includes('title')
              ? REDACTED_PLACEHOLDER
              : p.title,
          summary:
            redacted && tombstone?.redacted_fields.includes('summary')
              ? REDACTED_PLACEHOLDER
              : p.summary,
          body_md:
            redacted && tombstone?.redacted_fields.includes('body_md')
              ? REDACTED_PLACEHOLDER
              : p.body_md,
          evidence:
            redacted && tombstone?.redacted_fields.includes('evidence') ? [] : p.evidence,
          status: redacted ? 'redacted' : 'unverified',
          confidence: computeConfidence(
            { credibleWeight: 0, uncertainWeight: 0, disputedWeight: 0 },
            gov,
          ),
          votesByUser: {},
          voteHistory: [],
          addenda: [],
          disputeIds: [],
          activeDisputeCount: 0,
          tombstone,
          updatedAt: entry.timestamp,
        }
        reportsById[p.report_id] = rpt
        reportOrder.push(p.report_id)
        break
      }

      case 'report.addendum': {
        const p = entry.payload
        const rpt = reportsById[p.report_id]
        if (!rpt) break
        if (rpt.tombstone && entry.seq > rpt.tombstone.tombstone_seq) break
        const rec: AddendumRecord = {
          seq: entry.seq,
          event_hash: hash,
          timestamp: entry.timestamp,
          actor: entry.actor,
          kind: p.kind,
          body_md: redacted ? REDACTED_PLACEHOLDER : p.body_md,
          evidence: redacted ? [] : p.evidence,
          redacted,
          tombstoneNote: tombstone?.public_note,
        }
        rpt.addenda.push(rec)
        rpt.updatedAt = entry.timestamp
        break
      }

      case 'vote.cast': {
        const p = entry.payload
        const rpt = reportsById[p.report_id]
        if (!rpt) break
        if (rpt.tombstone && entry.seq > rpt.tombstone.tombstone_seq) break
        const userAttestations = attestationsByUser[entry.actor.github_id] ?? []
        const { weight, breakdown } = policy.computeWeight({
          actor: entry.actor,
          attestations: userAttestations,
          reportId: p.report_id,
          voteTimestamp: entry.timestamp,
        })
        const vote: VoteRecord = {
          seq: entry.seq,
          event_hash: hash,
          timestamp: entry.timestamp,
          actor: entry.actor,
          stance: p.stance,
          reason: redacted ? REDACTED_PLACEHOLDER : p.reason,
          attestation_refs: p.attestation_refs,
          weight,
          weightBreakdown: breakdown,
          redacted,
        }
        rpt.voteHistory.push(vote)
        rpt.votesByUser[entry.actor.github_id] = vote
        rpt.updatedAt = entry.timestamp
        break
      }

      case 'dispute.opened': {
        const p = entry.payload
        const rpt = reportsById[p.report_id]
        if (!rpt) break
        if (rpt.tombstone && entry.seq > rpt.tombstone.tombstone_seq) break
        const dispute: DisputeState = {
          dispute_id: p.dispute_id,
          report_id: p.report_id,
          seq: entry.seq,
          event_hash: hash,
          timestamp: entry.timestamp,
          openedBy: entry.actor,
          reason_code: p.reason_code,
          detail: redacted ? REDACTED_PLACEHOLDER : p.detail,
          redacted,
          votesByUser: {},
          voteHistory: [],
          sustainWeight: 0,
          rejectWeight: 0,
          totalWeight: 0,
          sustainRatio: 0,
          rejectRatio: 0,
          status: 'active',
        }
        disputesById[p.dispute_id] = dispute
        rpt.disputeIds.push(p.dispute_id)
        rpt.updatedAt = entry.timestamp
        break
      }

      case 'dispute.voted': {
        const p = entry.payload
        const dispute = disputesById[p.dispute_id]
        if (!dispute) break
        const rpt = reportsById[dispute.report_id]
        if (rpt?.tombstone && entry.seq > rpt.tombstone.tombstone_seq) break
        const userAttestations = attestationsByUser[entry.actor.github_id] ?? []
        const { weight } = policy.computeWeight({
          actor: entry.actor,
          attestations: userAttestations,
          reportId: dispute.report_id,
          voteTimestamp: entry.timestamp,
        })
        const dv: DisputeVoteRecord = {
          seq: entry.seq,
          event_hash: hash,
          timestamp: entry.timestamp,
          actor: entry.actor,
          decision: p.decision,
          reason: redacted ? REDACTED_PLACEHOLDER : p.reason,
          weight,
          redacted,
        }
        dispute.voteHistory.push(dv)
        dispute.votesByUser[entry.actor.github_id] = dv
        if (rpt) rpt.updatedAt = entry.timestamp
        break
      }

      default:
        break
    }
  }

  // Recompute dynamic reversible dispute states by replaying voteHistory chronologically
  // so rejectedAt records the exact transition into 'rejected' (never extended by subsequent votes)
  for (const dispute of Object.values(disputesById)) {
    const runningByUser = new Map<number, DisputeVoteRecord>()
    let prevStatus: DisputeStatus = 'active'
    let rejectedAt: string | undefined

    for (const v of dispute.voteHistory) {
      runningByUser.set(v.actor.github_id, v)
      let sw = 0
      let rw = 0
      for (const cur of runningByUser.values()) {
        if (cur.decision === 'sustain') sw += cur.weight
        else if (cur.decision === 'reject') rw += cur.weight
      }
      const nextStatus = computeDisputeStatus(sw, rw, gov)
      if (prevStatus !== 'rejected' && nextStatus === 'rejected') {
        rejectedAt = v.timestamp
      } else if (nextStatus !== 'rejected') {
        rejectedAt = undefined
      }
      prevStatus = nextStatus
    }

    let sustainWeight = 0
    let rejectWeight = 0
    for (const v of Object.values(dispute.votesByUser)) {
      if (v.decision === 'sustain') sustainWeight += v.weight
      else if (v.decision === 'reject') rejectWeight += v.weight
    }
    const totalWeight = sustainWeight + rejectWeight
    const sustainRatio = totalWeight > 0 ? sustainWeight / totalWeight : 0
    const rejectRatio = totalWeight > 0 ? rejectWeight / totalWeight : 0
    const finalStatus = computeDisputeStatus(sustainWeight, rejectWeight, gov)

    dispute.sustainWeight = Number(sustainWeight.toFixed(4))
    dispute.rejectWeight = Number(rejectWeight.toFixed(4))
    dispute.totalWeight = Number(totalWeight.toFixed(4))
    dispute.sustainRatio = Number(sustainRatio.toFixed(4))
    dispute.rejectRatio = Number(rejectRatio.toFixed(4))
    dispute.status = finalStatus
    dispute.rejectedAt = finalStatus === 'rejected' ? rejectedAt : undefined
  }

  // Recompute report confidence & final status
  for (const rpt of Object.values(reportsById)) {
    let credibleWeight = 0
    let uncertainWeight = 0
    let disputedWeight = 0
    for (const v of Object.values(rpt.votesByUser)) {
      if (v.stance === 'credible') credibleWeight += v.weight
      else if (v.stance === 'uncertain') uncertainWeight += v.weight
      else if (v.stance === 'disputed') disputedWeight += v.weight
    }
    rpt.confidence = computeConfidence({ credibleWeight, uncertainWeight, disputedWeight }, gov)

    let collapsedBy: string | undefined
    let activeDisputeCount = 0
    for (const dId of rpt.disputeIds) {
      const d = disputesById[dId]
      if (!d) continue
      if (d.status === 'active') activeDisputeCount++
      if (d.status === 'sustained' && !collapsedBy) collapsedBy = dId
    }
    rpt.activeDisputeCount = activeDisputeCount
    rpt.collapsedByDisputeId = collapsedBy

    if (rpt.tombstone || rpt.status === 'redacted') {
      rpt.status = 'redacted'
    } else if (collapsedBy) {
      rpt.status = 'collapsed'
    } else {
      rpt.status = rpt.confidence.status
    }
  }

  const lastEntry = entries[entries.length - 1]
  return {
    genesis,
    weightPolicyId: policy.id,
    weightPolicyLabel: policy.label,
    latestSeq: entries.length,
    latestHash: lastEntry ? getEntryEffectiveHash(lastEntry) : null,
    reportsById,
    reportOrder,
    disputesById,
    attestationsByUser,
    tombstonesByTargetSeq,
  }
}

export function canOpenDispute(
  state: LedgerState,
  reportId: string,
  reasonCode: DisputeReasonCode,
  asOfIso: string,
): { allowed: boolean; reason?: string; cooldownEndsAt?: string } {
  const report = state.reportsById[reportId]
  if (!report) {
    return { allowed: false, reason: '目标报告不存在' }
  }
  if (report.status === 'redacted') {
    return { allowed: false, reason: '该报告已完成合规脱敏并锁定，无法发起新合议' }
  }

  const cooldownMs = state.genesis.default_governance.dispute_rejected_cooldown_days * MS_PER_DAY
  const asOfMs = Date.parse(asOfIso)
  if (Number.isNaN(asOfMs)) {
    return { allowed: false, reason: '无效的时间基准' }
  }

  for (const dId of report.disputeIds) {
    const d = state.disputesById[dId]
    if (!d || d.reason_code !== reasonCode) continue
    if (d.status === 'active' || d.status === 'sustained') {
      return {
        allowed: false,
        reason: '该报告已存在同类别进行中或已生效的社区合议，请直接参与现有合议投票',
      }
    }
    if (d.status === 'rejected' && d.rejectedAt) {
      const rejectedMs = Date.parse(d.rejectedAt)
      if (Number.isNaN(rejectedMs)) continue
      const endsAtMs = rejectedMs + cooldownMs
      if (asOfMs < endsAtMs) {
        return {
          allowed: false,
          reason: `同类别合议已被社区多数驳回，${state.genesis.default_governance.dispute_rejected_cooldown_days} 天冷却期内不可重复发起`,
          cooldownEndsAt: new Date(endsAtMs).toISOString(),
        }
      }
    }
  }

  return { allowed: true }
}

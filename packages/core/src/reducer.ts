import { computeConfidence } from './confidence.js'
import {
  REDACTED_PLACEHOLDER,
  getEntryEffectiveHash,
  isRedactedStub,
  type AddendumRecord,
  type AnnotationState,
  type ArticleState,
  type DisputeReasonCode,
  type DisputeState,
  type DisputeStatus,
  type DisputeVoteRecord,
  type GenesisBlock,
  type IdentityAttestation,
  type IssueCommentState,
  type IssueState,
  type LedgerEntry,
  type LedgerState,
  type MergeRequestCommentState,
  type MergeRequestState,
  type ReactionEmoji,
  type ReactionSummary,
  type ReplyState,
  type ReportState,
  type RevisionRecord,
  type SentenceAggregate,
  type StickerSeed,
  type TombstoneInfo,
  type VoteRecord,
} from './types.js'
import { UniformWeightPolicy, type WeightPolicy } from './weights.js'

const MS_PER_DAY = 24 * 60 * 60 * 1000

function round4(n: number): number {
  const r = Number(n.toFixed(4))
  return r === 0 ? 0 : r
}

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

  const articlesById: Record<string, ArticleState> = {}
  const articleOrder: string[] = []
  const annotationsById: Record<string, AnnotationState> = {}
  const repliesById: Record<string, ReplyState> = {}
  const issuesById: Record<string, IssueState> = {}
  const issueCommentsById: Record<string, IssueCommentState> = {}
  const mergeRequestsById: Record<string, MergeRequestState> = {}
  const mrCommentsById: Record<string, MergeRequestCommentState> = {}
  const sentenceAggregates: Record<string, Record<string, SentenceAggregate>> = {}

  const starsByArticle = new Map<string, Set<number>>()
  const reactionsByTarget = new Map<string, Map<ReactionEmoji, Map<number, StickerSeed>>>()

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

      case 'article.created': {
        const p = entry.payload
        const title =
          redacted && tombstone?.redacted_fields.includes('title')
            ? REDACTED_PLACEHOLDER
            : p.title
        const summary =
          redacted && tombstone?.redacted_fields.includes('summary')
            ? REDACTED_PLACEHOLDER
            : p.summary
        const body_md =
          redacted && tombstone?.redacted_fields.includes('body_md')
            ? REDACTED_PLACEHOLDER
            : p.body_md
        const tags =
          redacted && tombstone?.redacted_fields.includes('tags') ? [] : [...p.tags]

        const initialRevision: RevisionRecord = {
          seq: entry.seq,
          event_hash: hash,
          timestamp: entry.timestamp,
          title,
          summary,
          body_md,
          message: '初始发布',
          redacted: redacted || undefined,
          tombstoneNote: tombstone?.public_note,
        }

        const article: ArticleState = {
          article_id: p.article_id,
          seq: entry.seq,
          event_hash: hash,
          author: entry.actor,
          title,
          summary,
          tags,
          cover: p.cover ? { ...p.cover } : undefined,
          forked_from: p.forked_from ? { ...p.forked_from } : undefined,
          revisions: [initialRevision],
          latest_revision_seq: entry.seq,
          star_count: 0,
          starredBy: [],
          votesByUser: {},
          vote_up_weight: 0,
          vote_down_weight: 0,
          vote_up_count: 0,
          vote_down_count: 0,
          vote_score: 0,
          fork_ids: [],
          issue_ids: [],
          mr_ids: [],
          annotation_ids: [],
          annotation_count: 0,
          reply_count: 0,
          created_at: entry.timestamp,
          updated_at: entry.timestamp,
          status: redacted ? 'redacted' : 'active',
          tombstone,
        }
        articlesById[p.article_id] = article
        articleOrder.push(p.article_id)
        sentenceAggregates[p.article_id] = {}
        starsByArticle.set(p.article_id, new Set())

        if (p.forked_from) {
          const sourceArticle = articlesById[p.forked_from.article_id]
          if (sourceArticle) {
            sourceArticle.fork_ids.push(p.article_id)
          }
        }
        break
      }

      case 'article.revised': {
        const p = entry.payload
        const article = articlesById[p.article_id]
        if (!article) break
        if (entry.actor.github_id !== article.author.github_id) break
        if (article.tombstone && entry.seq > article.tombstone.tombstone_seq) break

        const nextTitle =
          p.title !== undefined
            ? redacted && tombstone?.redacted_fields.includes('title')
              ? REDACTED_PLACEHOLDER
              : p.title
            : article.title
        const nextSummary =
          p.summary !== undefined
            ? redacted && tombstone?.redacted_fields.includes('summary')
              ? REDACTED_PLACEHOLDER
              : p.summary
            : article.summary
        const nextBody =
          redacted && tombstone?.redacted_fields.includes('body_md')
            ? REDACTED_PLACEHOLDER
            : p.body_md
        const nextMessage =
          redacted && tombstone?.redacted_fields.includes('message')
            ? REDACTED_PLACEHOLDER
            : p.message

        const carryovers =
          p.sentence_carryovers && p.sentence_carryovers.length > 0 && !redacted
            ? p.sentence_carryovers.map((c) => ({ ...c }))
            : undefined

        article.revisions.push({
          seq: entry.seq,
          event_hash: hash,
          timestamp: entry.timestamp,
          title: nextTitle,
          summary: nextSummary,
          body_md: nextBody,
          message: nextMessage,
          ...(carryovers ? { sentence_carryovers: carryovers } : {}),
          redacted: redacted || undefined,
          tombstoneNote: tombstone?.public_note,
        })
        article.title = nextTitle
        article.summary = nextSummary
        article.latest_revision_seq = entry.seq
        article.updated_at = entry.timestamp
        break
      }

      case 'article.starred': {
        const p = entry.payload
        const article = articlesById[p.article_id]
        if (!article) break
        if (article.tombstone && entry.seq > article.tombstone.tombstone_seq) break

        let starSet = starsByArticle.get(p.article_id)
        if (!starSet) {
          starSet = new Set()
          starsByArticle.set(p.article_id, starSet)
        }
        if (p.starred) {
          starSet.add(entry.actor.github_id)
        } else {
          starSet.delete(entry.actor.github_id)
        }
        article.starredBy = Array.from(starSet)
        article.star_count = starSet.size
        break
      }

      case 'article.voted': {
        const p = entry.payload
        const article = articlesById[p.article_id]
        if (!article) break
        if (article.tombstone && entry.seq > article.tombstone.tombstone_seq) break
        if (article.status === 'redacted' && !article.tombstone) break
        if (entry.actor.github_id === article.author.github_id) break

        const uid = entry.actor.github_id
        if (p.stance === 'none') {
          delete article.votesByUser[uid]
        } else {
          const userAttestations = attestationsByUser[uid] ?? []
          const { weight, breakdown } = policy.computeWeight({
            actor: entry.actor,
            attestations: userAttestations,
            targetId: p.article_id,
            voteTimestamp: entry.timestamp,
          })
          article.votesByUser[uid] = {
            seq: entry.seq,
            event_hash: hash,
            timestamp: entry.timestamp,
            actor_github_id: uid,
            stance: p.stance,
            weight,
            weightBreakdown: breakdown,
          }
        }

        let upWeight = 0
        let downWeight = 0
        let upCount = 0
        let downCount = 0
        for (const v of Object.values(article.votesByUser)) {
          if (v.stance === 'up') {
            upWeight += v.weight
            upCount++
          } else if (v.stance === 'down') {
            downWeight += v.weight
            downCount++
          }
        }
        article.vote_up_weight = round4(upWeight)
        article.vote_down_weight = round4(downWeight)
        article.vote_up_count = upCount
        article.vote_down_count = downCount
        article.vote_score = round4(upWeight - downWeight)
        break
      }

      case 'issue.opened': {
        const p = entry.payload
        const article = articlesById[p.article_id]
        if (!article) break
        if (article.tombstone && entry.seq > article.tombstone.tombstone_seq) break

        const title =
          redacted && tombstone?.redacted_fields.includes('title')
            ? REDACTED_PLACEHOLDER
            : p.title
        const body_md =
          redacted && tombstone?.redacted_fields.includes('body_md')
            ? REDACTED_PLACEHOLDER
            : p.body_md

        const issue: IssueState = {
          issue_id: p.issue_id,
          article_id: p.article_id,
          kind: p.kind,
          title,
          body_md,
          author: entry.actor,
          timestamp: entry.timestamp,
          seq: entry.seq,
          event_hash: hash,
          state: 'open',
          comments: [],
          reactions: {},
          updated_at: entry.timestamp,
          redacted: redacted || undefined,
          tombstoneNote: tombstone?.public_note,
        }
        issuesById[p.issue_id] = issue
        article.issue_ids.push(p.issue_id)
        break
      }

      case 'issue.commented': {
        const p = entry.payload
        const issue = issuesById[p.issue_id]
        if (!issue) break
        const article = articlesById[issue.article_id]
        if (article?.tombstone && entry.seq > article.tombstone.tombstone_seq) break

        const body_md =
          redacted && tombstone?.redacted_fields.includes('body_md')
            ? REDACTED_PLACEHOLDER
            : p.body_md

        const comment: IssueCommentState = {
          comment_id: p.comment_id,
          issue_id: p.issue_id,
          body_md,
          author: entry.actor,
          timestamp: entry.timestamp,
          seq: entry.seq,
          event_hash: hash,
          reactions: {},
          redacted: redacted || undefined,
          tombstoneNote: tombstone?.public_note,
        }
        issue.comments.push(comment)
        issueCommentsById[p.comment_id] = comment
        issue.updated_at = entry.timestamp
        break
      }

      case 'issue.state_changed': {
        const p = entry.payload
        const issue = issuesById[p.issue_id]
        if (!issue) break
        const article = articlesById[issue.article_id]
        if (article?.tombstone && entry.seq > article.tombstone.tombstone_seq) break
        const uid = entry.actor.github_id
        if (uid !== issue.author.github_id && uid !== article?.author.github_id) break

        issue.state = p.state
        issue.updated_at = entry.timestamp
        break
      }

      case 'sentence.annotated': {
        const p = entry.payload
        const article = articlesById[p.article_id]
        if (!article) break
        if (article.tombstone && entry.seq > article.tombstone.tombstone_seq) break
        if (!article.revisions.some((r) => r.seq === p.revision_seq)) break

        const sentence_text =
          redacted && tombstone?.redacted_fields.includes('sentence_text')
            ? REDACTED_PLACEHOLDER
            : p.sentence_text
        const reason =
          p.reason !== undefined
            ? redacted && tombstone?.redacted_fields.includes('reason')
              ? REDACTED_PLACEHOLDER
              : p.reason
            : undefined

        const uid = entry.actor.github_id
        const userAttestations = attestationsByUser[uid] ?? []
        const { weight } = policy.computeWeight({
          actor: entry.actor,
          attestations: userAttestations,
          targetId: p.article_id,
          voteTimestamp: entry.timestamp,
        })

        const ann: AnnotationState = {
          annotation_id: p.annotation_id,
          article_id: p.article_id,
          revision_seq: p.revision_seq,
          sentence_index: p.sentence_index,
          sentence_hash: p.sentence_hash,
          sentence_text,
          stance: p.stance,
          reason,
          author: entry.actor,
          timestamp: entry.timestamp,
          seq: entry.seq,
          event_hash: hash,
          weight,
          reply_ids: [],
          reactions: {},
          redacted: redacted || undefined,
          tombstoneNote: tombstone?.public_note,
        }
        annotationsById[p.annotation_id] = ann
        article.annotation_ids.push(p.annotation_id)
        article.annotation_count++

        let byHash = sentenceAggregates[p.article_id]
        if (!byHash) {
          byHash = {}
          sentenceAggregates[p.article_id] = byHash
        }
        let agg = byHash[p.sentence_hash]
        if (!agg) {
          agg = {
            article_id: p.article_id,
            sentence_hash: p.sentence_hash,
            agree: 0,
            argue: 0,
            agreeWeight: 0,
            argueWeight: 0,
            agreeRatio: null,
            annotation_count: 0,
            comment_count: 0,
            annotation_ids: [],
          }
          byHash[p.sentence_hash] = agg
        }
        if (p.stance === 'agree') {
          agg.agree++
          agg.agreeWeight = round4(agg.agreeWeight + weight)
        } else if (p.stance === 'argue') {
          agg.argue++
          agg.argueWeight = round4(agg.argueWeight + weight)
        }
        agg.annotation_count++
        agg.comment_count++
        agg.annotation_ids.push(p.annotation_id)
        const totalWeight = agg.agreeWeight + agg.argueWeight
        agg.agreeRatio = totalWeight > 0 ? round4(agg.agreeWeight / totalWeight) : null
        break
      }

      case 'comment.replied': {
        const p = entry.payload
        const ann = annotationsById[p.annotation_id]
        if (!ann) break
        const article = articlesById[ann.article_id]
        if (!article) break
        if (article.tombstone && entry.seq > article.tombstone.tombstone_seq) break

        if (p.reply_to_id !== undefined) {
          const parentReply = repliesById[p.reply_to_id]
          if (!parentReply || parentReply.annotation_id !== p.annotation_id) break
        }

        const body_md =
          redacted && tombstone?.redacted_fields.includes('body_md')
            ? REDACTED_PLACEHOLDER
            : p.body_md

        const reply: ReplyState = {
          reply_id: p.reply_id,
          annotation_id: p.annotation_id,
          reply_to_id: p.reply_to_id,
          body_md,
          article_id: ann.article_id,
          author: entry.actor,
          timestamp: entry.timestamp,
          seq: entry.seq,
          event_hash: hash,
          reactions: {},
          redacted: redacted || undefined,
          tombstoneNote: tombstone?.public_note,
        }
        repliesById[p.reply_id] = reply
        ann.reply_ids.push(p.reply_id)
        article.reply_count++

        const agg = sentenceAggregates[ann.article_id]?.[ann.sentence_hash]
        if (agg) {
          agg.comment_count++
        }
        break
      }

      case 'mr.opened': {
        const p = entry.payload
        const article = articlesById[p.article_id]
        if (!article) break
        if (article.tombstone && entry.seq > article.tombstone.tombstone_seq) break
        if (!article.revisions.some((r) => r.seq === p.base_revision_seq)) break

        const title =
          redacted && tombstone?.redacted_fields.includes('title')
            ? REDACTED_PLACEHOLDER
            : p.title
        const description =
          redacted && tombstone?.redacted_fields.includes('description')
            ? REDACTED_PLACEHOLDER
            : p.description
        const proposed_title =
          p.proposed_title !== undefined
            ? redacted && tombstone?.redacted_fields.includes('proposed_title')
              ? REDACTED_PLACEHOLDER
              : p.proposed_title
            : undefined
        const proposed_summary =
          p.proposed_summary !== undefined
            ? redacted && tombstone?.redacted_fields.includes('proposed_summary')
              ? REDACTED_PLACEHOLDER
              : p.proposed_summary
            : undefined
        const proposed_body_md =
          redacted && tombstone?.redacted_fields.includes('proposed_body_md')
            ? REDACTED_PLACEHOLDER
            : p.proposed_body_md

        const mr: MergeRequestState = {
          mr_id: p.mr_id,
          article_id: p.article_id,
          base_revision_seq: p.base_revision_seq,
          ...(p.source_fork_id ? { source_fork_id: p.source_fork_id } : {}),
          title,
          description,
          ...(proposed_title !== undefined ? { proposed_title } : {}),
          ...(proposed_summary !== undefined ? { proposed_summary } : {}),
          proposed_body_md,
          ...(p.sentence_carryovers && p.sentence_carryovers.length > 0 && !redacted
            ? { sentence_carryovers: p.sentence_carryovers.map((c) => ({ ...c })) }
            : {}),
          author: entry.actor,
          timestamp: entry.timestamp,
          seq: entry.seq,
          event_hash: hash,
          status: 'open',
          comments: [],
          reactions: {},
          updated_at: entry.timestamp,
          redacted: redacted || undefined,
          tombstoneNote: tombstone?.public_note,
        }
        mergeRequestsById[p.mr_id] = mr
        article.mr_ids.push(p.mr_id)
        break
      }

      case 'mr.commented': {
        const p = entry.payload
        const mr = mergeRequestsById[p.mr_id]
        if (!mr) break
        const article = articlesById[mr.article_id]
        if (article?.tombstone && entry.seq > article.tombstone.tombstone_seq) break

        const body_md =
          redacted && tombstone?.redacted_fields.includes('body_md')
            ? REDACTED_PLACEHOLDER
            : p.body_md

        const comment: MergeRequestCommentState = {
          comment_id: p.comment_id,
          mr_id: p.mr_id,
          body_md,
          author: entry.actor,
          timestamp: entry.timestamp,
          seq: entry.seq,
          event_hash: hash,
          reactions: {},
          redacted: redacted || undefined,
          tombstoneNote: tombstone?.public_note,
        }
        mr.comments.push(comment)
        mrCommentsById[p.comment_id] = comment
        mr.updated_at = entry.timestamp
        break
      }

      case 'mr.merged': {
        const p = entry.payload
        const mr = mergeRequestsById[p.mr_id]
        if (!mr || mr.status !== 'open') break
        const article = articlesById[mr.article_id]
        if (!article || article.article_id !== p.article_id) break
        if (entry.actor.github_id !== article.author.github_id) break
        if (article.tombstone && entry.seq > article.tombstone.tombstone_seq) break

        const nextTitle =
          p.merged_title !== undefined
            ? redacted && tombstone?.redacted_fields.includes('merged_title')
              ? REDACTED_PLACEHOLDER
              : p.merged_title
            : article.title
        const nextSummary =
          p.merged_summary !== undefined
            ? redacted && tombstone?.redacted_fields.includes('merged_summary')
              ? REDACTED_PLACEHOLDER
              : p.merged_summary
            : article.summary
        const nextBody =
          redacted && tombstone?.redacted_fields.includes('merged_body_md')
            ? REDACTED_PLACEHOLDER
            : p.merged_body_md
        const nextMessage =
          redacted && tombstone?.redacted_fields.includes('merge_message')
            ? REDACTED_PLACEHOLDER
            : p.merge_message
        const carryovers =
          p.sentence_carryovers && p.sentence_carryovers.length > 0 && !redacted
            ? p.sentence_carryovers.map((c) => ({ ...c }))
            : undefined

        article.revisions.push({
          seq: entry.seq,
          event_hash: hash,
          timestamp: entry.timestamp,
          title: nextTitle,
          summary: nextSummary,
          body_md: nextBody,
          message: nextMessage,
          ...(carryovers ? { sentence_carryovers: carryovers } : {}),
          merged_mr_id: mr.mr_id,
          contributor: mr.author,
          redacted: redacted || undefined,
          tombstoneNote: tombstone?.public_note,
        })
        article.title = nextTitle
        article.summary = nextSummary
        article.latest_revision_seq = entry.seq
        article.updated_at = entry.timestamp

        mr.status = 'merged'
        mr.merged_by = entry.actor
        mr.merged_at = entry.timestamp
        mr.merged_revision_seq = entry.seq
        mr.merge_message = nextMessage
        if (carryovers) mr.merged_carryovers = carryovers
        mr.updated_at = entry.timestamp
        break
      }

      case 'mr.state_changed': {
        const p = entry.payload
        const mr = mergeRequestsById[p.mr_id]
        if (!mr || mr.status === 'merged') break
        const article = articlesById[mr.article_id]
        if (article?.tombstone && entry.seq > article.tombstone.tombstone_seq) break
        const uid = entry.actor.github_id
        if (uid !== mr.author.github_id && uid !== article?.author.github_id) break

        mr.status = p.state
        mr.closed_by = p.state === 'closed' ? entry.actor : undefined
        mr.closed_note =
          p.note !== undefined
            ? redacted && tombstone?.redacted_fields.includes('note')
              ? REDACTED_PLACEHOLDER
              : p.note
            : undefined
        mr.updated_at = entry.timestamp
        break
      }

      case 'reaction.toggled': {
        const p = entry.payload
        let targetArticleId: string | undefined
        if (p.target_type === 'annotation') {
          targetArticleId = annotationsById[p.target_id]?.article_id
        } else if (p.target_type === 'reply') {
          targetArticleId = repliesById[p.target_id]?.article_id
        } else if (p.target_type === 'issue') {
          targetArticleId = issuesById[p.target_id]?.article_id
        } else if (p.target_type === 'issue_comment') {
          const ic = issueCommentsById[p.target_id]
          if (ic) targetArticleId = issuesById[ic.issue_id]?.article_id
        } else if (p.target_type === 'mr') {
          targetArticleId = mergeRequestsById[p.target_id]?.article_id
        } else if (p.target_type === 'mr_comment') {
          const mc = mrCommentsById[p.target_id]
          if (mc) targetArticleId = mergeRequestsById[mc.mr_id]?.article_id
        }
        if (!targetArticleId) break
        const targetArticle = articlesById[targetArticleId]
        if (targetArticle?.tombstone && entry.seq > targetArticle.tombstone.tombstone_seq) break

        const targetKey = `${p.target_type}:${p.target_id}`
        let byEmoji = reactionsByTarget.get(targetKey)
        if (!byEmoji) {
          byEmoji = new Map()
          reactionsByTarget.set(targetKey, byEmoji)
        }
        let byUser = byEmoji.get(p.emoji)
        if (!byUser) {
          byUser = new Map()
          byEmoji.set(p.emoji, byUser)
        }
        const uid = entry.actor.github_id
        if (p.active) {
          byUser.delete(uid)
          byUser.set(uid, {
            emoji: p.emoji,
            seedHex: hash,
            seq: entry.seq,
            user_id: uid,
          })
        } else {
          byUser.delete(uid)
        }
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

  // Materialize reaction summaries (last-write-wins per user+target+emoji, chronological sticker seeds)
  const materializeReactionSummary = (targetKey: string): ReactionSummary => {
    const byEmoji = reactionsByTarget.get(targetKey)
    if (!byEmoji) return {}
    const summary: ReactionSummary = {}
    for (const [emoji, byUser] of byEmoji.entries()) {
      if (byUser.size === 0) continue
      const stickers = Array.from(byUser.values()).sort((a, b) => a.seq - b.seq)
      summary[emoji] = {
        count: stickers.length,
        users: stickers.map((s) => s.user_id),
        stickers,
      }
    }
    return summary
  }

  for (const [id, ann] of Object.entries(annotationsById)) {
    ann.reactions = materializeReactionSummary(`annotation:${id}`)
  }
  for (const [id, reply] of Object.entries(repliesById)) {
    reply.reactions = materializeReactionSummary(`reply:${id}`)
  }
  for (const [id, issue] of Object.entries(issuesById)) {
    issue.reactions = materializeReactionSummary(`issue:${id}`)
  }
  for (const [id, comment] of Object.entries(issueCommentsById)) {
    comment.reactions = materializeReactionSummary(`issue_comment:${id}`)
  }
  for (const [id, mr] of Object.entries(mergeRequestsById)) {
    mr.reactions = materializeReactionSummary(`mr:${id}`)
  }
  for (const [id, comment] of Object.entries(mrCommentsById)) {
    comment.reactions = materializeReactionSummary(`mr_comment:${id}`)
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
    articlesById,
    articleOrder,
    annotationsById,
    repliesById,
    issuesById,
    issueCommentsById,
    mergeRequestsById,
    mrCommentsById,
    sentenceAggregates,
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

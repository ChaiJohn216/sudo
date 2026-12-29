export const EVENTS_PER_CHUNK = 500
export const EVENTS_PER_DIR = 1000
export const REDACTED_PLACEHOLDER = '[REDACTED_FOR_COMPLIANCE]'

export type ReportCategory =
  | 'ai-service'
  | 'open-source'
  | 'cloud-saas'
  | 'career'
  | 'security'
  | 'other'

export type VoteStance = 'credible' | 'uncertain' | 'disputed'

export type AddendumKind = 'author_update' | 'community_evidence' | 'counter_evidence'

export type DisputeReasonCode =
  | 'pii_doxxing'
  | 'fabricated_evidence'
  | 'spam_ad'
  | 'duplicate'
  | 'github_tos'

export type DisputeDecision = 'sustain' | 'reject'

export type AttestationProvider =
  | 'github_profile'
  | 'openai_codex'
  | 'google_gemini'
  | 'anthropic_claude'

export type TombstoneReasonCode =
  | 'legal_dmca'
  | 'pii_redaction'
  | 'github_tos_mandatory'

export interface GovernanceConfig {
  confidence_prior_m: number
  high_confidence_min_weight: number
  high_confidence_threshold: number
  low_confidence_threshold: number
  dispute_min_weight: number
  dispute_sustain_ratio: number
  dispute_reject_majority: number
  dispute_rejected_cooldown_days: number
  initial_weight_policy: string
}

export const DEFAULT_GOVERNANCE: GovernanceConfig = {
  confidence_prior_m: 3.0,
  high_confidence_min_weight: 3.0,
  high_confidence_threshold: 0.72,
  low_confidence_threshold: 0.38,
  dispute_min_weight: 5.0,
  dispute_sustain_ratio: 0.75,
  dispute_reject_majority: 0.5,
  dispute_rejected_cooldown_days: 30,
  initial_weight_policy: 'v1-uniform',
}

export interface ComplianceMaintainer {
  github_id: number
  github_login: string
  ed25519_public_key_hex: string
}

export interface GenesisBlock {
  protocol_version: 1
  chain_id: string
  repo_hint: string
  created_at: string
  default_governance: GovernanceConfig
  compliance_maintainers: ComplianceMaintainer[]
}

export interface HeadPointer {
  latest_seq: number
  latest_hash: string
  rolling_root: string
  chunks: string[]
  updated_at: string
}

export interface ActorSnapshot {
  github_id: number
  github_login: string
  avatar_url: string
  github_created_at: string
  github_public_repos: number
  github_followers: number
}

export interface EvidenceItem {
  label: string
  url?: string
  sha256?: string
  filename?: string
  note?: string
}

export interface ReportCreatedPayload {
  report_id: string
  subject: string
  category: ReportCategory
  title: string
  summary: string
  body_md: string
  evidence: EvidenceItem[]
}

export interface ReportAddendumPayload {
  report_id: string
  kind: AddendumKind
  body_md: string
  evidence: EvidenceItem[]
}

export interface VoteCastPayload {
  report_id: string
  stance: VoteStance
  reason?: string
  attestation_refs: string[]
}

export interface DisputeOpenedPayload {
  dispute_id: string
  report_id: string
  reason_code: DisputeReasonCode
  detail: string
}

export interface DisputeVotedPayload {
  dispute_id: string
  decision: DisputeDecision
  reason?: string
}

export interface IdentityAttestedPayload {
  provider: AttestationProvider
  tier: string
  proof_commitment: string
  expires_at: string
}

export const REDACTABLE_FIELDS_BY_TYPE: Record<LedgerEventType, readonly string[]> = {
  'report.created': ['subject', 'title', 'summary', 'body_md', 'evidence'],
  'report.addendum': ['body_md', 'evidence'],
  'vote.cast': ['reason'],
  'dispute.opened': ['detail'],
  'dispute.voted': ['reason'],
  'identity.attested': [],
  'compliance.tombstone': [],
}

export interface TombstoneSignable {
  target_seq: number
  original_event_hash: string
  stub_hash: string
  reason_code: TombstoneReasonCode
  public_note: string
  redacted_fields: string[]
}

export interface ComplianceTombstonePayload extends TombstoneSignable {
  maintainer_sig: string
}

export type EventPayloadMap = {
  'report.created': ReportCreatedPayload
  'report.addendum': ReportAddendumPayload
  'vote.cast': VoteCastPayload
  'dispute.opened': DisputeOpenedPayload
  'dispute.voted': DisputeVotedPayload
  'identity.attested': IdentityAttestedPayload
  'compliance.tombstone': ComplianceTombstonePayload
}

export type LedgerEventType = keyof EventPayloadMap

export interface LedgerEventEnvelope<T extends LedgerEventType = LedgerEventType> {
  v: 1
  seq: number
  prev_hash: string
  timestamp: string
  type: T
  actor: ActorSnapshot
  payload: EventPayloadMap[T]
  event_hash: string
}

export type LedgerEvent = {
  [K in LedgerEventType]: LedgerEventEnvelope<K>
}[LedgerEventType]

export interface RedactedEventStubEnvelope<T extends LedgerEventType = LedgerEventType> {
  v: 1
  seq: number
  prev_hash: string
  timestamp: string
  type: T
  actor: ActorSnapshot
  payload: EventPayloadMap[T]
  redacted: true
  original_event_hash: string
  tombstone_seq: number
  redacted_fields: string[]
}

export type RedactedEventStub = {
  [K in LedgerEventType]: RedactedEventStubEnvelope<K>
}[LedgerEventType]

export type LedgerEntry = LedgerEvent | RedactedEventStub

export function isRedactedStub(entry: LedgerEntry): entry is RedactedEventStub {
  return 'redacted' in entry && entry.redacted === true
}

export function getEntryEffectiveHash(entry: LedgerEntry): string {
  return isRedactedStub(entry) ? entry.original_event_hash : entry.event_hash
}

export function chunkIdForSeq(seq: number): string {
  const idx = Math.floor(Math.max(seq - 1, 0) / EVENTS_PER_CHUNK)
  return String(idx).padStart(4, '0')
}

export function chunkFilePath(chunkId: string): string {
  return `ledger/chunks/${chunkId}.ndjson`
}

export function eventFilePath(seq: number): string {
  const dir = String(Math.floor(Math.max(seq - 1, 0) / EVENTS_PER_DIR)).padStart(4, '0')
  const file = String(seq).padStart(8, '0')
  return `ledger/events/${dir}/${file}.json`
}

export type ReportStatus =
  | 'unverified'
  | 'high_confidence'
  | 'contested'
  | 'low_confidence'
  | 'collapsed'
  | 'redacted'

export interface VoteWeightTotals {
  credibleWeight: number
  uncertainWeight: number
  disputedWeight: number
}

export interface ConfidenceSummary extends VoteWeightTotals {
  totalWeight: number
  score: number
  rawSupportRatio: number | null
  status: Exclude<ReportStatus, 'collapsed' | 'redacted'>
  priorStrength: number
}

export interface VoteRecord {
  seq: number
  event_hash: string
  timestamp: string
  actor: ActorSnapshot
  stance: VoteStance
  reason?: string
  attestation_refs: string[]
  weight: number
  weightBreakdown: Record<string, number>
  redacted?: boolean
}

export interface AddendumRecord {
  seq: number
  event_hash: string
  timestamp: string
  actor: ActorSnapshot
  kind: AddendumKind
  body_md: string
  evidence: EvidenceItem[]
  redacted?: boolean
  tombstoneNote?: string
}

export type DisputeStatus = 'active' | 'sustained' | 'rejected'

export interface DisputeVoteRecord {
  seq: number
  event_hash: string
  timestamp: string
  actor: ActorSnapshot
  decision: DisputeDecision
  reason?: string
  weight: number
  redacted?: boolean
}

export interface DisputeState {
  dispute_id: string
  report_id: string
  seq: number
  event_hash: string
  timestamp: string
  openedBy: ActorSnapshot
  reason_code: DisputeReasonCode
  detail: string
  redacted?: boolean
  votesByUser: Record<number, DisputeVoteRecord>
  voteHistory: DisputeVoteRecord[]
  sustainWeight: number
  rejectWeight: number
  totalWeight: number
  sustainRatio: number
  rejectRatio: number
  status: DisputeStatus
  rejectedAt?: string
}

export interface IdentityAttestation {
  seq: number
  event_hash: string
  timestamp: string
  actor_github_id: number
  provider: AttestationProvider
  tier: string
  proof_commitment: string
  expires_at: string
}

export interface TombstoneInfo {
  tombstone_seq: number
  reason_code: TombstoneReasonCode
  public_note: string
  redacted_fields: string[]
  timestamp: string
  maintainer: ActorSnapshot
}

export interface ReportState {
  report_id: string
  seq: number
  event_hash: string
  timestamp: string
  author: ActorSnapshot
  subject: string
  category: ReportCategory
  title: string
  summary: string
  body_md: string
  evidence: EvidenceItem[]
  status: ReportStatus
  confidence: ConfidenceSummary
  votesByUser: Record<number, VoteRecord>
  voteHistory: VoteRecord[]
  addenda: AddendumRecord[]
  disputeIds: string[]
  activeDisputeCount: number
  collapsedByDisputeId?: string
  tombstone?: TombstoneInfo
  updatedAt: string
}

export interface LedgerState {
  genesis: GenesisBlock
  weightPolicyId: string
  weightPolicyLabel: string
  latestSeq: number
  latestHash: string | null
  reportsById: Record<string, ReportState>
  reportOrder: string[]
  disputesById: Record<string, DisputeState>
  attestationsByUser: Record<number, IdentityAttestation[]>
  tombstonesByTargetSeq: Record<number, TombstoneInfo>
}

export interface VerificationError {
  seq?: number
  code:
    | 'SEQ_DISCONTINUOUS'
    | 'PREV_HASH_MISMATCH'
    | 'HASH_MISMATCH'
    | 'INVALID_COMPLIANCE_TOMBSTONE'
    | 'UNAUTHORIZED_TOMBSTONE'
    | 'HEAD_MISMATCH'
  message: string
}

export interface ChainVerificationResult {
  status: 'VERIFIED' | 'VERIFIED_WITH_TOMBSTONES' | 'TAMPER_DETECTED'
  genesisHash: string
  latestSeq: number
  latestHash: string
  rollingRoot: string
  verifiedCount: number
  redactedSeqs: number[]
  verifiedTombstoneSeqs: number[]
  errors: VerificationError[]
}

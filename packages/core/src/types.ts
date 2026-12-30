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

export type CoverPalette =
  | 'aurora'
  | 'sunset'
  | 'mint'
  | 'grape'
  | 'ocean'
  | 'peach'
  | 'mono'
  | 'neon'

export const COVER_PALETTES = [
  'aurora',
  'sunset',
  'mint',
  'grape',
  'ocean',
  'peach',
  'mono',
  'neon',
] as const satisfies readonly CoverPalette[]

export type CoverLayout = 'title' | 'quote' | 'code'

export const COVER_LAYOUTS = ['title', 'quote', 'code'] as const satisfies readonly CoverLayout[]

export interface ArticleCover {
  palette: CoverPalette
  emoji?: string
  layout: CoverLayout
}

export interface ForkedFromRef {
  article_id: string
  revision_seq: number
}

export type IssueKind = 'issue' | 'discussion'

export type IssueOpenState = 'open' | 'closed'

export type AnnotationStance = 'agree' | 'argue'

export type ArticleVoteStance = 'up' | 'down' | 'none'

export type ReactionTargetType =
  | 'annotation'
  | 'reply'
  | 'issue'
  | 'issue_comment'
  | 'mr'
  | 'mr_comment'

export type ReactionEmoji =
  | '+1'
  | '-1'
  | 'laugh'
  | 'hooray'
  | 'confused'
  | 'heart'
  | 'rocket'
  | 'eyes'

export interface SentenceCarryover {
  from_sentence_hash: string
  to_sentence_hash: string
  from_sentence_text: string
  to_sentence_text: string
}

export type MergeRequestStatus = 'open' | 'merged' | 'closed'

export interface ArticleCreatedPayload {
  article_id: string
  title: string
  summary: string
  body_md: string
  tags: string[]
  cover?: ArticleCover
  forked_from?: ForkedFromRef
}

export interface ArticleRevisedPayload {
  article_id: string
  title?: string
  summary?: string
  body_md: string
  message: string
  sentence_carryovers?: SentenceCarryover[]
}

export interface MergeRequestOpenedPayload {
  mr_id: string
  article_id: string
  base_revision_seq: number
  source_fork_id?: string
  title: string
  description: string
  proposed_title?: string
  proposed_summary?: string
  proposed_body_md: string
  sentence_carryovers?: SentenceCarryover[]
}

export interface MergeRequestCommentedPayload {
  comment_id: string
  mr_id: string
  body_md: string
}

export interface MergeRequestMergedPayload {
  mr_id: string
  article_id: string
  merge_message: string
  merged_title?: string
  merged_summary?: string
  merged_body_md: string
  sentence_carryovers?: SentenceCarryover[]
}

export interface MergeRequestStateChangedPayload {
  mr_id: string
  state: 'open' | 'closed'
  note?: string
}

export interface ArticleStarredPayload {
  article_id: string
  starred: boolean
}

export interface ArticleVotedPayload {
  article_id: string
  stance: ArticleVoteStance
}

export interface IssueOpenedPayload {
  issue_id: string
  article_id: string
  kind: IssueKind
  title: string
  body_md: string
}

export interface IssueCommentedPayload {
  comment_id: string
  issue_id: string
  body_md: string
}

export interface IssueStateChangedPayload {
  issue_id: string
  state: IssueOpenState
}

export interface SentenceAnnotatedPayload {
  annotation_id: string
  article_id: string
  revision_seq: number
  sentence_index: number
  sentence_hash: string
  sentence_text: string
  stance: AnnotationStance
  reason?: string
}

export interface CommentRepliedPayload {
  reply_id: string
  annotation_id: string
  reply_to_id?: string
  body_md: string
}

export interface ReactionToggledPayload {
  target_type: ReactionTargetType
  target_id: string
  emoji: ReactionEmoji
  active: boolean
}

export const REDACTABLE_FIELDS_BY_TYPE: Record<LedgerEventType, readonly string[]> = {
  'report.created': ['subject', 'title', 'summary', 'body_md', 'evidence'],
  'report.addendum': ['body_md', 'evidence'],
  'vote.cast': ['reason'],
  'dispute.opened': ['detail'],
  'dispute.voted': ['reason'],
  'identity.attested': [],
  'compliance.tombstone': [],
  'article.created': ['title', 'summary', 'body_md', 'tags'],
  'article.revised': ['title', 'summary', 'body_md', 'message'],
  'article.starred': [],
  'article.voted': [],
  'issue.opened': ['title', 'body_md'],
  'issue.commented': ['body_md'],
  'issue.state_changed': [],
  'sentence.annotated': ['reason', 'sentence_text'],
  'comment.replied': ['body_md'],
  'reaction.toggled': [],
  'mr.opened': ['title', 'description', 'proposed_title', 'proposed_summary', 'proposed_body_md'],
  'mr.commented': ['body_md'],
  'mr.merged': ['merge_message', 'merged_title', 'merged_summary', 'merged_body_md'],
  'mr.state_changed': ['note'],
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
  'article.created': ArticleCreatedPayload
  'article.revised': ArticleRevisedPayload
  'article.starred': ArticleStarredPayload
  'article.voted': ArticleVotedPayload
  'issue.opened': IssueOpenedPayload
  'issue.commented': IssueCommentedPayload
  'issue.state_changed': IssueStateChangedPayload
  'sentence.annotated': SentenceAnnotatedPayload
  'comment.replied': CommentRepliedPayload
  'reaction.toggled': ReactionToggledPayload
  'mr.opened': MergeRequestOpenedPayload
  'mr.commented': MergeRequestCommentedPayload
  'mr.merged': MergeRequestMergedPayload
  'mr.state_changed': MergeRequestStateChangedPayload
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

export type ArticleStatus = 'active' | 'redacted'

export interface StickerSeed {
  emoji: ReactionEmoji
  seedHex: string
  seq: number
  user_id: number
}

export interface ReactionBucket {
  count: number
  users: number[]
  stickers: StickerSeed[]
}

export type ReactionSummary = Partial<Record<ReactionEmoji, ReactionBucket>>

export interface RevisionRecord {
  seq: number
  event_hash: string
  timestamp: string
  title: string
  summary: string
  body_md: string
  message: string
  sentence_carryovers?: SentenceCarryover[]
  merged_mr_id?: string
  contributor?: ActorSnapshot
  redacted?: boolean
  tombstoneNote?: string
}

export interface ArticleVoteRecord {
  seq: number
  event_hash: string
  timestamp: string
  actor_github_id: number
  stance: 'up' | 'down'
  weight: number
  weightBreakdown: Record<string, number>
}

export interface ArticleState {
  article_id: string
  seq: number
  event_hash: string
  author: ActorSnapshot
  title: string
  summary: string
  tags: string[]
  cover?: ArticleCover
  forked_from?: ForkedFromRef
  revisions: RevisionRecord[]
  latest_revision_seq: number
  star_count: number
  starredBy: number[]
  votesByUser: Record<number, ArticleVoteRecord>
  vote_up_weight: number
  vote_down_weight: number
  vote_up_count: number
  vote_down_count: number
  vote_score: number
  fork_ids: string[]
  issue_ids: string[]
  mr_ids: string[]
  annotation_ids: string[]
  annotation_count: number
  reply_count: number
  created_at: string
  updated_at: string
  status: ArticleStatus
  tombstone?: TombstoneInfo
}

export interface ArticleCardDto {
  article_id: string
  seq: number
  event_hash: string
  author: ActorSnapshot
  title: string
  summary: string
  tags: string[]
  cover?: ArticleCover
  forked_from?: ForkedFromRef
  latest_revision_seq: number
  revision_count: number
  star_count: number
  starredBy: number[]
  vote_up_weight: number
  vote_down_weight: number
  vote_up_count: number
  vote_down_count: number
  vote_score: number
  viewer_vote?: 'up' | 'down' | null
  fork_count: number
  issue_count: number
  discussion_count: number
  mr_count: number
  open_mr_count: number
  annotation_count: number
  reply_count: number
  created_at: string
  updated_at: string
  status: ArticleStatus
  tombstone?: TombstoneInfo
}

export interface AnnotationState extends SentenceAnnotatedPayload {
  author: ActorSnapshot
  timestamp: string
  seq: number
  event_hash: string
  weight: number
  reply_ids: string[]
  reactions: ReactionSummary
  redacted?: boolean
  tombstoneNote?: string
}

export interface ReplyState extends CommentRepliedPayload {
  article_id: string
  author: ActorSnapshot
  timestamp: string
  seq: number
  event_hash: string
  reactions: ReactionSummary
  redacted?: boolean
  tombstoneNote?: string
}

export interface IssueCommentState extends IssueCommentedPayload {
  author: ActorSnapshot
  timestamp: string
  seq: number
  event_hash: string
  reactions: ReactionSummary
  redacted?: boolean
  tombstoneNote?: string
}

export interface IssueState extends IssueOpenedPayload {
  author: ActorSnapshot
  timestamp: string
  seq: number
  event_hash: string
  state: IssueOpenState
  comments: IssueCommentState[]
  reactions: ReactionSummary
  updated_at: string
  redacted?: boolean
  tombstoneNote?: string
}

export interface MergeRequestCommentState extends MergeRequestCommentedPayload {
  author: ActorSnapshot
  timestamp: string
  seq: number
  event_hash: string
  reactions: ReactionSummary
  redacted?: boolean
  tombstoneNote?: string
}

export interface MergeRequestState extends MergeRequestOpenedPayload {
  author: ActorSnapshot
  timestamp: string
  seq: number
  event_hash: string
  status: MergeRequestStatus
  comments: MergeRequestCommentState[]
  reactions: ReactionSummary
  merged_by?: ActorSnapshot
  merged_at?: string
  merged_revision_seq?: number
  merge_message?: string
  merged_carryovers?: SentenceCarryover[]
  closed_by?: ActorSnapshot
  closed_note?: string
  updated_at: string
  redacted?: boolean
  tombstoneNote?: string
}

export interface SentenceAggregate {
  article_id: string
  sentence_hash: string
  agree: number
  argue: number
  agreeWeight: number
  argueWeight: number
  agreeRatio: number | null
  annotation_count: number
  comment_count: number
  annotation_ids: string[]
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
  articlesById: Record<string, ArticleState>
  articleOrder: string[]
  annotationsById: Record<string, AnnotationState>
  repliesById: Record<string, ReplyState>
  issuesById: Record<string, IssueState>
  issueCommentsById: Record<string, IssueCommentState>
  mergeRequestsById: Record<string, MergeRequestState>
  mrCommentsById: Record<string, MergeRequestCommentState>
  sentenceAggregates: Record<string, Record<string, SentenceAggregate>>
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

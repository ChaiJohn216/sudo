import type { ConfidenceSummary, GovernanceConfig, VoteWeightTotals } from './types.js'

export function computeConfidence(
  counts: VoteWeightTotals,
  gov: GovernanceConfig,
): ConfidenceSummary {
  const credibleWeight = Math.max(0, counts.credibleWeight)
  const uncertainWeight = Math.max(0, counts.uncertainWeight)
  const disputedWeight = Math.max(0, counts.disputedWeight)
  const totalWeight = credibleWeight + uncertainWeight + disputedWeight
  const m = gov.confidence_prior_m

  const rawSupportRatio =
    totalWeight > 0 ? (credibleWeight + 0.5 * uncertainWeight) / totalWeight : null
  const score = (credibleWeight + 0.5 * uncertainWeight + 0.5 * m) / (totalWeight + m)

  let status: ConfidenceSummary['status']
  if (totalWeight < gov.high_confidence_min_weight) {
    status = 'unverified'
  } else if (score >= gov.high_confidence_threshold) {
    status = 'high_confidence'
  } else if (score <= gov.low_confidence_threshold) {
    status = 'low_confidence'
  } else {
    status = 'contested'
  }

  return {
    credibleWeight,
    uncertainWeight,
    disputedWeight,
    totalWeight,
    score: Number(score.toFixed(4)),
    rawSupportRatio: rawSupportRatio === null ? null : Number(rawSupportRatio.toFixed(4)),
    status,
    priorStrength: m,
  }
}

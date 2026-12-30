export interface RateLimitRule {
  max: number
  windowMs: number
}

export const RATE_LIMIT_RULES = {
  'report.create': { max: 3, windowMs: 60 * 60 * 1000 },
  'report.create.ip': { max: 12, windowMs: 60 * 60 * 1000 },
  'vote.cast': { max: 10, windowMs: 60 * 1000 },
  'vote.cast.ip': { max: 40, windowMs: 60 * 1000 },
  'addendum.create': { max: 6, windowMs: 60 * 60 * 1000 },
  'addendum.create.ip': { max: 24, windowMs: 60 * 60 * 1000 },
  'dispute.open': { max: 3, windowMs: 24 * 60 * 60 * 1000 },
  'dispute.open.ip': { max: 10, windowMs: 24 * 60 * 60 * 1000 },
  'dispute.vote': { max: 10, windowMs: 60 * 1000 },
  'dispute.vote.ip': { max: 40, windowMs: 60 * 1000 },
  'article.create': { max: 5, windowMs: 60 * 60 * 1000 },
  'article.create.ip': { max: 20, windowMs: 60 * 60 * 1000 },
  'article.revise': { max: 20, windowMs: 60 * 60 * 1000 },
  'article.revise.ip': { max: 80, windowMs: 60 * 60 * 1000 },
  'sentence.annotate': { max: 30, windowMs: 60 * 1000 },
  'sentence.annotate.ip': { max: 120, windowMs: 60 * 1000 },
  'comment.reply': { max: 30, windowMs: 60 * 1000 },
  'comment.reply.ip': { max: 120, windowMs: 60 * 1000 },
  'reaction.toggle': { max: 60, windowMs: 60 * 1000 },
  'reaction.toggle.ip': { max: 240, windowMs: 60 * 1000 },
  'issue.open': { max: 10, windowMs: 60 * 60 * 1000 },
  'issue.open.ip': { max: 40, windowMs: 60 * 60 * 1000 },
  'issue.comment': { max: 30, windowMs: 60 * 1000 },
  'issue.comment.ip': { max: 120, windowMs: 60 * 1000 },
  'mr.open': { max: 10, windowMs: 60 * 60 * 1000 },
  'mr.open.ip': { max: 40, windowMs: 60 * 60 * 1000 },
  'mr.comment': { max: 30, windowMs: 60 * 1000 },
  'mr.comment.ip': { max: 120, windowMs: 60 * 1000 },
  articleVote: { max: 60, windowMs: 60 * 60 * 1000 },
  'articleVote.ip': { max: 240, windowMs: 60 * 60 * 1000 },
  'chain.sync': { max: 1, windowMs: 15 * 1000 },
} as const satisfies Record<string, RateLimitRule>

export type RateLimitBucket = keyof typeof RATE_LIMIT_RULES

export class MemoryRateLimiter {
  private readonly hits = new Map<string, number[]>()
  private ops = 0

  consume(bucket: RateLimitBucket, key: string, now = Date.now()): {
    allowed: boolean
    retryAfterSec?: number
  } {
    const rule = RATE_LIMIT_RULES[bucket]
    const composite = `${bucket}:${key}`
    const cutoff = now - rule.windowMs
    const recent = (this.hits.get(composite) ?? []).filter((ts) => ts > cutoff)

    if (recent.length >= rule.max) {
      const oldest = recent[0]
      const retryAfterSec = Math.max(1, Math.ceil((oldest + rule.windowMs - now) / 1000))
      this.hits.set(composite, recent)
      return { allowed: false, retryAfterSec }
    }

    recent.push(now)
    this.hits.set(composite, recent)

    // Periodically evict stale keys to bound memory under long uptime
    if (++this.ops % 256 === 0) {
      this.prune(now)
    }

    return { allowed: true }
  }

  private prune(now: number): void {
    for (const [composite, timestamps] of this.hits.entries()) {
      const bucket = composite.slice(0, composite.lastIndexOf(':')) as RateLimitBucket
      const rule = RATE_LIMIT_RULES[bucket]
      if (!rule) {
        this.hits.delete(composite)
        continue
      }
      const cutoff = now - rule.windowMs
      const kept = timestamps.filter((ts) => ts > cutoff)
      if (kept.length === 0) {
        this.hits.delete(composite)
      } else {
        this.hits.set(composite, kept)
      }
    }
  }
}

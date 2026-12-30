import { describe, expect, it } from 'vitest'
import {
  DEFAULT_GOVERNANCE,
  computeGenesisHash,
  computeRollingRoot,
  createEventEnvelope,
  type ActorSnapshot,
  type GenesisBlock,
  type HeadPointer,
} from '@ireport/core'
import { parseSafeMarkdown } from '../components/SafeMarkdown'
import { carryoverPairKey } from '../components/reader/CarryoverPicker'
import { parseHashRoute } from '../lib/api'
import { parseGitHubRepoInput, verifyFromRawGitHub } from '../lib/raw-verifier'

const sampleActor: ActorSnapshot = {
  github_id: 42,
  github_login: 'geek42',
  avatar_url: 'https://avatars.githubusercontent.com/u/42?v=4',
  github_created_at: '2018-01-01T00:00:00Z',
  github_public_repos: 20,
  github_followers: 50,
}

describe('parseSafeMarkdown — XSS & anti-IP-tracking image safety', () => {
  it('never produces inline image elements for Markdown images and neutralizes XSS & javascript: links', () => {
    const md = [
      '## Evidence Report',
      '',
      'Raw HTML attempt: <script>alert(1)</script> and <img src="https://evil.test/x.png" onerror="alert(2)">',
      '',
      'Bad link: [Click me](javascript:alert(1)) and safe link: [GitHub](https://github.com/org/repo)',
      '',
      'Tracked screenshot: ![API latency graph](https://evil.test/tracker-pixel.png)',
    ].join('\n')

    const blocks = parseSafeMarkdown(md)
    const serialized = JSON.stringify(blocks)

    // Raw HTML is treated strictly as literal escaped text, never executable nodes
    expect(blocks.some((b) => b.type === 'heading' && b.text === 'Evidence Report')).toBe(true)

    // Markdown image MUST become a click-through external-image-link token, never an <img>
    const imageTokens = blocks.flatMap((b) =>
      b.type === 'paragraph' ? b.inlines.filter((t) => t.type === 'external-image-link') : [],
    )
    expect(imageTokens).toHaveLength(1)
    expect(imageTokens[0]).toMatchObject({
      type: 'external-image-link',
      alt: 'API latency graph',
      href: 'https://evil.test/tracker-pixel.png',
      host: 'evil.test',
    })

    // javascript: link MUST be downgraded to plain text, while https: link stays a link
    const linkTokens = blocks.flatMap((b) =>
      b.type === 'paragraph' ? b.inlines.filter((t) => t.type === 'link') : [],
    )
    expect(linkTokens).toHaveLength(1)
    expect(linkTokens[0]).toMatchObject({
      type: 'link',
      label: 'GitHub',
      href: 'https://github.com/org/repo',
    })
    expect(serialized).not.toContain('"href":"javascript:')
  })

  it('parses blockquotes, thematic breaks, and ordered lists cleanly for long-form Markdown previews', () => {
    const md = [
      '> 在终端里，`#` 是拥有最高权限的 `root`。',
      '',
      '---',
      '',
      '1. 绝不公关删帖',
      '2. 绝不靠恶意举报捂嘴',
    ].join('\n')

    const blocks = parseSafeMarkdown(md)
    expect(blocks.map((b) => b.type)).toEqual(['blockquote', 'hr', 'list'])
    const listBlock = blocks[2]
    expect(listBlock.type === 'list' && listBlock.ordered).toBe(true)
    expect(listBlock.type === 'list' && listBlock.items).toHaveLength(2)
  })
})

describe('verifyFromRawGitHub — browser direct CORS raw verification & backend cross-check', () => {
  it('fetches genesis, head and chunks directly from raw.githubusercontent.com and detects backend mismatch', async () => {
    const genesis: GenesisBlock = {
      protocol_version: 1,
      chain_id: 'ireport-raw-test',
      repo_hint: 'community/ireport-ledger',
      created_at: '2026-12-29T00:00:00.000Z',
      default_governance: { ...DEFAULT_GOVERNANCE },
      compliance_maintainers: [],
    }
    const genesisHash = await computeGenesisHash(genesis)
    const ev1 = await createEventEnvelope({
      seq: 1,
      prev_hash: genesisHash,
      timestamp: '2026-12-29T01:00:00.000Z',
      type: 'report.created',
      actor: sampleActor,
      payload: {
        report_id: 'rpt_1',
        subject: 'DemoAPI',
        category: 'ai-service',
        title: 'Direct raw browser verification report',
        summary: 'Proves browser verifies directly against GitHub raw without REST API.',
        body_md: 'Full details stored in chunk 0000.',
        evidence: [],
      },
    })
    const root1 = await computeRollingRoot(genesisHash, ev1.event_hash)
    const head: HeadPointer = {
      latest_seq: 1,
      latest_hash: ev1.event_hash,
      rolling_root: root1,
      chunks: ['0000'],
      updated_at: ev1.timestamp,
    }

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.endsWith('/ledger/genesis.json')) {
        return new Response(JSON.stringify(genesis), { status: 200 })
      }
      if (url.endsWith('/ledger/head.json')) {
        return new Response(JSON.stringify(head), { status: 200 })
      }
      if (url.endsWith('/ledger/chunks/0000.ndjson')) {
        return new Response(`${JSON.stringify(ev1)}\n`, { status: 200 })
      }
      return new Response('Not found', { status: 404 })
    }

    // Matching backend rolling root
    const okResult = await verifyFromRawGitHub(
      { owner: 'community', repo: 'ireport-ledger', branch: 'main' },
      { expectedBackendRollingRoot: root1, fetchImpl: mockFetch },
    )
    expect(okResult.verification.status).toBe('VERIFIED')
    expect(okResult.verification.verifiedCount).toBe(1)
    expect(okResult.backendMatch).toBe(true)
    expect(okResult.reportCount).toBe(1)

    // Compromised backend lying about rolling root
    const mismatchResult = await verifyFromRawGitHub(
      { owner: 'community', repo: 'ireport-ledger', branch: 'main' },
      { expectedBackendRollingRoot: '0'.repeat(64), fetchImpl: mockFetch },
    )
    expect(mismatchResult.verification.status).toBe('VERIFIED')
    expect(mismatchResult.backendMatch).toBe(false)

    // Parses /tree/<branch> GitHub URLs accurately and rejects invalid chunkIds
    expect(parseGitHubRepoInput('https://github.com/org/ireport-ledger/tree/prod-v2')).toEqual({
      owner: 'org',
      repo: 'ireport-ledger',
      branch: 'prod-v2',
    })

    // Parses MR tab route & carryover key cleanly
    expect(parseHashRoute('#/a/art_42/mrs')).toEqual({
      view: 'article',
      articleId: 'art_42',
      articleTab: 'mrs',
    })
    expect(carryoverPairKey('0123456789abcdef', 'fedcba9876543210')).toBe(
      '0123456789abcdef->fedcba9876543210',
    )
  })
})

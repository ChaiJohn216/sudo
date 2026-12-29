# iReport Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and deploy **iReport**, a mobile-first, GitHub-backed append-only hash-chain credibility forum for geeks/programmers using Liquid Glass UI (`liquidglass.onemorethink.dev`) and a stateless Cloud Run Node/Hono gateway.

**Architecture:** pnpm monorepo with three layers: (1) `packages/core` — isomorphic browser/Node pure TypeScript engine for RFC-8785-style canonical JSON, SHA-256 hash chaining, Ed25519 offline compliance verification, deterministic event reducer, dynamic reversible dispute governance, and pluggable weight/confidence engine; (2) `apps/server` — stateless Hono + Node 24 gateway handling GitHub OAuth, rate limiting, in-memory materialized ledger cache, and 3-blob atomic Git commits (both `LocalGitLedgerStore` and production `GitHubLedgerStore` with `force: false` CAS retries); (3) `apps/web` — mobile-first React 19 + Tailwind CSS v4 PWA using verbatim Liquid Glass UI components with direct `raw.githubusercontent.com` chain verification.

**Tech Stack:** TypeScript 5.8, Node 24, pnpm workspaces, Vitest, Zod, Hono, React 19, Vite 6, Tailwind CSS v4, `@ui-sdk/core@0.1.0-beta.13`, `@ui-sdk/react@0.1.0-beta.13`, Liquid Glass UI (`https://liquidglass.onemorethink.dev/r/liquid-glass.json`), Docker (Node 24 Alpine), Google Cloud Run.

**Spec:** `docs/superpowers/specs/2026-12-29-ireport-design.md`

## Global Constraints

- React 19 + Tailwind CSS v4 + `@/` path alias + `@ui-sdk/core@0.1.0-beta.13` and `@ui-sdk/react@0.1.0-beta.13`.
- Copy Liquid Glass UI files verbatim from `https://liquidglass.onemorethink.dev/r/liquid-glass.json` into `apps/web/src/components/liquid-glass/`; NEVER edit `engine.ts` or shader constants — customize via props and class names only.
- Canonical JSON serialization uses recursive sorted object keys; SHA-256 and Ed25519 verification in `packages/core` use Web Crypto (`globalThis.crypto.subtle`) so browser and Node produce identical outputs.
- Dual-layer ledger layout per event: `ledger/events/<dir4>/<seq8>.json`, appended line in `ledger/chunks/<chunk4>.ndjson` (500 events/chunk), and `ledger/head.json`.
- `genesis.json` contains immutable chain anchors, `default_governance`, and `compliance_maintainers` (offline Ed25519 public keys only; no server hot notary key).
- `actor` snapshot captures `github_id`, `github_login`, `avatar_url`, `github_created_at`, `github_public_repos`, `github_followers`.
- Governance defaults: `confidence_prior_m = 3.0`, `high_confidence_min_weight = 3.0`, `high_confidence_threshold = 0.72`, `low_confidence_threshold = 0.38`, `dispute_min_weight = 5.0`, `dispute_sustain_ratio = 0.75`, `dispute_reject_majority = 0.5`, `dispute_rejected_cooldown_days = 30`, `initial_weight_policy = "v1-uniform"`.
- Zero HTTP delete/tombstone endpoints; `compliance.tombstone` is exclusively authored via offline maintainer CLI (`scripts/compliance-tombstone.ts`) with valid Ed25519 signature.
- Markdown renderer disables raw HTML, restricts links to `http:` / `https:`, and converts Markdown images `![alt](url)` into click-through anti-IP-tracking external link cards; CSP enforces `img-src 'self' https://avatars.githubusercontent.com data:`.
- `ENABLE_DEV_AUTH=true` MUST be rejected at startup when `NODE_ENV=production`.

## Review Focus

- Concurrent writes / GitHub `422` ref non-fast-forward conflict must reload remote head, re-sequence `seq`/`prev_hash`/`rolling_root`, and commit without losing writes or forking (`Task 3`).
- Malicious Markdown containing `<script>`, `javascript:` links, or `![tracker](https://evil.test/p.png)` must never execute scripts or render `<img src="https://evil.test/...">` (`Task 6`).
- Unauthorized or badly signed `compliance.tombstone` or mismatched `original_event_hash` must produce `TAMPER_DETECTED` in `verifyLedgerChain` (`Task 2`).
- Reversible dispute collapse & 30-day rejected cooldown: sustain dropping below 75% restores report visibility; rejected dispute blocks same `(report_id, reason_code)` within 30 days and allows it after 30 days or for a different `reason_code` (`Task 2`).
- Booting server with `NODE_ENV=production` + `ENABLE_DEV_AUTH=true` throws immediately; OAuth callback with invalid/missing CSRF `state` cookie returns 400 (`Task 4`).

---

### Task 1: Workspace Scaffold & Git Initialization

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.gitignore`, `.env.example`
- Create: `packages/core/package.json`, `packages/core/tsconfig.json`, `packages/core/vitest.config.ts`
- Create: `apps/server/package.json`, `apps/server/tsconfig.json`, `apps/server/vitest.config.ts`
- Create: `apps/web/package.json`, `apps/web/tsconfig.json`, `apps/web/vite.config.ts`, `apps/web/index.html`, `apps/web/src/index.css`

**Interfaces:**
- Produces: pnpm workspace `@ireport/core`, `@ireport/server`, `@ireport/web`; root scripts `pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm dev`.

- [ ] **Step 1: Initialize git repository and commit design & plan docs**
  Run: `git init && git add docs/superpowers && git commit -m "docs: add iReport design spec and implementation plan"`
- [ ] **Step 2: Create workspace configs and package manifests**
  Configure `pnpm-workspace.yaml` with `packages/*` and `apps/*`; install dependencies (`zod`, `hono`, `@hono/node-server`, `react@19`, `react-dom@19`, `tailwindcss@4`, `@tailwindcss/vite`, `@ui-sdk/core@0.1.0-beta.13`, `@ui-sdk/react@0.1.0-beta.13`, `lucide-react`, `vitest`, `tsx`, `typescript`, `vite`, `@vitejs/plugin-react`).
- [ ] **Step 3: Extract Liquid Glass UI registry files verbatim into `apps/web/src/components/liquid-glass/`**
  Write all 42 files from the downloaded `liquid-glass.json` registry verbatim into `apps/web/src/components/liquid-glass/` without modifying any byte of their content.
- [ ] **Step 4: Verify workspace installation and TypeScript baseline**
  Run: `pnpm install && pnpm -r exec tsc --version`
  Expected: exits 0 with all workspace packages linked.
- [ ] **Step 5: Commit**
  `git commit -m "chore: scaffold pnpm monorepo and import Liquid Glass UI verbatim"`

---

### Task 2: Core Hash-Chain, Compliance Tombstone, Credibility & Dispute Engine (`packages/core`)

**Files:**
- Create: `packages/core/src/types.ts`
- Create: `packages/core/src/canonical.ts`
- Create: `packages/core/src/crypto-ed25519.ts`
- Create: `packages/core/src/weights.ts`
- Create: `packages/core/src/confidence.ts`
- Create: `packages/core/src/verify.ts`
- Create: `packages/core/src/reducer.ts`
- Create: `packages/core/src/validation.ts`
- Create: `packages/core/src/index.ts`
- Test: `packages/core/src/__tests__/core.test.ts`

**Interfaces:**
- Produces:
  - `canonicalizeJson(value: unknown): string`
  - `sha256Hex(input: string | Uint8Array): Promise<string>`
  - `computeGenesisHash(genesis: GenesisBlock): Promise<string>`
  - `computeEventHash(envelope: Omit<LedgerEvent, 'event_hash'>): Promise<string>`
  - `computeRollingRoot(prevRoot: string, eventHash: string): Promise<string>`
  - `generateEd25519Keypair(): Promise<{ publicKeyHex: string; privateKeyPkcs8Base64: string }>`
  - `signTombstonePayload(payload: TombstoneSignable, privateKeyPkcs8Base64: string): Promise<string>`
  - `verifyTombstoneSignature(payload: TombstoneSignable, signatureHex: string, publicKeyHex: string): Promise<boolean>`
  - `createEventEnvelope(params): Promise<LedgerEvent>`
  - `verifyLedgerChain(genesis: GenesisBlock, entries: LedgerEntry[], expectedHead?: HeadPointer): Promise<ChainVerificationResult>`
  - `UniformWeightPolicy: WeightPolicy` & `WEIGHT_POLICIES: Record<string, WeightPolicy>`
  - `computeConfidence(counts: VoteWeightTotals, gov: GovernanceConfig): ConfidenceSummary`
  - `reduceLedger(genesis: GenesisBlock, entries: LedgerEntry[], options?: { weightPolicy?: WeightPolicy; asOf?: string }): LedgerState`
  - `canOpenDispute(state: LedgerState, reportId: string, reasonCode: DisputeReasonCode, asOf: string): { allowed: boolean; reason?: string; cooldownEndsAt?: string }`
  - Zod schemas: `createReportSchema`, `addendumSchema`, `voteSchema`, `openDisputeSchema`, `disputeVoteSchema`.

- [ ] **Step 1: Write failing unit tests in `packages/core/src/__tests__/core.test.ts`**
  Cover:
  1. `canonicalizeJson` key-order determinism and `computeEventHash` stability.
  2. Valid chain verification returns `VERIFIED`, detects modified payload (`TAMPER_DETECTED`), detects broken `prev_hash` (`TAMPER_DETECTED`), and checks `rolling_root` against `HeadPointer`.
  3. Dual-layer `compliance.tombstone`:
     - Valid offline Ed25519 maintainer signature + redacted stub returns `VERIFIED_WITH_TOMBSTONES` with redacted seq list; report becomes `redacted` and blocks new votes; tombstoned `vote.cast` hides `reason` while preserving `stance` and weight!
     - Forged signature or non-maintainer `github_id` returns `TAMPER_DETECTED`!
  4. Bayesian confidence calculation: 0 votes → `0.5` (`unverified`); 1 credible vote → `0.625` (`unverified`); 3 credible votes → `0.75` (`high_confidence`); 5 credible + 5 disputed → `0.5` (`contested`); vote flip updates active stance while keeping full `voteHistory`.
  5. Dynamic reversible dispute governance + 30-day rejected cooldown:
     - 4 sustain + 1 reject (weight 5.0, 80% >= 75%) → report `collapsed`.
     - Additional 1 reject (4 sustain, 2 reject → 66.7% < 75%) → report automatically un-collapses!
     - 2 sustain + 3 reject (weight 5.0, reject 60% > 50%) → dispute `rejected`; `canOpenDispute` for same `(reportId, reasonCode)` returns `{ allowed: false }` at +10 days, `{ allowed: true }` at +31 days, and `{ allowed: true }` immediately for a different `reasonCode`.
- [ ] **Step 2: Run test to verify it fails**
  Run: `pnpm --filter @ireport/core test`
  Expected: FAIL (modules not implemented yet).
- [ ] **Step 3: Implement `packages/core/src/*`**
  Implement all modules cleanly using `globalThis.crypto.subtle` (Node 24 + modern browsers support SHA-256 and Ed25519 natively in Web Crypto!).
- [ ] **Step 4: Run tests to verify all pass**
  Run: `pnpm --filter @ireport/core test`
  Expected: PASS (all test cases green).
- [ ] **Step 5: Commit**
  `git commit -m "feat(core): implement hash chain verifier, compliance tombstones, confidence & reversible disputes"`

---

### Task 3: Ledger Stores (`LocalGitLedgerStore` + `GitHubLedgerStore`) & Serialized Write Service (`apps/server`)

**Files:**
- Create: `apps/server/src/ledger/store.ts`
- Create: `apps/server/src/ledger/local-git-store.ts`
- Create: `apps/server/src/ledger/github-store.ts`
- Test: `apps/server/src/__tests__/ledger-store.test.ts`

**Interfaces:**
- Consumes: `@ireport/core` (`GenesisBlock`, `HeadPointer`, `LedgerEntry`, `LedgerEvent`, `createEventEnvelope`, `computeRollingRoot`, `verifyLedgerChain`, `reduceLedger`).
- Produces:
  - `LedgerStore` interface (`initIfEmpty`, `loadAll`, `appendEvent`, `applyComplianceTombstone`, `getRepoInfo`)
  - `LocalGitLedgerStore` (commits 3 files: `ledger/events/<dir4>/<seq8>.json`, `ledger/chunks/<chunk4>.ndjson`, `ledger/head.json` to a real local Git repo via `git` CLI)
  - `GitHubLedgerStore` (reads via GitHub Contents/Raw API, writes 3 blobs via GitHub Git Data API `POST /git/blobs` -> `POST /git/trees` -> `POST /git/commits` -> `PATCH /git/refs/heads/main` with `force: false`, retries on `422` up to 5 times with conflict reload!)
  - `LedgerService` (warm in-memory cache, serialized write queue mutex, auto-sync interval, `getState()`, `exportLedger()`, `append(actor, type, payload, validator)`).

- [ ] **Step 1: Write failing tests in `apps/server/src/__tests__/ledger-store.test.ts`**
  Cover:
  1. `LocalGitLedgerStore`: initializes genesis/head/chunk0 in a temp dir, appends 3 events via `LedgerService`, produces real Git commits (`git rev-list --count HEAD >= 4`), writes both `events/0000/00000001.json` and `chunks/0000.ndjson`, and passes `verifyLedgerChain` with `VERIFIED`.
  2. Concurrent writes via `Promise.all` (5 simultaneous votes) produce strictly sequential `seq: 1..5` with unbroken `prev_hash` linkage and zero lost writes.
  3. `GitHubLedgerStore` mocked `fetch` test: simulates a `422 Reference cannot be fast-forwarded` conflict on first `PATCH /git/refs/heads/main` where another instance committed `seq: 1`, verifies automatic reload of remote head, re-sequencing to `seq: 2`, and successful second commit with `force: false`.
- [ ] **Step 2: Run test to verify it fails**
  Run: `pnpm --filter @ireport/server test`
- [ ] **Step 3: Implement `store.ts`, `local-git-store.ts`, and `github-store.ts`**
- [ ] **Step 4: Run tests to verify all pass**
  Run: `pnpm --filter @ireport/server test`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git commit -m "feat(server): add LocalGitLedgerStore, GitHubLedgerStore CAS writer and LedgerService"`

---

### Task 4: Hono API Gateway, GitHub OAuth, Rate Limiting & Security Headers (`apps/server`)

**Files:**
- Create: `apps/server/src/config.ts`
- Create: `apps/server/src/auth/session.ts`
- Create: `apps/server/src/auth/github-oauth.ts`
- Create: `apps/server/src/middleware/rate-limit.ts`
- Create: `apps/server/src/routes/auth.ts`
- Create: `apps/server/src/routes/reports.ts`
- Create: `apps/server/src/routes/chain.ts`
- Create: `apps/server/src/app.ts`
- Create: `apps/server/src/index.ts`
- Test: `apps/server/src/__tests__/api.test.ts`

**Interfaces:**
- Consumes: `@ireport/core`, `LedgerService`.
- Produces:
  - `loadConfig(env): ServerConfig` (throws if `NODE_ENV === 'production' && ENABLE_DEV_AUTH === 'true'`)
  - `createApp(deps): Hono` serving:
    - `GET /api/health`
    - `GET /api/auth/me`, `GET /api/auth/github`, `GET /api/auth/callback`, `POST /api/auth/logout`, `POST /api/auth/dev-login` (dev-only)
    - `GET /api/reports` (filter by `tab`, `category`, `q`, `page`, `limit`), `GET /api/reports/:id`
    - `POST /api/reports`, `POST /api/reports/:id/votes`, `POST /api/reports/:id/addenda`, `POST /api/reports/:id/disputes`, `POST /api/disputes/:id/votes`
    - `GET /api/chain/status`, `GET /api/ledger/export`, `POST /api/chain/sync`
    - Static SPA serving (`dist/client`) with history fallback + strict CSP (`img-src 'self' https://avatars.githubusercontent.com data:`).

- [ ] **Step 1: Write failing API integration tests in `apps/server/src/__tests__/api.test.ts`**
  Cover:
  1. `loadConfig` throws when `NODE_ENV=production` and `ENABLE_DEV_AUTH=true`.
  2. `GET /api/auth/callback` rejects missing or mismatched CSRF `state` cookie with `400`.
  3. Unauthenticated `POST /api/reports` returns `401`.
  4. Authenticated end-to-end flow: dev-login → create report → vote credible → addendum → open dispute → 5 distinct users vote sustain → report becomes `collapsed` → 2 more users vote reject → report un-collapses → `GET /api/ledger/export` passes `verifyLedgerChain`.
  5. Rate limiter returns `429` when a user exceeds report/vote quota.
  6. Response includes strict `Content-Security-Policy` header with `img-src 'self' https://avatars.githubusercontent.com data:`.
- [ ] **Step 2: Run test to verify it fails**
  Run: `pnpm --filter @ireport/server test`
- [ ] **Step 3: Implement `config.ts`, auth, rate-limit, routes, `app.ts`, and `index.ts`**
- [ ] **Step 4: Run tests to verify all pass**
  Run: `pnpm --filter @ireport/server test`
  Expected: PASS.
- [ ] **Step 5: Commit**
  `git commit -m "feat(server): implement Hono API gateway, GitHub OAuth, rate limiter and CSP headers"`

---

### Task 5: Operations CLI Scripts (Ledger Init, Offline Compliance Tombstone, Dev Seeder, Cloud Run Deploy)

**Files:**
- Create: `scripts/init-ledger.ts`
- Create: `scripts/compliance-tombstone.ts`
- Create: `scripts/seed-dev-ledger.ts`
- Create: `scripts/deploy-cloudrun.sh`
- Create: `Dockerfile`, `.dockerignore`, `docs/DEPLOYMENT.md`, `README.md`
- Test: `apps/server/src/__tests__/tombstone-cli.test.ts`

**Interfaces:**
- Consumes: `@ireport/core` (`generateEd25519Keypair`, `signTombstonePayload`, `verifyLedgerChain`), `LocalGitLedgerStore`.
- Produces: runnable CLI scripts (`pnpm ledger:init`, `pnpm ledger:tombstone`, `pnpm dev:seed`) + single-container multi-stage `Dockerfile` + `scripts/deploy-cloudrun.sh`.

- [ ] **Step 1: Write failing test verifying end-to-end compliance tombstone execution on a real LocalGitLedgerStore**
  Test creating a report + 2 votes, running the tombstone core handler with the maintainer's Ed25519 key on `seq=1`, checking `events/0000/00000001.json` AND `chunks/0000.ndjson` are both redacted stubs, `verifyLedgerChain` returns `VERIFIED_WITH_TOMBSTONES`, and `reduceLedger` marks the report `redacted`.
- [ ] **Step 2: Implement `scripts/init-ledger.ts`, `scripts/compliance-tombstone.ts`, `scripts/seed-dev-ledger.ts`, `Dockerfile`, `.dockerignore`, `scripts/deploy-cloudrun.sh`, `docs/DEPLOYMENT.md`, `README.md`**
- [ ] **Step 3: Run test to verify it passes**
  Run: `pnpm --filter @ireport/server test`
  Expected: PASS.
- [ ] **Step 4: Commit**
  `git commit -m "feat(ops): add ledger init, offline compliance tombstone CLI, seed script and Cloud Run Docker setup"`

---

### Task 6: Mobile-First Liquid Glass Web Application (`apps/web`)

**Files:**
- Create: `apps/web/public/manifest.webmanifest`, `apps/web/public/icon.svg`
- Create: `apps/web/src/lib/api.ts`
- Create: `apps/web/src/lib/sha256-file.ts`
- Create: `apps/web/src/lib/raw-verifier.ts`
- Create: `apps/web/src/components/SafeMarkdown.tsx`
- Create: `apps/web/src/components/AmbientBackdrop.tsx`
- Create: `apps/web/src/components/ConfidenceMeter.tsx`
- Create: `apps/web/src/components/ReportCard.tsx`
- Create: `apps/web/src/components/DisputeDialog.tsx`
- Create: `apps/web/src/components/AuthSheet.tsx`
- Create: `apps/web/src/pages/FeedPage.tsx`
- Create: `apps/web/src/pages/ReportDetailPage.tsx`
- Create: `apps/web/src/pages/SubmitPage.tsx`
- Create: `apps/web/src/pages/AuditPage.tsx`
- Create: `apps/web/src/pages/ProfilePage.tsx`
- Create: `apps/web/src/App.tsx`, `apps/web/src/main.tsx`
- Test: `apps/web/src/__tests__/web.test.ts`

**Interfaces:**
- Consumes: `@ireport/core`, verbatim `apps/web/src/components/liquid-glass/*`, `/api/*` endpoints.
- Produces: complete mobile-first PWA using Liquid Glass UI (`GlassSurfaceProvider`, `GlassTabBar`, `GlassTabs`, `GlassCard`, `GlassButton`, `GlassActionButton`, `GlassButtonGroup`, `GlassBadge`, `GlassSlideToConfirm`, `GlassCounter`, `GlassSearch`, `GlassInput`, `GlassSelect`, `GlassDialog`, `GlassAccordion`, `GlassPopover`, `GlassToaster`, `Switch`, `Checkbox`).

- [ ] **Step 1: Write failing unit tests in `apps/web/src/__tests__/web.test.ts`**
  Cover:
  1. `parseSafeMarkdown` (used by `SafeMarkdown`): strips/escapes `<script>alert(1)</script>`, rejects `javascript:alert(1)` links, converts `![screenshot](https://evil.test/pixel.png)` into a safe external link token (never an image tag!).
  2. `verifyFromRawGitHub` (with mocked `fetch`): fetches `genesis.json`, `head.json`, `chunks/0000.ndjson` from `raw.githubusercontent.com/{owner}/{repo}/{branch}/ledger/...`, verifies full chain via `@ireport/core`, and cross-checks `rolling_root` against `/api/ledger/export` (flagging mismatch if backend lies).
- [ ] **Step 2: Run test to verify it fails**
  Run: `pnpm --filter @ireport/web test`
- [ ] **Step 3: Implement `lib/*`, `components/*`, all 5 mobile pages (`FeedPage`, `ReportDetailPage`, `SubmitPage`, `AuditPage`, `ProfilePage`), `App.tsx`, and PWA manifest**
  - Ensure all Chinese copy matches geek/developer iReport terminology.
  - Ensure touch targets >= 44px, `safe-area-inset-bottom` clearance above floating `GlassTabBar`, high WCAG AA text contrast in both light and dark modes, and vivid-yet-calm ambient aurora gradient behind glass surfaces.
- [ ] **Step 4: Run web tests, full typecheck, and production build**
  Run: `pnpm --filter @ireport/web test && pnpm typecheck && pnpm build`
  Expected: All tests pass, zero TypeScript errors, `apps/web/dist` and `apps/server/dist` built cleanly.
- [ ] **Step 5: Commit**
  `git commit -m "feat(web): build mobile-first iReport PWA with Liquid Glass UI and browser chain verifier"`

---

### Task 7: Full Verification, Mobile Browser Visual QA & Code Review

- [ ] **Step 1: Seed realistic geek reports into local Git ledger and start the production-built server**
  Run `pnpm dev:seed` and launch `apps/server` serving built `apps/web/dist`.
- [ ] **Step 2: Run full automated test suite across all packages**
  Run: `pnpm test && pnpm typecheck && pnpm build`
- [ ] **Step 3: Mobile viewport visual & interactive QA via `browser` subagent**
  Verify at mobile viewport (`390×844`) across Feed, Report Detail (voting + dispute dialog + safe markdown), Submit (local SHA-256 + `GlassSlideToConfirm`), Chain Audit (live verification pass + block explorer), Profile (GitHub account + Codex/Gemini/Claude Code v2 weight portal + dark/light switch), checking zero console errors, clean Liquid Glass refraction rendering, and no horizontal overflow.
- [ ] **Step 4: Independent whole-branch review via `code-reviewer` subagent**
  Fix any critical/important findings and re-run full tests & build.
- [ ] **Step 5: Verify Docker build (if Docker available) & prepare one-step live deployment instructions**

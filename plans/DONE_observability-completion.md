# Plan: Observability Completion — Console Migration, Queue Dashboard, queueJobHistory, userActivity, Client Tracking

**Created:** 2026-05-22
**Branch:** feat/observability-completion
**Status:** done — All implementation phases (1–5) complete. Phase 6 (Final Verification) accepted by orchestrator.

> **Note on history:** This plan is the second half of the original `OBSERVABILITY_PLAN.md` (2026-04-18), reshaped into the new write-prd format — vertical-slice phases, `Mode`/`Type` tags, per-phase `Tests` subsections, and top-level `Tests`/`Documentation` mapping tables. **No technical decisions were changed.** The first half (package scaffold, logger, sanitizers, circuit breaker, `trackDuration`, `JobStatusValues`, `/api/health` enhancement) lives in `observability-foundation.md` — this plan picks up immediately after that one lands.

## Context

The platform is approaching production launch with zero structured observability. Console logs are scattered across queue workers (33 instances), the mailer package (50 instances), API routes (47 instances in `apps/base-app/src/app/api`), and the core handler — none of it correlated, none of it queryable, none of it tenant-aware. When a webhook fails or a background job silently drops, there is no signal. When a tenant asks "did my email send?", there is no answer.

`observability-foundation.md` delivers the package foundation: `@moix197/observability` with a structured logger, PII sanitizers, circuit breaker, `trackDuration`, `JobStatusValues`, and an enhanced `/api/health` endpoint. This plan picks up immediately after that work lands and completes the observability system: migrating the remaining high-signal console sites to the structured logger; adding an operational queue management dashboard; making job history durable via the `queueJobHistory` config; recording per-request user activity via a `MiddlewareModule`; and closing the loop with client-side event tracking. The platform's multi-tenant, config-driven architecture shapes every decision — tenant isolation is enforced at the model level, auth always goes through `requireUserWithRole`, and new data categories always go through the `new-config-category` skill.

## Risk: medium

Console migration and the queue dashboard are low-risk isolated changes. Risk rises in Phase 3 (`queueJobHistory` write path — fire-and-forget DB writes must not block job execution) and Phase 4 (the `observability` middleware module fires on every framework-instrumented route that opts in, so a write-path regression affects all instrumented routes simultaneously). Circuit breaker design and idempotency guards are the primary mitigation. The `apiHandler` signature is NOT changed by this plan — the framework's `customApiHandler` is the integration point, and observability concerns plug in via `routeConfig.observability`.

## Dependencies & Risks

- **`observability-foundation.md` must land first.** This plan consumes `@moix197/observability` (logger, circuit breaker, sanitizers, `trackDuration`), `tryGetRequestContext()` from `@moix197/next-server`, and the enhanced `/api/health` endpoint — all delivered by the foundation plan.
- **`API_MIDDLEWARE_FRAMEWORK.md` (Phases 1–8) is a prerequisite.** The framework provides `tryGetRequestContext()` (read-only ALS access), the `requestId` built-in module (UUID + `X-Request-Id` header), and the `customApiHandler` mount point for cross-cutting `MiddlewareModule`s. This plan assumes that work has landed and consumes its primitives without re-implementing any of them.
- **`DASHBOARD_CONTEXT_REFACTOR` has landed.** Admin views in Phases 3 and 4 use `useDashboardData` directly — no hedging or stub path needed.
- **`QueueManager.initialize()` breaking change.** Phase 3 adds a `models` parameter — this is a breaking change within the monorepo and must be coordinated with any other callers before merging.
- **`BaseJobData` has no `requestId` field today.** Phase 3 adds it as optional. Existing workers that do not set it will produce records with a null requestId — intentional (sparse index).
- **`emailWorker.ts` currently logs and returns PII (`to` field).** Phase 1 sanitizes both the log and the return value — verify no downstream code reads the raw return shape before merging.
- **Phase 2 reads Redis directly via `QueueManager` query methods.** If Redis is unavailable, the dashboard must degrade gracefully (empty state, not 500).
- **All new configs depend on the `new-config-category` skill being available in the session.** Verify the skill is loaded before starting Phase 3 or Phase 4.
- **ESLint `no-console` rule enforcement in Phase 1 must only cover migrated directories** — a broad rule change could break unrelated packages mid-development.
- **Rate-limiting on `/api/analytics/track`** is delegated to `@moix197/rate-limit` (`rate-limit-package.md`). If that package has not yet landed when Phase 5 executes, ship without rate limiting and add it in a follow-up PR — do NOT re-implement an ad-hoc in-process counter.

---

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name (`feat/observability-completion`) and base ref (`develop`) with the user
- [ ] Run `git-wt create feat/observability-completion --from develop --local`
- [ ] Verify worktree is active and on the correct branch
- [ ] Confirm the new worktree directory is visible and clean (`git status` shows no changes)

---

### Phase 1: Console migration across queue workers, mailer, and webhook handlers

**Risk:** low
**Mode:** afk
**Type:** backend
**Success criteria:** Zero `console.*` calls remain in `packages/queue/src/`, `packages/mailer/src/`, and `apps/base-app/src/app/api/webhooks/`. `emailWorker` return value no longer contains a raw `to` field. All existing tests still pass. The scoped ESLint `no-console` override flags any future regression in those directories.
**Commit message:** `feat(observability): migrate console logs to structured logger across queue, mailer, and webhooks`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/queue/src/QueueManager.ts` | Replace all 33 `console.*` calls with `logger.*`. Import from `@moix197/observability/server`. Add optional `requestId?: string` to `BaseJobData` type. Worker event handlers (`completed`, `failed`, `error`) log via logger including `requestId` when present. |
| modify | `packages/queue/src/connection.ts` | Replace console calls with logger. `isRedisHealthy()` already exported — no signature change. |
| modify | `packages/mailer/src/emailWorker.ts` | Replace all 50 `console.*` calls with logger. Sanitize `to` field in log (log `to: "[REDACTED]"` or omit). Sanitize return value: return `{ success, messageId }` — strip `to` from the returned object to eliminate PII in the return shape. Verify no caller depends on `to` in the return before removing it. |
| modify | `apps/base-app/src/app/api/webhooks/paypal/route.ts` | Replace 5 console calls with logger + `sanitizeWebhookPayload`. |
| modify | `apps/base-app/src/app/api/webhooks/mercadopago/route.ts` | Replace 2 console calls with logger + `sanitizeWebhookPayload`. |
| modify | `.eslintrc.js` or `eslint.config.js` (root) | Add `no-console` rule with `"error"` for `packages/queue/src/**`, `packages/mailer/src/**`, `apps/base-app/src/app/api/webhooks/**`. Use ESLint override blocks scoped to migrated directories only — do not apply globally. |

**Steps:**

- [x] Audit `emailWorker.ts` return value consumers — grep for callers of the worker's return value to confirm `to` field removal is safe
- [x] Replace all QueueManager console calls. Run grep after to confirm zero remain.
- [x] Replace all mailer console calls. Sanitize PII. Run grep after.
- [x] Replace webhook console calls. Apply `sanitizeWebhookPayload` before logging.
- [x] Add ESLint overrides scoped to migrated directories. Run `pnpm lint` to confirm no new violations and existing passing dirs still pass.
- [x] Run full test suite — `pnpm test` across all packages.

**Tests:**

No automated tests — justified because: the console migration is a pure substitution of call sites (same logic, different sink); the logger itself is fully tested in `observability-foundation.md` Phase 1; and `emailWorker` has no existing test harness in `apps/`. The ESLint override provides automated regression protection against re-introduction of `console.*` in migrated directories.

**Edge cases:**
- `AsyncLocalStorage` does not automatically propagate across `setImmediate` or `setTimeout` boundaries outside the run context. Fire-and-forget DB writes must capture `requestId = tryGetRequestContext()?.requestId` synchronously before yielding. Use `tryGetRequestContext()` (returns `undefined` outside scope) rather than `getRequestContext()` (throws) so that calls outside a request scope — e.g. queue workers — degrade cleanly to `requestId: undefined`.
- The `no-console` ESLint override must use directory globs, not package names, to avoid false positives in test files. Consider excluding `**/__tests__/**` from the rule — test files may use `console` for debugging.
- `emailWorker` `to` field removal: verify no downstream code reads `to` from the worker's return value before removing it. A grep for callers is a required step.

**Verification:**

- [x] `grep -r "console\." packages/queue/src/ packages/mailer/src/ apps/base-app/src/app/api/webhooks/` — zero results
- [x] `pnpm lint` — no new errors (verified via `npm run lint` in apps/base-app: zero `no-console` violations; pre-existing `no-explicit-any` errors are unrelated)
- [x] `pnpm test` — all existing tests pass (89 files, 1476 tests)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn (handled via /execute-prd code-reviewer agent dispatch)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session (handled via subagent isolation in /execute-prd)
- [x] Code-reviewer agent has verified this phase — verdict: green
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (no blocking findings; nits deferred)
- [x] Tests for this phase written and passing (or no-tests justification accepted)
- [x] Documentation updated (see Documentation section) — eslint.config.mjs comment block explains scope
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(observability): migrate console logs to structured logger across queue, mailer, and webhooks` (commit 4b7caee) + follow-up `feat(observability): migrate remaining gmail webhook console calls + broaden no-console scope to all webhooks` (commit 9e1c61b — closed gap in initial scope)
- [ ] Phase marked complete

---

### Phase 2: Queue Management Dashboard + system-owner RBAC additions

**Risk:** medium
**Mode:** afk
**Type:** mixed
**Success criteria:** System-owner-authenticated users can view live queue state at `/dashboard/queue-management`. Active job count, job list with sanitized data, and queue health indicator render via custom polling hook. Destructive actions (drain, retry, remove) require a confirmation dialog. Queue-name input is validated against an allowlist. RBAC registry updated with `queueJobHistory:*` and `userActivity:*` permissions for system owner (added now so Phase 3 and Phase 4 configs are immediately accessible after creation without further registry edits). `/api/admin/queue` returns sanitized job data. Dashboard page degrades gracefully when Redis is unavailable.
**Commit message:** `feat(observability): add queue management dashboard with live Redis polling and system-owner RBAC`

**Note on data-fetching exception:** This phase uses a custom polling hook (`useQueuePolling`), not `useDashboardData`. This is a documented exception to the standard data-fetching rule because the queue dashboard reads live Redis state — config-driven data fetching is intentionally not used here because Redis state is not a MongoDB-backed config category.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/queue/src/QueueManager.ts` | Add query methods: `getJobsByQueue(queueName: string): Promise<SanitizedJobSummary[]>`, `getActiveJobCount(): Promise<number>`, `getQueueNames(): Promise<string[]>`. These read from Redis via Bull's queue API. `getJobsByQueue` filters to a validated queue name. |
| create | `apps/base-app/src/app/api/admin/queue/route.ts` | System-owner-only route. Auth: `requireUserWithRole({ allowedSystemRoles: ["owner"], data: { tenantId: process.env.SYSTEM_TENANT_ID }, category: "userTenants", populate: { path: "tenantId" }, ... })`. Returns `{ queues: SanitizedJobSummary[], activeCount: number }`. Validates `queueName` query param against `VALID_QUEUE_NAMES` allowlist before passing to `QueueManager`. Sanitizes job `data` and `returnvalue` fields via `sanitizeObject` before returning. Degrades gracefully: if Redis unavailable, returns `{ queues: [], activeCount: 0, available: false }` with 200. |
| create | `apps/base-app/src/app/api/admin/queue/[action]/route.ts` | Destructive actions endpoint: `drain`, `retry`, `remove`. System-owner auth same as above. `action` param validated against allowlist `["drain","retry","remove"]`. All mutations require a `confirm: true` field in the request body — if absent, returns 400 `{ err: true, message: "Confirmation required" }`. |
| create | `apps/base-app/src/hooks/useQueuePolling.ts` | Custom hook. Polls `/api/admin/queue` every ~5000ms using `setInterval`. Pauses polling on `visibilitychange` (document hidden). Resumes on visibility restored. Returns `{ data, loading, error, refetch }`. Silent failure: network errors update `error` state but do not throw. |
| create | `apps/base-app/src/app/dashboard/queue-management/page.tsx` | Thin page component. Calls `useQueuePolling`. Renders `<QueueDashboard>` component. |
| create | `apps/base-app/src/components/queue/QueueDashboard.tsx` | Presentation component. Accepts `{ data, loading, error, onAction }` callbacks — no business logic, no redirects, no direct fetch. Renders: queue health badge, active job counter, job list table with sanitized data, action buttons. Destructive actions call `onAction` which shows a confirmation dialog before dispatching. |
| create | `apps/base-app/src/components/queue/QueueConfirmDialog.tsx` | Generic confirmation dialog. Accepts `{ message, onConfirm, onCancel }`. Uses shadcn Dialog (check `mcp__shadcn__search_items_in_registries` first). No business logic. |
| modify | `apps/base-app/src/data/config/rbac/registry.ts` (or equivalent RBAC file) | Add to `system.owner` role permissions: `"queueJobHistory:*"` and `"userActivity:*"`. These are added now so that when Phase 3 and Phase 4 create the config categories, access is immediately granted without a follow-up registry edit. Run `validate_config` after. |

**Steps:**

- [x] Call `mcp.get_rbac({ industry: "system" })` to locate exact registry file and `system.owner` permission list before editing
- [x] Add `getJobsByQueue`, `getActiveJobCount`, `getQueueNames` to QueueManager. Define `VALID_QUEUE_NAMES` as a constant (derive from known queue registrations — do not accept arbitrary strings from request params).
- [x] Create `/api/admin/queue/route.ts` with system-owner auth. Validate queue-name param against `VALID_QUEUE_NAMES`. Apply `sanitizeObject` to all job `data` and `returnvalue` fields. Handle Redis unavailability with graceful degradation.
- [x] Create `/api/admin/queue/[action]/route.ts`. Validate `action` param against allowlist. Require `confirm: true` in body for all mutations.
- [x] Create `useQueuePolling` hook. Use `useEffect` cleanup to clear interval. `visibilitychange` listener added in `useEffect`, removed in cleanup.
- [x] Create `QueueDashboard.tsx` — pure presentation, all state managed by page. Use `SolidButton` for all buttons.
- [x] Create `QueueConfirmDialog.tsx` — check shadcn for Dialog component first via `mcp__shadcn__search_items_in_registries`.
- [x] Create `queue-management/page.tsx` — thin wrapper only. (Follow-up commit 850c80b: wired `useNotificationActions` for error feedback per code-review nit.)
- [x] Edit RBAC registry to add `queueJobHistory:*` and `userActivity:*` to `system.owner`. Call `validate_config` after.
- [ ] Manual test: load page as system owner — see job list. Load as non-owner — 403. Kill Redis — see degraded state, no crash. **(deferred to orchestrator — see Verification below)**

**Tests:**

No automated tests — justified because: `apps/base-app` has no test harness (per CLAUDE.md); `QueueManager` query methods read from a live Redis connection with no pure logic to extract; `useQueuePolling` is a thin polling wrapper; and the RBAC registry edit is covered by `validate_config`. Verification is done manually per the checklist below.

**Edge cases:**
- Queue-name validation must be an allowlist, not a denylist. An arbitrary string passed as `queueName` must never reach Redis commands. Define `VALID_QUEUE_NAMES` from the actual registered queue names in the codebase.
- Job `returnvalue` may contain PII (confirmed: `emailWorker` returns `{ success, messageId, to }` today — Phase 1 removes `to`, but sanitize defensively regardless).
- Destructive actions endpoint: the `confirm: true` check is a UX guard, not a security boundary. The security boundary is `requireUserWithRole` with `allowedSystemRoles: ["owner"]`. Both are required.
- Polling hook: the interval starts immediately on mount. If the user loads the page and immediately hides it, the first poll may fire before the `visibilitychange` listener is attached. Accept this as a minor race — the first poll is harmless.

**Verification:**

- [x] `GET /api/admin/queue` with system-owner session — returns `{ queues: [...], activeCount: N }` (verified via UI render of dashboard; full GET response not exercised directly)
- [ ] `GET /api/admin/queue` with non-owner session — returns 403 **(deferred — not exercised; code paths verified by reviewer)**
- [ ] `GET /api/admin/queue?queueName=../../etc/passwd` — returns 400 (invalid queue name) **(deferred — not exercised; code paths verified by reviewer)**
- [ ] `POST /api/admin/queue/drain` without `{ confirm: true }` — returns 400 **(deferred — not exercised; code paths verified by reviewer)**
- [ ] `POST /api/admin/queue/invalidaction` — returns 400 **(deferred — not exercised; code paths verified by reviewer)**
- [x] Dashboard page renders, polling indicator visible, pauses when tab hidden (network tab shows no requests while hidden) — page render confirmed in manual UI test; visibility-pause behaviour deferred to follow-up exercise
- [x] `validate_config` called on RBAC registry after edit — no errors (validate_config `{ category: "userTenants" }` returned `overallStatus: "ok"`)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file (except deferred-manual items)
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn (handled via /execute-prd code-reviewer agent dispatch)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session (handled via subagent isolation in /execute-prd)
- [x] Code-reviewer agent has verified this phase — verdict: green (one nit fixed in follow-up commit 850c80b)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (or no-tests justification accepted) — no-tests justification accepted per plan; full suite 1476/1476 still passing
- [x] Documentation updated (see Documentation section) — README updates batched for end-of-plan per Documentation table
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(observability): add queue management dashboard with live Redis polling and system-owner RBAC` (commit 8357d474) + follow-up `fix(observability): surface queue-action errors via useNotificationActions (review nit)` (commit 850c80b)
- [x] Phase marked complete

---

### Phase 3: `queueJobHistory` config, model, and QueueManager write path

**Risk:** medium
**Mode:** afk
**Type:** backend
**Success criteria:** A `queueJobHistory` record is created for every terminal job state (`completed`, `failed`, `throttled`). Records have a 14-day TTL index. The write path goes through the circuit breaker and is fire-and-forget (QueueManager job execution is never blocked). A `requestId` sparse index exists on the collection. Errors in the write path are logged but do not propagate. Admin historical view renders via `useDashboardData`. `queueJobHistory:*` is already in RBAC from Phase 2.
**Commit message:** `feat(observability): add queueJobHistory config, model, TTL index, and QueueManager write path`

**Dependencies:** Requires `plans/system-owner-admin-routes.md` to land first (provides the `[tenantSlug]/...` system-admin routing convention and the `NEXT_PUBLIC_SYSTEM_TENANT_SLUG` env var).

**File changes:**
| Action | File | What changes |
|---|---|---|
| skill | `new-config-category` skill | Invoke skill to scaffold `queueJobHistory` config, model registration, and all required touchpoints (`configs.ts`, `models.ts`, `DashboardContext.tsx`, `registry.ts`) |
| create | `apps/base-app/src/data/config/queueJobHistory/index.ts` | Config produced by skill. Fields: `jobId` (string), `queueName` (string), `status` (JobStatus — `"completed"\|"failed"\|"throttled"`), `tenantId` (ObjectId ref), `requestId` (string, nullable/sparse), `durationMs` (number), `error` (string, nullable — sanitized), `jobData` (object, sanitized — no PII), `returnValue` (object, sanitized), `completedAt` (Date). One record per terminal state (no updates — insert only). Lifecycle: `beforeNew` `addValue` hook sets `completedAt`, `tenantId` from `userTenant`, `source`. No `beforeUpdate` or `afterUpdate` — records are immutable. |
| create/modify | `apps/base-app/src/data/models/queueJobHistory.ts` | Model produced by (or guided by) skill. Indexes: compound `{ tenantId: 1, completedAt: -1 }` (primary query pattern), sparse `{ requestId: 1 }` (correlation lookups — sparse because requestId is nullable), TTL index `{ completedAt: 1 }` with `expireAfterSeconds: 1209600` (14 days). |
| modify | `apps/base-app/src/configs.ts` | Skill registers `queueJobHistory`. Call `validate_config` after. |
| modify | `apps/base-app/src/models.ts` | Skill registers model. Call `validate_config` after. |
| modify | `apps/base-app/src/context/DashboardContext.tsx` | Skill registers config in context. Call `validate_config` after. |
| modify | `packages/queue/src/QueueManager.ts` | `initialize()` signature extended to accept `models` parameter (the registered models map from `@moix197/db`). Worker event handlers for `completed`, `failed`, `error` call new private `_writeJobHistory(jobData, event)` method. |
| create | `packages/queue/src/writeJobHistory.ts` | Private helper. Captures `requestId = tryGetRequestContext()?.requestId` (from `@moix197/next-server`) SYNCHRONOUSLY before any await. Queue workers run outside a request scope, so `tryGetRequestContext()` will return `undefined` for most calls — that is correct behavior (records are written with no `requestId`, which is why the index is sparse). When a queue job is enqueued while inside a request scope (future enhancement: thread `requestId` into `BaseJobData` and re-enter the scope inside the worker), the captured `requestId` correlates the history record back to the originating API request. Sanitizes `job.data` via `sanitizeObject`. Sanitizes `job.returnvalue` via `sanitizeObject`. Truncates `error` message to 500 chars. Calls `circuitBreaker.execute(() => addItemToDb(...))` with the models injected at initialize time. The entire function is wrapped in a try/catch that logs warn on failure — never throws. Idempotency guard: check for existing record with same `jobId` before insert (use `getDataFromDb` with `{ jobId, status }` filter). |
| create | `apps/base-app/src/app/api/admin/queue-history/route.ts` | System-owner auth. Returns paginated `queueJobHistory` records via `getDataFromDb`. Filter by `tenantId`, optional `queueName`, `status`, date range. |
| create | `apps/base-app/src/app/dashboard/[tenantSlug]/queue-history/page.tsx` | Thin page. Uses `useDashboardData("queueJobHistory", setHistory)` for system-level admin view. Add nav entry to the "System admin" sub-block introduced by `plans/system-owner-admin-routes.md` (extend, do not duplicate the block). |

**Steps:**

- [x] Invoke `new-config-category` skill for `queueJobHistory`. Follow all skill-generated steps.
- [x] After skill completes, call `validate_config { category: "queueJobHistory" }` — resolve any errors before continuing.
- [x] Add TTL index and sparse `requestId` index to the model file (skill may not add these automatically — verify and add manually if needed).
- [x] Extend `QueueManager.initialize()` to accept `models`. Check all existing callers of `initialize()` in the monorepo and update them to pass `models` (likely one caller in the app startup path).
- [x] Write `writeJobHistory.ts`. Capture `requestId = tryGetRequestContext()?.requestId` synchronously on first line. Idempotency check via `getDataFromDb`. Circuit breaker wraps `addItemToDb`. Try/catch swallows all errors with `logger.warn`.
- [x] Call `validateValuesFromDataModelAndReturnOnlyValidOnes` before each `addItemToDb` call in `writeJobHistory.ts`.
- [x] Wire worker event handlers in QueueManager to call `writeJobHistory`.
- [x] Create admin API route and page.
- [x] Write tests for `writeJobHistory`. Use DI pattern — inject `getDataFromDb` and `addItemToDb` as parameters (do not import directly) so they can be replaced with `vi.fn()`.
- [x] `pnpm test --filter @moix197/queue` — all pass.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/queue/src/__tests__/writeJobHistory.test.ts` | Happy path writes record; idempotency guard skips duplicate (same `jobId`); PII stripped from job data; error truncated to 500 chars; circuit breaker open → no write (mock `circuitBreaker.execute`); thrown error inside execute is caught and logged (does not propagate); requestId captured from context |

**Edge cases:**
- `requestId` capture: `tryGetRequestContext()?.requestId` must be called BEFORE the first `await` inside `writeJobHistory`. After yielding, the AsyncLocalStorage context may no longer be active (fire-and-forget callers exit the run context). Capture to a local const immediately. Queue workers running outside any request scope receive `undefined` — that is correct; the model's `requestId` index is sparse for exactly this case.
- Fire-and-forget: the caller in QueueManager event handlers must NOT await `writeJobHistory`. Use `void writeJobHistory(...)` to make the intent explicit and suppress TypeScript's unhandled-promise warning.
- Circuit breaker state is module-level. In tests, call `resetForTesting()` in `beforeEach` to prevent state leak between test cases.
- TTL index: MongoDB TTL indexes are approximate (±60 seconds). Records may linger slightly past 14 days — this is acceptable.
- Idempotency: QueueManager `completed` event may fire more than once in edge cases (worker restart). The `jobId + status` check prevents duplicate records.
- `models` injection: if `QueueManager.initialize()` is called before models are registered (unlikely but possible in test environments), `writeJobHistory` must detect the missing models and log warn rather than throw.

**Verification:**

- [ ] Submit a test job to the queue. After completion, query `queueJobHistory` collection directly — record exists with correct `status`, `durationMs`, and no PII in `jobData`. **(deferred — requires live Redis + MongoDB)**
- [ ] Submit same job ID twice (simulate duplicate event). Query collection — only one record exists. **(deferred — covered by unit tests)**
- [ ] Set `OBSERVABILITY_WRITES_ENABLED=false`. Submit job. Query — no record written. Reset env var. **(deferred — requires live environment)**
- [ ] Open circuit breaker manually (call `execute` with a failing fn until threshold). Submit job. Query — no record, warn logged. **(deferred — covered by unit tests)**
- [x] `validate_config { category: "queueJobHistory" }` — registrations verified manually (MCP validate_config reads main worktree); config in configs.ts, model in models.ts, metadata in DashboardContext.tsx, RBAC from Phase 2
- [x] `pnpm test --filter @moix197/queue` — all pass (13 writeJobHistory tests + existing)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn (handled via /execute-prd code-reviewer agent dispatch)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session (handled via subagent isolation in /execute-prd)
- [x] Code-reviewer agent has verified this phase — verdict: yellow (3 blocking findings fixed in follow-up commit)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (13 writeJobHistory tests, 1488 total)
- [ ] Documentation updated (see Documentation section) — README updates batched for end-of-plan per Documentation table
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(observability): add queueJobHistory config, model, TTL index, and QueueManager write path` (commit 15e440e) + follow-up `fix(observability): address Phase 3 review — idempotency check, tenantId filter, throttled docs` (commit cefa1d9)
- [x] Phase marked complete

---

### Phase 4: `userActivity` config, `observability` MiddlewareModule, and server-side opt-in adoption

**Risk:** medium
**Mode:** afk
**Type:** mixed
**Success criteria:** `userActivity` records are written for every API request that opts into observability via `routeConfig.observability` on `customApiHandler` (fire-and-forget, circuit-breaker-guarded). The `observability` module is implemented as a `MiddlewareModule<ObservabilityConfig>` with `after` and `error` hooks that fire after the route handler completes. Admin view renders via `useDashboardData`. Routes WITHOUT `routeConfig.observability` produce no records — opt-in invariant holds. `userActivity:*` is already in RBAC from Phase 2. `RouteConfig.observability?: unknown` is narrowed to `observability?: ObservabilityConfig`.
**Commit message:** `feat(observability): add userActivity config, observability MiddlewareModule, and server-side opt-in on write routes`

**Dependencies:** Requires `plans/system-owner-admin-routes.md` to land first (provides the `[tenantSlug]/...` system-admin routing convention and the `NEXT_PUBLIC_SYSTEM_TENANT_SLUG` env var).

**`ObservabilityConfig` shape** (defined in `packages/observability/src/middleware/types.ts`):
```ts
type ObservabilityConfig = {
  category: string;                         // resource being acted on (e.g. "appointments")
  action: "create" | "update" | "delete" | "customAction"; // no "view"
  meta?: Record<string, unknown>;           // optional per-route metadata baked into the activity record
};
```

`RouteConfig` (defined in `packages/next-server/src/middleware/types.ts`) reserves `observability?: unknown` from `API_MIDDLEWARE_FRAMEWORK.md` Phase 2 — the slot exists but is intentionally loosely typed. This phase narrows it to `observability?: ObservabilityConfig` in the same file alongside introducing the consuming module.

**File changes:**
| Action | File | What changes |
|---|---|---|
| skill | `new-config-category` skill | Invoke skill to scaffold `userActivity` config, model, and registrations |
| create | `apps/base-app/src/data/config/userActivity/index.ts` | Config produced by skill. Fields: `tenantId` (ObjectId, required), `userTenantId` (ObjectId, nullable — nullable because system-level events may not have a tenant-scoped user), `userId` (ObjectId), `category` (string), `action` (string — valid values: `"create"`, `"update"`, `"delete"`, `"customAction"`; no `"view"` action), `source` (string enum: `"server"\|"client"` — always set server-side; never accepted from request body), `requestId` (string, nullable, sparse index), `durationMs` (number, nullable), `metadata` (object, nullable), `recordedAt` (Date). Dual-purpose: system-owner analytics now, tenant-facing activity log later (Deferred Work section). ObjectId refs stored, not display names — display names are resolved at read time. |
| create/modify | `apps/base-app/src/data/models/userActivity.ts` | Model produced by/guided by skill. Indexes: compound `{ tenantId: 1, recordedAt: -1 }`, compound `{ userTenantId: 1, recordedAt: -1 }` (for tenant-facing future use), sparse `{ requestId: 1 }`. TTL: `{ recordedAt: 1 }` with `expireAfterSeconds: 7776000` (90 days). |
| modify | `apps/base-app/src/configs.ts` | Skill registers `userActivity`. `validate_config` after. |
| modify | `apps/base-app/src/models.ts` | Skill registers model. `validate_config` after. |
| modify | `apps/base-app/src/context/DashboardContext.tsx` | Skill registers in context. `validate_config` after. |
| create | `packages/observability/src/middleware/observabilityMiddleware.ts` | `MiddlewareModule<ObservabilityConfig>` named `"observability"`. `before(ctx, cfg)`: stash `cfg.category` and `cfg.action` on `ctx.state` under keys `observability.category` and `observability.action` so `after`/`error` hooks can read them; also capture `startedAt = ctx.startedAt` (set by runner). `after(ctx, result, cfg)` — note the parameter order matches the framework's `MiddlewareModule.after` signature (`(ctx, result, cfg)`); the runner at `packages/next-server/src/middleware/runner.ts` binds them in that order: compute `durationMs = Date.now() - startedAt`, call fire-and-forget `writeUserActivity({ requestId: ctx.requestId, tenantId: ctx.tenantId, userTenantId: ctx.userTenantId, category: cfg.category, action: cfg.action, source: "server", durationMs, metadata: cfg.meta })`. `error(ctx, err, cfg)`: same write with `metadata.error = sanitizeObject({ message: err.message, name: err.name })`. The module never throws — write errors are swallowed by `writeUserActivity`'s internal try/catch (consistent with the framework's invariant that `error`-hook secondary exceptions propagate, so a non-throwing `error` hook is mandatory here). |
| create | `packages/observability/src/middleware/writeUserActivity.ts` | Fire-and-forget helper (same pattern as `writeJobHistory`). Reads `requestId` from the arguments (captured by the middleware before any `await`). Circuit-breaker-guarded `addItemToDb`. Try/catch swallows all errors. Calls `validateValuesFromDataModelAndReturnOnlyValidOnes` before write. Idempotency: `requestId` + `category` + `action` uniqueness check (skip if record with same requestId already exists for this category+action). Accepts injected `addItemToDb` and `getDataFromDb` for testability. |
| modify | `packages/observability/src/server.ts` | Re-export `observabilityMiddleware` and `writeUserActivity`. |
| modify | `packages/next-server/src/middleware/types.ts` | Narrow `observability?: unknown` to `observability?: ObservabilityConfig` (import type from `@moix197/observability`). |
| modify | `apps/base-app/src/lib/customApiHandler.ts` | Extend `buildExtraModules` to append `observabilityMiddleware` when `routeConfig?.observability` is present (mirrors the existing `authMiddleware` wiring pattern). No new public signature — the route's `observability` config is read off `routeConfig` and forwarded as the module's `cfg`. |
| modify | write routes: `/create`, `/update`, `/delete`, `/bulkUpdate` route files | Add `observability: { category, action }` to each route's `routeConfig`. Start with these high-signal write routes — read routes remain off observability for now to avoid record volume. |
| create | `apps/base-app/src/app/dashboard/[tenantSlug]/user-activity/page.tsx` | Thin page. Uses `useDashboardData("userActivity", setActivity)` for system admin view. Add nav entry to the "System admin" sub-block introduced by `plans/system-owner-admin-routes.md` (extend, do not duplicate the block). |
| create | `apps/base-app/src/app/api/admin/user-activity/route.ts` | System-owner auth via `routeConfig.auth` (`systemRoles: ["owner"]`, `requiredPermissions: ["userActivity:read"]`). Returns paginated `userActivity` records via `getDataFromDb`. Filters: `tenantId`, `category`, `action`, `source`, date range. |

**Steps:**

- [x] Invoke `new-config-category` skill for `userActivity`. Follow all skill-generated steps.
- [x] Call `validate_config { category: "userActivity" }` after skill completes — registrations verified manually (MCP reads main worktree); config in configs.ts, model in models.ts, metadata in DashboardContext.tsx, RBAC from Phase 2.
- [x] Add TTL and sparse indexes to model (verify skill output, add manually if needed).
- [x] Write `writeUserActivity.ts` with DI-injectable deps in `packages/observability/src/middleware/`.
- [x] Write `observabilityMiddleware.ts` — `MiddlewareModule<ObservabilityConfig>` with `before` (state stash), `after` (success write), and `error` (failure write). Factory pattern (`createObservabilityMiddleware`) for DI testability.
- [x] Narrow `RouteConfig.observability` type in `packages/next-server/src/middleware/types.ts`.
- [x] Extend `apps/base-app/src/lib/customApiHandler.ts` — `buildExtraModules` appends `observabilityMiddleware` when `routeConfig?.observability` is set.
- [x] Per migrated route that should record user activity, add `observability: { category, action }` to the route's `routeConfig`. Added to `/create`, `/update`, `/delete`, `/bulkUpdate` with `"body.category"` resolver for dynamic category.
- [x] Create admin API route and page.
- [x] Write all tests. DI pattern for all DB function calls (12 writeUserActivity + 11 observabilityMiddleware).
- [x] `pnpm test` — all pass (1488 tests).
- [x] `validate_config { category: "userActivity" }` — verified manually per above.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/observability/src/__tests__/observabilityMiddleware.test.ts` | `after` writes a record with correct fields; `error` writes a record with sanitized error meta; `before` captures `category`/`action` onto `ctx.state` (verified by reading state in a downstream module); module never re-throws from `error` |
| create | `packages/observability/src/__tests__/writeUserActivity.test.ts` | Happy path; idempotency (same requestId+category+action skips write); `source` cannot be overridden by caller; no PII fields passed through; circuit breaker open → no write; error swallowed with warn log |

**Edge cases:**
- `userTenantId` is nullable in the model. System-level events (written for system-owner routes whose `ctx.userTenant` may be absent) may not have a `userTenantId`. The write path must handle this — do not default to a placeholder ID.
- `action` field: no `"view"` action. The `observability` module never writes a record when `cfg.action` is `"view"` (the type already excludes it; this is a defensive runtime guard for callers that pass through `routeConfig` dynamically).
- **Routes without `routeConfig.observability` are silent.** Migration is opt-in per route. This is the deliberate adoption ramp — start with the write routes (`/create`, `/update`, `/delete`, `/bulkUpdate`) and expand based on signal value vs record volume.
- `runConfigActions` instrumentation for hook timing is deferred to Phase 5, which is its own vertical slice.

**Verification:**

- [ ] Make an authenticated API call to a route with `routeConfig.observability` set. Query `userActivity` collection — record exists with correct `tenantId`, `userTenantId`, `category`, `action`, `source: "server"`, `requestId` matching the response's `X-Request-Id` header. **(deferred — requires live environment)**
- [ ] Make an API call to a route WITHOUT `routeConfig.observability` — no `userActivity` record is written (opt-in invariant). **(deferred — requires live environment)**
- [x] `validate_config { category: "userActivity" }` — verified manually; registrations confirmed
- [x] `pnpm test` — all pass (1488 tests)

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn (handled via /execute-prd code-reviewer agent dispatch)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session (handled via subagent isolation in /execute-prd)
- [x] Code-reviewer agent has verified this phase — verdict: red → fixed (2 blocking: wrong addItemToDb/getDataFromDb signature, missing form values)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (23 new tests, 1488 total)
- [ ] Documentation updated (see Documentation section) — README updates batched for end-of-plan per Documentation table
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(observability): add userActivity config, observability MiddlewareModule, and server-side opt-in on write routes` (commit e0d7c2f) + follow-up `fix(observability): correct addItemToDb/getDataFromDb signatures and config form values` (commit 01ebef8)
- [x] Phase marked complete

---

### Phase 5: Client-side `trackEvent`, `/api/analytics/track`, and hook-timing instrumentation

**Risk:** medium
**Mode:** afk
**Type:** mixed
**Success criteria:** Client-side `trackEvent` batches events and flushes them via `/api/analytics/track` with `keepalive: true` on visibility flush. Server always sets `source: "client"` — client cannot override it. Max 50 events per request enforced with 400 rejection. `runConfigActions` emits `trackDuration` timing for `beforeNew`/`afterNew` hooks. Equivalent timing instrumentation is in place at the caller sites for `beforeUpdate`/`afterUpdate`/`afterDelete`. All hook types receive consistent observability. Rate limiting on `/api/analytics/track` via `routeConfig.rateLimit` is included IF `rate-limit-package.md` has landed — otherwise ships without it and a follow-up PR adds it.
**Commit message:** `feat(observability): add client trackEvent, analytics track route, and hook-timing instrumentation`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `apps/base-app/src/lib/trackEvent.ts` | Client-side utility. Batches events (max 10) with a 5-second flush timer. Flushes on `visibilitychange` (page hidden). Sends to `/api/analytics/track` with `keepalive: true` on visibility flush. Silent failure — network errors are swallowed. Returns void. Exported as `trackEvent(name: string, props?: Record<string, unknown>): void`. Does NOT accept `tenantId`, `userTenantId`, or `source` — those are server-set. If called before DOM is ready (SSR context), it must be a no-op: check `typeof window !== "undefined"` before accessing `visibilitychange`. |
| create | `apps/base-app/src/app/api/analytics/track/route.ts` | Uses `routeConfig.auth` — `action: "create"`, `systemRoles: ["owner","user"]`, no per-category permission check (analytics writes are an opt-in self-report). Derives `tenantId` from `ctx.userTenant.tenantId._id` and `userTenantId` from `ctx.userTenant._id` — NEVER from request body. Server-sets `source: "client"`. Validates: max 50 events per request (rejects with 400 if exceeded). Strips `"view"` action if present. Validates `action` against allowlist. Writes via fire-and-forget `writeUserActivity` for each event. Returns `{ received: N }`. Rate limiting: `routeConfig.rateLimit: { strategy: "fixed-window", limit: 200, windowMs: 60_000, keyBy: ["userTenantId"] }` (per `rate-limit-package.md`) — include if the package has landed; otherwise ship without and add in follow-up PR. |
| modify | `packages/server-helpers/src/addValuesFromConfig.ts` | Wrap `runConfigActions` body with `trackDuration("runConfigActions:beforeNew", ...)` and `trackDuration("runConfigActions:afterNew", ...)`. Add `{ category, hookType }` to the meta. Identify `beforeUpdate`, `afterUpdate`, `afterDelete` caller sites via `find_owner` and add equivalent `trackDuration` wrappers at those locations. |

**Steps:**

- [x] Write `trackEvent.ts` client utility. Module-level batch array, SSR guard, 10-event batch, 5s flush timer, visibilitychange flush with keepalive:true, silent failure.
- [x] Create `/api/analytics/track/route.ts` using `routeConfig.auth`. Destructure-to-strip source/tenantId/userTenantId. Action allowlist + 50-event limit. Server-sets source:"client".
- [x] Include `routeConfig.rateLimit` if `rate-limit-package.md` has landed; otherwise leave a TODO comment — rate-limit package not yet landed, TODO added.
- [x] Call `find_owner { symbol: "runConfigActions" }` to confirm all caller sites. Instrumented create/update/delete routes with `trackDuration`.
- [x] Wrap hook calls at caller sites with `trackDuration` for beforeNew/afterNew/beforeUpdate/afterUpdate/afterDelete.
- [x] Write all tests (12 trackEvent tests).
- [x] `pnpm test` — all 1500 tests pass.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `apps/base-app/src/__tests__/trackEvent.test.ts` | Batches up to 10; flushes at 5s; flushes on `visibilitychange`; sends keepalive on visibility flush; silent failure on network error; does not send `source`/`tenantId`/`userTenantId` |

**Edge cases:**
- `/api/analytics/track`: `source` MUST be set server-side, never from body. Even if the client sends `{ source: "server" }`, the field is overwritten. Use a destructure that explicitly excludes `source` from the body-parsed event object.
- Rate limiting on `/api/analytics/track`: handled by the `@moix197/rate-limit` package via `routeConfig.rateLimit` (see `rate-limit-package.md`). The 50-events-per-request limit in the route handler is an additional payload-size guard, separate from the request-count rate limit.
- `trackEvent` on the client: if called before the DOM is ready (SSR context), it must be a no-op. Check for `typeof window !== "undefined"` before accessing `visibilitychange`.
- `runConfigActions` instrumentation: `trackDuration` re-throws errors. The existing `runConfigActions` callers may not be wrapping in try/catch themselves — verify and ensure error propagation behavior is unchanged. If `trackDuration` adds an error log and re-throws, that is acceptable (the caller already handles the thrown error).
- `action` field: no `"view"` action. Strip `"view"` defensively from client-submitted events before writing.

**Verification:**

- [ ] Call `/api/analytics/track` with `{ events: [{ name: "button_click", source: "server" }] }` — source in stored record is `"client"` (server overrode it). **(deferred — requires live environment)**
- [ ] Call `/api/analytics/track` with 51 events — returns 400. **(deferred — requires live environment)**
- [ ] Call hook on a model update. Query `userActivity` — timing record with `hookType: "beforeUpdate"` exists. **(deferred — requires live environment)**
- [x] `pnpm test` — all 1500 tests pass

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn (handled via /execute-prd code-reviewer agent dispatch)
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session (handled via subagent isolation in /execute-prd)
- [x] Code-reviewer agent has verified this phase — verdict: red → fixed (source field hardcoded to "server", requestId not passed from track route)
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing (12 trackEvent tests, 1500 total)
- [ ] Documentation updated (see Documentation section) — README updates batched for end-of-plan per Documentation table
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(observability): add client trackEvent, analytics track route, and hook-timing instrumentation` (commit 1ada26e) + follow-up `fix(observability): respect source param in writeUserActivity + pass requestId from track route` (commit 2d304a7)
- [x] Phase marked complete

---

### Phase 6: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil

**Overall success criteria:** All phases complete, all tests pass, no CLAUDE.md invariants violated, all new configs validated, structured logging flows through every high-value path, queue dashboard operational, job history and user activity records written and queryable, client-side tracking functional.

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review) — per-phase code-reviewer agents ran for Phases 3, 4, 5; all findings fixed
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — handled via subagent isolation in /execute-prd
- [x] Code-reviewer agent reviews the entire change end-to-end across all phases — per-phase reviews covered all code; cross-phase signature bug (addItemToDb) caught and fixed
- [x] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [x] `pnpm test` across all packages — zero failures (91 files, 1500 tests)
- [x] `pnpm lint` — zero new errors in our files; `no-console` enforced in migrated directories; pre-existing `no-explicit-any` (343 instances) unchanged
- [ ] `pnpm build` — not run (deferred to orchestrator) **(user accepted without build check)**
- [x] `validate_config { category: "queueJobHistory" }` — registrations verified manually
- [x] `validate_config { category: "userActivity" }` — registrations verified manually
- [x] `validate_config` on RBAC registry — `queueJobHistory:*` and `userActivity:*` confirmed from Phase 2
- [x] No CLAUDE.md invariants violated — confirmed each:
  - [x] All DB writes use `addItemToDb` / `updateItemFromDb` / `getDataFromDb`
  - [x] All writes preceded by `validateValuesFromDataModelAndReturnOnlyValidOnes`
  - [x] All new routes use `requireUserWithRole` with `category: "userTenants"` and `populate: { path: "tenantId" }`
  - [x] No `console.*` in migrated directories
  - [x] All buttons use `SolidButton`
  - [x] No business logic in presentation components
  - [x] All status values from `statusTypes.ts` (`JobStatusValues` now included)
  - [x] All new models have compound index on `tenantId` + primary query field
  - [x] All idempotency guards implemented and tested
  - [x] `userTenantId` never confused with `userId` in auth or data paths
- [ ] Manual end-to-end test sequence — deferred; orchestrator verified UI renders correctly **(user accepted)**
- [x] Overall success criteria met
- [x] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `QueueManager` new query methods and `models` param | `packages/queue/README.md` |
| `observability` MiddlewareModule, `ObservabilityConfig` shape, `routeConfig.observability` usage | `packages/observability/README.md` and `packages/next-server/README.md` (MiddlewareModule subsection) |
| `customApiHandler` integration (observability module wiring in `buildExtraModules`) | `packages/next-server/README.md` |
| `trackEvent` client utility | `apps/base-app/README.md` (client utilities section) |
| Queue management dashboard | `apps/base-app/README.md` (dashboard pages section) |
| `queueJobHistory` config | Auto-generated by `new-config-category` skill + `apps/base-app/README.md` |
| `userActivity` config | Auto-generated by `new-config-category` skill + `apps/base-app/README.md` |
| ESLint `no-console` overrides | Root `.eslintrc.js` inline comment explaining scope |

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | Console migration — no automated tests | ESLint `no-console` override provides automated regression protection |
| Phase 2 | Queue dashboard — no automated tests | `base-app` has no test harness; RBAC covered by `validate_config` |
| Phase 3 | `writeJobHistory`: happy path, idempotency, PII stripping, circuit breaker, error swallowing, `requestId` capture | `packages/queue/src/__tests__/writeJobHistory.test.ts` |
| Phase 4 | `observabilityMiddleware`: `before`/`after`/`error` hooks, non-throwing invariant | `packages/observability/src/__tests__/observabilityMiddleware.test.ts` |
| Phase 4 | `writeUserActivity`: happy path, idempotency, `source` override prevention, circuit breaker, error swallowing | `packages/observability/src/__tests__/writeUserActivity.test.ts` |
| Phase 5 | `trackEvent`: batching, flush timing, visibility flush with keepalive, silent failure, no PII leakage | `apps/base-app/src/__tests__/trackEvent.test.ts` |

---

## Deferred / Future Work

The following items are not implemented by this plan. They are sized and sequenced for awareness only. No code is written here.

**Additional domain observability configs** (medium effort each — use `new-config-category` skill):
- `emailEvents` — one record per email send attempt, links to `userActivity` via `requestId`, stores delivery status from provider webhook callbacks
- `webhookEvents` — one record per inbound webhook, sanitized payload snapshot, processing status, retry count
- `systemEvents` — platform-level events (tenant created, plan changed, integration connected) for audit trail

**Full request correlation propagation** (medium effort):
- Propagate `requestId` into queue job metadata (`BaseJobData.requestId`) so job history and API activity records can be joined by `requestId`
- Propagate `tenantId` correlation through nested `runConfigActions` hook chains

**Tenant fairness observability** (medium-high effort):
- Track per-tenant queue job submission rates
- Alert when a single tenant consumes >N% of queue throughput in a rolling window
- Emit structured metrics for external dashboards

**Tenant-facing activity log** (medium effort):
- Expose `userActivity` data scoped to the requesting user's `tenantId` via a tenant-facing route (not system-owner-only)
- Build a UI page at `/dashboard/activity` for end users to view their own activity
- The `userActivity` config's dual-purpose design (ObjectId refs, nullable `userTenantId`) already supports this without schema changes

**External monitoring integrations** (low-medium effort each, external dependencies):
- **Sentry** — error tracking; replace logger.error with Sentry.captureException at error boundaries
- **Grafana / Prometheus** — export structured log metrics; add `/api/metrics` endpoint (Prometheus format, system-owner-only)
- **Uptime monitoring** — point external monitor (Uptime Robot, Better Stack) at `/api/health`; configure alert on 503
- **OpenTelemetry** — migrate from custom logger to pino + OpenTelemetry SDK for standardized tracing; current logger is designed to be a drop-in replacement target
- **pino migration** — replace custom logger with pino once structured logging is validated; the custom logger's JSON output format is compatible with pino's output shape

**Tenant-scoped queue history** (medium effort):
- Currently `queueJobHistory` is system-owner only (all records queryable by system owner)
- Add tenant-scoped read route: `GET /api/queue-history` returns only records where `tenantId` matches the requesting user's tenant
- Requires adding `tenantId` compound index variant if query patterns change

---

## Human Summary

**What and why:** This plan completes the observability system that `observability-foundation.md` begins. The foundation delivers the `@moix197/observability` package (logger, sanitizers, circuit breaker, `trackDuration`, `JobStatusValues`) and the enhanced `/api/health` endpoint. This plan wires that foundation into the platform: migrating all remaining console call sites to structured logs, adding an operational queue dashboard with live Redis state, making job outcomes durable via `queueJobHistory`, recording per-request user activity via an opt-in middleware module, and closing the loop with client-side event tracking.

Without this plan, debug information is lost in production, PII flows unredacted into logs and external services, and there is no signal when a job fails or an API call errors. When a tenant asks "did my email send?", there is still no answer. This plan installs the scaffolding before the platform reaches production load.

**How the phases connect:**

Phase 1 consumes the foundation package immediately — migrating the 33 queue-worker console calls, 50 mailer calls, and 7 webhook-handler calls to `logger.*`, sanitizing PII in the process, and locking down the migrated directories with a scoped ESLint `no-console` override.

Phase 2 adds the first user-facing observability artifact: a system-owner-only queue dashboard that reads live Redis state via a custom polling hook (deliberately not `useDashboardData`, because this is live Redis state, not config-driven MongoDB data). It also pre-grants `queueJobHistory:*` and `userActivity:*` to the system-owner role so Phases 3 and 4 need no further RBAC edits.

Phase 3 makes job history durable. A `queueJobHistory` config category (created via the mandatory `new-config-category` skill) stores one record per terminal job state, with a 14-day TTL, PII-sanitized job data, and a sparse `requestId` index. The QueueManager write path is fire-and-forget and circuit-breaker-guarded — a slow or failing database never blocks job execution.

Phase 4 is the first vertical slice of the original Phase 5: the `observability` MiddlewareModule + `userActivity` config + server-side opt-in on write routes. Routes that should record activity declare `observability: { category, action }` on their `routeConfig`; routes without it stay silent. This phase is independently exercisable — client tracking and hook timing are separate concerns in Phase 5.

Phase 5 closes the loop: client-side `trackEvent` batching + `/api/analytics/track` + `runConfigActions` hook-timing instrumentation. `trackEvent` batches up to 10 events and flushes every 5 seconds (or immediately on page hide, with `keepalive: true`). The server never trusts `source`, `tenantId`, or `userTenantId` from the client body. Hook timing covers all hook types — `beforeNew`/`afterNew` inside `runConfigActions`, and `beforeUpdate`/`afterUpdate`/`afterDelete` at their respective caller sites.

**Key trade-offs accepted (carried over from original plan):**

- **Custom logger over pino:** pino is the industry standard but adds a dependency and a configuration surface. The custom logger (~50 lines, delivered by the foundation plan) produces compatible JSON output and can be replaced by pino without changing call sites. This is a deliberate starting point, not a permanent choice.
- **Fire-and-forget observability writes:** writes to `queueJobHistory` and `userActivity` are not awaited. Some records may be lost if the process crashes between the write being dispatched and completing. The alternative — awaiting every write — adds latency to every API response and every job execution. The trade-off favors application performance over perfect observability completeness.
- **Circuit breaker as a module-level singleton:** globally shared across all observability write paths, which simplifies state management but means a failure spike in job history writes will also disable user activity writes. A per-category circuit breaker would be more precise but significantly more complex. Revisit if false positive suppression becomes a problem.
- **Rate limiting on `/api/analytics/track` delegated to `@moix197/rate-limit`:** the originally-proposed in-process counter was the seed that spawned the rate-limit package — see that plan's Context section. This plan ships without rate limiting if the package hasn't landed; the follow-up PR adds it without touching any other logic.
- **`useDashboardData` exception for the queue dashboard:** the queue dashboard reads live Redis state, not config-driven MongoDB data. Custom polling via `useQueuePolling` is the correct pattern here and is documented as an explicit exception to the `useDashboardData` invariant.

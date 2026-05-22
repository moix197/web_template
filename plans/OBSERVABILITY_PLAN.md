# Plan: Observability Infrastructure

**Created:** 2026-04-18
**Branch:** feat/observability-phase-1
**Status:** not started

> **Framework alignment (added 2026-05-21, via `API_MIDDLEWARE_FRAMEWORK.md` Phase 9):**
> This plan was written before the API middleware framework landed. Three structural pieces have moved:
> 1. **Request context (ALS)** — the framework owns the single `AsyncLocalStorage<RequestContext>` instance. This plan no longer defines its own `requestContext.ts`. Consumers (logger correlation, fire-and-forget writes) read context via `tryGetRequestContext()` from `@moix197/next-server`.
> 2. **`requestId` generation + `X-Request-Id` header** — already provided by the framework's `requestId` built-in module (`packages/next-server/src/middleware/builtin/requestId.ts`). The Phase 2 `handler.ts` edit is **obviated**; no edit to `handler.ts` is needed for requestId propagation.
> 3. **`apiHandler` instrumentation (Phase 5)** — reframed as an `observability` `MiddlewareModule` registered via `routeConfig.observability` on `customApiHandler`, not as an option threaded through `apiHandler`. The `category`/`action` fields move onto `ObservabilityConfig`.
>
> Backend handler primitives now live in `@moix197/next-server` (carved out of `@moix197/next-ui` in `API_MIDDLEWARE_FRAMEWORK.md` Phase 1). All backend imports in this plan reference `@moix197/next-server`.

## Context

The platform is approaching production launch with zero structured observability. Console logs are scattered across queue workers (33 instances), the mailer package (50 instances), API routes (47 instances in `apps/base-app/src/app/api`), and the core handler — none of it correlated, none of it queryable, none of it tenant-aware. When a webhook fails or a background job silently drops, there is no signal. When a tenant asks "did my email send?", there is no answer.

This plan introduces observability in layered phases: first a shared package with a thin structured logger, sanitizers, and resilience primitives; then migration of the highest-signal console sites; then an operational queue dashboard reading live Redis state; then durable job history and user activity records backed by config-driven models; and finally client-side event tracking. Each phase is independently shippable and reversible. The platform's multi-tenant, config-driven architecture shapes every decision — tenant isolation is enforced at the model level, auth always goes through `requireUserWithRole`, and new data categories always go through the `new-config-category` skill.

## Risk: medium

The package scaffold and console migration are low-risk isolated changes. Risk rises in Phase 4 (QueueManager write path — fire-and-forget DB writes must not block job execution) and Phase 5 (the `observability` middleware module fires on every framework-instrumented route, so a write-path regression affects all instrumented routes simultaneously). Circuit breaker design and idempotency guards are the primary mitigation. Note that the `apiHandler` signature is NOT changed by this plan — the framework's `customApiHandler` is the integration point, and the observability concerns plug in via `routeConfig.observability`.

## Dependencies & Risks

- **`API_MIDDLEWARE_FRAMEWORK.md` is a prerequisite** (Phases 1–8). The framework provides `tryGetRequestContext()` (read-only ALS access), the `requestId` built-in module (UUID + `X-Request-Id` header), and the `customApiHandler` mount point for cross-cutting `MiddlewareModule`s. This plan assumes that work has landed and consumes its primitives without re-implementing any of them.
- `DASHBOARD_CONTEXT_REFACTOR` is currently in-flight and rewrites `DashboardContext.tsx` and `useDashboardData`. Phase 3 queue dashboard uses a custom polling hook (no conflict). Phase 4 `queueJobHistory` admin view and Phase 5 `userActivity` admin view both use `useDashboardData` — these phases must be sequenced AFTER the refactor lands or designed to pass `useDashboardData` as an injectable dependency.
- `QueueManager.initialize()` currently accepts `Partial<QueueConfig>`. Phase 4 adds a `models` parameter — this is a breaking change within the monorepo and must be coordinated with any other Phase 4 callers.
- `BaseJobData` has no `requestId` field today. Phase 2 adds it as optional. Existing workers that don't set it will produce records with a null requestId, which is intentional (sparse index).
- `emailWorker.ts` currently logs and returns PII (`to` field). Phase 2 sanitizes both the log and the return value — verify no downstream code reads the raw return shape.
- Phase 3 reads Redis directly via `QueueManager` query methods. If Redis is unavailable, the dashboard must degrade gracefully (empty state, not 500).
- All new configs depend on the MCP `new-config-category` skill being available in the session. Verify the skill is loaded before starting Phase 4 or Phase 5.
- ESLint `no-console` rule enforcement in Phase 2 must only cover migrated directories — a broad rule change could break unrelated packages mid-development.

---

## Phases

### Phase 0: Create worktree
**This phase is always first. No exceptions.**
Use the `git-wt` skill to create a worktree.

**Steps:**
- [ ] Confirm branch name (`feat/observability-phase-1`) and base ref (`develop`) with the user
- [ ] Run `git-wt create feat/observability-phase-1 --from develop --remote`
- [ ] Verify worktree is active and on the correct branch
- [ ] Confirm the new worktree directory is visible and clean (`git status` shows no changes)

---

### Phase 1: `@moix197/observability` package scaffold
**Risk:** low
**Success criteria:** Package builds with `tsc --noEmit`. `index.ts` imports in a Next.js client component without bundler error. `server.ts` imports in a Next.js API route without error. All unit tests pass. No `console.*` calls inside the package itself.
**Commit message:** `feat(observability): scaffold @moix197/observability package with logger, sanitizers, circuit breaker, and request context`

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/observability/package.json` | Package manifest, name `@moix197/observability`, deps: none beyond workspace |
| create | `packages/observability/tsconfig.json` | Extends root tsconfig, two outDir targets (client, server) |
| create | `packages/observability/src/index.ts` | Client-safe barrel: re-exports `trackEvent` stub types, `PII_STRIP_FIELDS`, sanitizer (pure), `JobStatusValues` import path note only |
| create | `packages/observability/src/server.ts` | Server-only barrel: re-exports `logger`, circuit breaker, `trackDuration`, sanitizers, `JobStatusValues`. **Does NOT define or re-export a request-context store** — consumers read context via `tryGetRequestContext()` from `@moix197/next-server` directly. |
| create | `packages/observability/src/logger.ts` | Thin structured logger (~50 lines). Log levels: `debug`, `info`, `warn`, `error`. Reads `LOG_LEVEL` env var (default `info`). Pretty mode when `NODE_ENV=development`, JSON otherwise. Emits `{ level, ts, requestId?, tenantId?, msg, ...meta }`. The `requestId`/`tenantId` are auto-attached when the logger is called inside a framework request scope: the logger calls `tryGetRequestContext()` from `@moix197/next-server` and reads `ctx.requestId` and `ctx.tenantId` (returns `undefined` cleanly outside a request scope). Warns once to stderr if `LOG_LEVEL=debug` in non-development (debug-suppression warning). Only external dep: `@moix197/next-server` for the ALS read. |
| create | `packages/observability/src/sanitize.ts` | `PII_STRIP_FIELDS` exported constant: `["email","password","token","secret","ssn","phone","creditCard","cardNumber","cvv","pan"]`. `sanitizeObject(obj, extraFields?)` recursively strips fields from `PII_STRIP_FIELDS` union `extraFields`, replaces with `"[REDACTED]"`. `sanitizeWebhookPayload(payload)` strips `amount.value`, `resource.id`, billing agreement IDs (`billing_agreement_id`, `billing_token`). Both are pure functions with no side effects. |
| create | `packages/observability/src/circuitBreaker.ts` | 3-state machine: `closed → open → half-open → closed`. Reads `CIRCUIT_BREAKER_FAILURE_THRESHOLD` (default 5), `CIRCUIT_BREAKER_COOLDOWN_MS` (default 30000), `OBSERVABILITY_WRITE_TIMEOUT_MS` (default 3000), `OBSERVABILITY_WRITES_ENABLED` (default `"true"`, set to `"false"` to disable all writes via kill switch). State is module-level (process singleton). `execute(fn)` wraps an async write: if open, rejects immediately; if half-open, allows one probe; tracks consecutive failures; transitions on threshold. On transition to open, logs warn via logger. On transition to closed from half-open, logs info. `getState()` exported for health endpoint. |
| ~~create~~ | ~~`packages/observability/src/requestContext.ts`~~ | **REMOVED — framework owns the ALS.** Consumers call `tryGetRequestContext()` (returns `undefined` outside scope) or `getRequestContext()` (throws outside scope) from `@moix197/next-server`. See `API_MIDDLEWARE_FRAMEWORK.md` Phase 2. |
| create | `packages/observability/src/trackDuration.ts` | `trackDuration<T>(label: string, fn: () => Promise<T>, opts?: { timeoutMs?: number; meta?: Record<string, unknown> }): Promise<T>`. Uses `performance.now()`. On success, logs info with `{ label, durationMs, ...meta }`. If `timeoutMs` provided, races against a `setTimeout` that logs warn and rejects with a timeout error. Does not swallow errors — re-throws after logging. |
| create | `packages/observability/src/types.ts` | `LogLevel`, `LogEntry`, `CircuitBreakerState`, `RequestContext` types. `ObservabilityWriteOptions` for future use. |
| create | `packages/observability/src/__tests__/logger.test.ts` | Tests: level filtering, JSON mode, pretty mode detection, debug-suppression warning fires once, requestId included when context set |
| create | `packages/observability/src/__tests__/sanitize.test.ts` | Tests: `PII_STRIP_FIELDS` covers all listed fields, nested object stripping, array element stripping, `sanitizeWebhookPayload` strips `amount.value` and billing IDs, does not strip non-PII fields, extra fields param adds to strip list |
| create | `packages/observability/src/__tests__/circuitBreaker.test.ts` | Tests: starts closed, opens after threshold failures, rejects immediately when open, transitions to half-open after cooldown, closes after probe success, kill switch disables all writes, `getState()` reflects transitions |
| ~~create~~ | ~~`packages/observability/src/__tests__/requestContext.test.ts`~~ | **REMOVED — module no longer exists in this package.** ALS behavior is tested by `packages/next-server/src/__tests__/middleware.context.test.ts`. |
| create | `packages/observability/src/__tests__/trackDuration.test.ts` | Tests: returns resolved value, logs durationMs, timeout rejects and logs warn, re-throws original error on failure |
| create | `packages/observability/README.md` | Package API reference (see Documentation section) |
| modify | `packages/helpers/src/types/statusTypes.ts` | Add `export const JobStatusValues = ["completed", "failed", "throttled"] as const` and `export type JobStatus = typeof JobStatusValues[number]` following existing enum pattern |
| modify | `turbo.json` | Add `@moix197/observability` to pipeline if needed |
| modify | `package.json` (root) | Add workspace reference for new package |

**Steps:**
- [ ] Create `packages/observability/` directory structure
- [ ] Write `package.json` — name `@moix197/observability`, no runtime external deps beyond Node built-ins and workspace packages
- [ ] Write `src/types.ts` first (used by all other modules)
- [ ] Write `src/logger.ts` — ~50 lines, reads `LOG_LEVEL`, no deps. Verify no `console.*` inside it (use `process.stdout.write` for the logger's own output)
- [ ] Write `src/sanitize.ts` — pure functions, export `PII_STRIP_FIELDS` as a named const
- [ ] Write `src/circuitBreaker.ts` — module-level state, 3 env vars + kill switch. Add a `resetForTesting()` export used only in tests to clear state between test cases
- [ ] ~~Write `src/requestContext.ts`~~ — **skipped; framework owns the ALS.** The logger reads context via `tryGetRequestContext()` from `@moix197/next-server`; no observability-local ALS module exists.
- [ ] Write `src/trackDuration.ts` — races against optional timeout, re-throws on error
- [ ] Write `src/index.ts` (client barrel) — import only pure/safe exports: `sanitizeObject`, `sanitizeWebhookPayload`, `PII_STRIP_FIELDS`. Do NOT re-export logger, circuit breaker, or trackDuration from this barrel.
- [ ] Write `src/server.ts` (server barrel) — re-exports logger, circuit breaker, trackDuration, sanitizers, `JobStatusValues`. Does NOT re-export a request-context store (framework owns it; consumers import directly from `@moix197/next-server`).
- [ ] Write `statusTypes.ts` addition — `JobStatusValues` following existing pattern in file, in alphabetical section order
- [ ] Write all test files. Use `vi.useFakeTimers()` in circuitBreaker tests for cooldown simulation. Use `resetForTesting()` in `beforeEach`. Use `vi.spyOn(process.stdout, 'write')` to assert logger output without polluting test output.
- [ ] Run `pnpm --filter @moix197/observability test` — all pass
- [ ] Run `pnpm --filter @moix197/observability build` (or `tsc --noEmit`) — no errors
- [ ] Confirm `index.ts` does NOT import from Node-only modules (`async_hooks`, etc.)
- [ ] Confirm `JobStatusValues` added to `statusTypes.ts` alongside existing enums

**Verification:**
- [ ] `pnpm --filter @moix197/observability test` exits 0 with all tests passing
- [ ] `pnpm --filter @moix197/observability build` exits 0
- [ ] Import `{ sanitizeObject } from "@moix197/observability"` in a client component file — no bundler error
- [ ] Import `{ logger } from "@moix197/observability/server"` in an API route file — no error
- [ ] Grep for `console.` in `packages/observability/src/` — zero results
- [ ] `JobStatusValues` visible in `packages/helpers/src/types/statusTypes.ts`

**Phase review:**
- [ ] Code-reviewer agent has verified this phase
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] Documentation updated (`packages/observability/README.md` written)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(observability): scaffold @moix197/observability package with logger, sanitizers, circuit breaker, and request context`
- [ ] Phase marked complete

---

### Phase 2: Console migration, health endpoint enhancement
**Risk:** low-medium
**Success criteria:** Zero `console.*` calls remain in migrated directories. `/api/health` returns 200 with `mongo`, `redis`, `logger` fields when healthy and 503 when any check fails. `/api/health/detailed` and `/api/health/queue` are enhanced consistently. `emailWorker` return value no longer contains raw `to` field. All existing tests still pass. **Note:** `requestId` propagation + `X-Request-Id` response header are already provided by the framework's `requestId` built-in module (`packages/next-server/src/middleware/builtin/requestId.ts`) — no `handler.ts` edit is required for that concern in this plan.
**Commit message:** `feat(observability): migrate console logs and enhance health endpoints`

**File changes:**
| Action | File | What changes |
|---|---|---|
| ~~modify~~ | ~~`packages/next-server/src/api/handlers/handler.ts`~~ | **No edit needed.** The framework's `requestId` built-in module already generates the UUID and stamps `X-Request-Id` on every response. `runWithContext`-style ALS setup is performed by `composeMiddleware` for routes that opt into a `routeConfig`. Routes without any `routeConfig` do not enter the ALS scope — this is the intended zero-behavior-change default established in `API_MIDDLEWARE_FRAMEWORK.md` Phase 3. Logger correlation (`requestId`/`tenantId` auto-attached to log meta) works transparently inside the framework scope via `tryGetRequestContext()`. |
| ~~modify~~ | ~~`apps/base-app/src/lib/customApiHandler.ts`~~ | **No edit needed for requestId.** `customApiHandler` already accepts `routeConfig` (`API_MIDDLEWARE_FRAMEWORK.md` Phase 3). Phase 5 below adds an `observability` `MiddlewareModule` and wires it into `customApiHandler.buildExtraModules` alongside the existing `auth` module wiring. |
| modify | `packages/queue/src/QueueManager.ts` | Replace all 33 `console.*` calls with `logger.*`. Import from `@moix197/observability/server`. Add optional `requestId?: string` to `BaseJobData` type. Worker event handlers (`completed`, `failed`, `error` at lines 96-110) log via logger including `requestId` when present. |
| modify | `packages/queue/src/connection.ts` | Replace console calls with logger. `isRedisHealthy()` already exported — no signature change. |
| modify | `packages/mailer/src/emailWorker.ts` | Replace all 50 `console.*` calls with logger. Sanitize `to` field in log on line 54 (log `to: "[REDACTED]"` or omit). Sanitize return value: return `{ success, messageId }` — strip `to` from the returned object to eliminate PII in the return shape. Verify no caller depends on `to` in the return before removing it. |
| modify | `apps/base-app/src/app/api/webhooks/paypal/route.ts` | Replace 5 console calls with logger + `sanitizeWebhookPayload`. |
| modify | `apps/base-app/src/app/api/webhooks/mercadopago/route.ts` | Replace 2 console calls with logger + `sanitizeWebhookPayload`. |
| modify | `apps/base-app/src/app/api/health/route.ts` | Enhance EXISTING endpoint. Add: Mongo ping (`mongoose.connection.db.admin().ping()`), `isRedisHealthy()` from `@moix197/queue`, logger stdout check (write test byte, confirm no throw), `circuitBreaker.getState()`. Response shape: `{ status: "ok"|"degraded", timestamp, service, checks: { mongo: bool, redis: bool, logger: bool, circuitBreaker: CircuitBreakerState } }`. Return 200 if all checks pass, 503 if any fail. No auth required. |
| modify | `apps/base-app/src/app/api/health/detailed/route.ts` | Enhance EXISTING subroute. Include all base checks plus version info, uptime, env name. Same 200/503 logic. No auth. |
| modify | `apps/base-app/src/app/api/health/queue/route.ts` | Enhance EXISTING subroute. Include base checks plus queue-specific: active job count (via `QueueManager` if available), worker count, Redis connection pool status. Degrade gracefully if QueueManager not yet initialized (return `{ queueAvailable: false }` not 500). No auth. |
| modify | `.eslintrc.js` or `eslint.config.js` (root) | Add `no-console` rule with `"error"` for `packages/queue/src/**`, `packages/mailer/src/**`, `apps/base-app/src/app/api/webhooks/**`. Use ESLint override blocks scoped to migrated directories only — do not apply globally. |

**Steps:**
- [ ] Audit `emailWorker.ts` return value consumers — grep for callers of the worker's return value to confirm `to` field removal is safe
- [ ] ~~Modify `handler.ts`~~ — **skipped; framework already generates `requestId` and stamps `X-Request-Id` via the `requestId` built-in module.** No work in this step.
- [ ] ~~Modify `customApiHandler.ts` to accept and forward `options`~~ — **skipped; `customApiHandler` already accepts `routeConfig` per the framework.** The Phase 5 observability module attaches via `routeConfig.observability`.
- [ ] Replace all QueueManager console calls. Run grep after to confirm zero remain.
- [ ] Replace all mailer console calls. Sanitize PII. Run grep after.
- [ ] Replace webhook console calls. Apply `sanitizeWebhookPayload` before logging.
- [ ] Enhance `/api/health/route.ts` — Mongo ping must use a try/catch internally; a ping failure sets `checks.mongo = false`, does not throw to the outer handler. Same pattern for Redis and logger checks.
- [ ] Enhance `/api/health/detailed/route.ts` consistently with base.
- [ ] Enhance `/api/health/queue/route.ts` with graceful degradation when QueueManager uninitialized.
- [ ] Add ESLint overrides scoped to migrated directories. Run `pnpm lint` to confirm no new violations and existing passing dirs still pass.
- [ ] Run full test suite — `pnpm test` across all packages.

**Edge cases:**
- `requestId` lifecycle is now the framework's responsibility — `composeMiddleware` enters the ALS scope via `_capture` BEFORE any user-supplied module's `before` runs (and the framework also stamps a fallback `crypto.randomUUID()` `X-Request-Id` on the error envelope when the ALS was never entered, e.g. routes with no `routeConfig`). Observability consumers do not need to handle requestId generation, header injection, or pre-throw entry — they only read.
- `AsyncLocalStorage` does not automatically propagate across `setImmediate` or `setTimeout` boundaries outside the run context. Fire-and-forget DB writes (Phase 5) must capture `requestId = tryGetRequestContext()?.requestId` synchronously **before yielding** (before the first `await`). Use `tryGetRequestContext()` (returns `undefined` outside scope) rather than `getRequestContext()` (throws) so that writes invoked outside a request scope — e.g. queue workers — degrade cleanly to `requestId: undefined`.
- The `no-console` ESLint override must use directory globs, not package names, to avoid false positives in test files (test files may use `console` for debugging — consider excluding `**/__tests__/**` from the rule).
- Mongo ping inside the health check must have its own timeout — a hung connection should not block the health response indefinitely. Wrap with `Promise.race` against a 2-second timeout.

**Verification:**
- [ ] `grep -r "console\." packages/queue/src/ packages/mailer/src/ apps/base-app/src/app/api/webhooks/` — zero results
- [ ] `curl -I http://localhost:3000/api/health` — response includes `X-Request-Id` header (provided by the framework's `requestId` built-in, not by this plan; verified as a regression check that the framework still works after the console migrations land)
- [ ] `curl http://localhost:3000/api/health` — returns `{ status: "ok", checks: { mongo: true, redis: true, logger: true } }` when all services up
- [ ] Kill Redis, call `/api/health` — returns 503 with `checks.redis: false`
- [ ] `pnpm lint` — no new errors
- [ ] `pnpm test` — all existing tests pass

**Phase review:**
- [ ] Code-reviewer agent has verified this phase
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] Documentation updated
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(observability): migrate console logs, add requestId propagation, and enhance health endpoints`
- [ ] Phase marked complete

---

### Phase 3: Queue Management Dashboard
**Risk:** medium
**Success criteria:** System-owner-authenticated users can view live queue state at `/dashboard/queue-management`. Active job count, job list with sanitized data, and queue health indicator render via custom polling hook. Destructive actions (drain, retry, remove) require a confirmation dialog. Queue-name input is validated against an allowlist. RBAC registry updated with `queueJobHistory:*` and `userActivity:*` permissions for system owner (added now so Phase 4/5 configs are immediately accessible after creation). `/api/admin/queue` route returns sanitized job data. Dashboard page degrades gracefully when Redis is unavailable.
**Commit message:** `feat(observability): add queue management dashboard with live Redis polling and system-owner RBAC`

**DASHBOARD_CONTEXT_REFACTOR coordination:** This phase uses a CUSTOM polling hook (`useQueuePolling`), not `useDashboardData`. There is no conflict with the in-flight refactor. The queue dashboard reads Redis directly — config-driven data fetching is intentionally not used here because Redis state is not a MongoDB-backed config category.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `packages/queue/src/QueueManager.ts` | Add query methods: `getJobsByQueue(queueName: string): Promise<SanitizedJobSummary[]>`, `getActiveJobCount(): Promise<number>`, `getQueueNames(): Promise<string[]>`. These read from Redis via Bull's queue API. `getJobsByQueue` filters to a validated queue name. |
| create | `apps/base-app/src/app/api/admin/queue/route.ts` | System-owner-only route. Auth: `requireUserWithRole({ allowedSystemRoles: ["owner"], data: { tenantId: process.env.SYSTEM_TENANT_ID }, category: "userTenants", populate: { path: "tenantId" }, ... })`. Returns `{ queues: SanitizedJobSummary[], activeCount: number }`. Validates `queueName` query param against `VALID_QUEUE_NAMES` allowlist before passing to `QueueManager`. Sanitizes job `data` and `returnvalue` fields via `sanitizeObject` before returning. Degrades gracefully: if Redis unavailable, returns `{ queues: [], activeCount: 0, available: false }` with 200. |
| create | `apps/base-app/src/app/api/admin/queue/[action]/route.ts` | Destructive actions endpoint: `drain`, `retry`, `remove`. System-owner auth same as above. `action` param validated against allowlist `["drain","retry","remove"]`. All mutations require a `confirm: true` field in the request body — if absent, returns 400 `{ err: true, message: "Confirmation required" }`. |
| create | `apps/base-app/src/hooks/useQueuePolling.ts` | Custom hook. Polls `/api/admin/queue` every ~5000ms using `setInterval`. Pauses polling on `visibilitychange` (document hidden). Resumes on visibility restored. Returns `{ data, loading, error, refetch }`. No `useDashboardData` — documented exception to the standard data-fetching rule because this reads live Redis state, not config-driven MongoDB data. Silent failure: network errors update `error` state but do not throw. |
| create | `apps/base-app/src/app/dashboard/queue-management/page.tsx` | Thin page component. Calls `useQueuePolling`. Renders `<QueueDashboard>` component. |
| create | `apps/base-app/src/components/queue/QueueDashboard.tsx` | Presentation component. Accepts `{ data, loading, error, onAction }` callbacks — no business logic, no redirects, no direct fetch. Renders: queue health badge, active job counter, job list table with sanitized data, action buttons. Destructive actions call `onAction` which shows a confirmation dialog before dispatching. |
| create | `apps/base-app/src/components/queue/QueueConfirmDialog.tsx` | Generic confirmation dialog. Accepts `{ message, onConfirm, onCancel }`. Uses shadcn Dialog (check `mcp__shadcn__search_items_in_registries` first). No business logic. |
| modify | `apps/base-app/src/data/config/rbac/registry.ts` (or equivalent RBAC file) | Add to `system.owner` role permissions: `"queueJobHistory:*"` and `"userActivity:*"`. These are added now so that when Phase 4 and Phase 5 create the config categories, access is immediately granted without a follow-up registry edit. Run `validate_config` after. |

**Steps:**
- [ ] Call `mcp.get_rbac({ industry: "system" })` to locate exact registry file and `system.owner` permission list before editing
- [ ] Add `getJobsByQueue`, `getActiveJobCount`, `getQueueNames` to QueueManager. Define `VALID_QUEUE_NAMES` as a constant (derive from known queue registrations — do not accept arbitrary strings from request params).
- [ ] Create `/api/admin/queue/route.ts` with system-owner auth. Validate queue-name param against `VALID_QUEUE_NAMES`. Apply `sanitizeObject` to all job `data` and `returnvalue` fields. Handle Redis unavailability with graceful degradation.
- [ ] Create `/api/admin/queue/[action]/route.ts`. Validate `action` param against allowlist. Require `confirm: true` in body for all mutations.
- [ ] Create `useQueuePolling` hook. Use `useEffect` cleanup to clear interval. `visibilitychange` listener added in `useEffect`, removed in cleanup.
- [ ] Create `QueueDashboard.tsx` — pure presentation, all state managed by page. Use `SolidButton` for all buttons.
- [ ] Create `QueueConfirmDialog.tsx` — check shadcn for Dialog component first via `mcp__shadcn__search_items_in_registries`.
- [ ] Create `queue-management/page.tsx` — thin wrapper only.
- [ ] Edit RBAC registry to add `queueJobHistory:*` and `userActivity:*` to `system.owner`. Call `validate_config` after.
- [ ] Manual test: load page as system owner — see job list. Load as non-owner — 403. Kill Redis — see degraded state, no crash.

**Edge cases:**
- Queue-name validation must be an allowlist, not a denylist. An arbitrary string passed as `queueName` must never reach Redis commands. Define `VALID_QUEUE_NAMES` from the actual registered queue names in the codebase.
- Job `returnvalue` may contain PII (confirmed: `emailWorker` returns `{ success, messageId, to }` today — Phase 2 removes `to`, but sanitize defensively regardless).
- Destructive actions endpoint: the `confirm: true` check is a UX guard, not a security boundary. The security boundary is `requireUserWithRole` with `allowedSystemRoles: ["owner"]`. Both are required.
- Polling hook: the interval starts immediately on mount. If the user loads the page and immediately hides it, the first poll may fire before the `visibilitychange` listener is attached. Accept this as a minor race — the first poll is harmless.

**Verification:**
- [ ] `GET /api/admin/queue` with system-owner session — returns `{ queues: [...], activeCount: N }`
- [ ] `GET /api/admin/queue` with non-owner session — returns 403
- [ ] `GET /api/admin/queue?queueName=../../etc/passwd` — returns 400 (invalid queue name)
- [ ] `POST /api/admin/queue/drain` without `{ confirm: true }` — returns 400
- [ ] `POST /api/admin/queue/invalidaction` — returns 400
- [ ] Dashboard page renders, polling indicator visible, pauses when tab hidden (network tab shows no requests while hidden)
- [ ] `validate_config` called on RBAC registry after edit — no errors

**Phase review:**
- [ ] Code-reviewer agent has verified this phase
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] Documentation updated
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(observability): add queue management dashboard with live Redis polling and system-owner RBAC`
- [ ] Phase marked complete

---

### Phase 4: `queueJobHistory` config, model, and QueueManager write path
**Risk:** medium-high
**Success criteria:** A `queueJobHistory` record is created for every terminal job state (`completed`, `failed`, `throttled`). Records have a 14-day TTL index. The write path goes through the circuit breaker and is fire-and-forget (QueueManager job execution is never blocked). A `requestId` sparse index exists on the collection. Errors in the write path are logged but do not propagate. Admin historical view renders via `useDashboardData`. `queueJobHistory:*` is already in RBAC from Phase 3.

**DASHBOARD_CONTEXT_REFACTOR coordination:** The `queueJobHistory` admin view uses `useDashboardData`. If `DASHBOARD_CONTEXT_REFACTOR` has not yet landed, implement the view as a stub (page + route, no data) and wire `useDashboardData` after the refactor merges. Do not use the pre-refactor `useDashboardData` API if the refactor is already in a feature branch — coordinate merge order explicitly with the user before starting this phase.

**Commit message:** `feat(observability): add queueJobHistory config, model, TTL index, and QueueManager write path`

**File changes:**
| Action | File | What changes |
|---|---|---|
| skill | `new-config-category` skill | Invoke skill to scaffold `queueJobHistory` config, model registration, and all required touchpoints (`configs.ts`, `models.ts`, `DashboardContext.tsx`, `registry.ts`) |
| create | `apps/base-app/src/data/config/queueJobHistory/index.ts` | Config produced by skill. Fields: `jobId` (string), `queueName` (string), `status` (JobStatus — `"completed"|"failed"|"throttled"`), `tenantId` (ObjectId ref), `requestId` (string, nullable/sparse), `durationMs` (number), `error` (string, nullable — sanitized), `jobData` (object, sanitized — no PII), `returnValue` (object, sanitized), `completedAt` (Date). One record per terminal state (no updates — insert only). Lifecycle: `beforeNew` `addValue` hook sets `completedAt`, `tenantId` from `userTenant`, `source`. No `beforeUpdate` or `afterUpdate` — records are immutable. |
| create/modify | `apps/base-app/src/data/models/queueJobHistory.ts` | Model produced by (or guided by) skill. Indexes: compound `{ tenantId: 1, completedAt: -1 }` (primary query pattern), sparse `{ requestId: 1 }` (correlation lookups — sparse because requestId is nullable), TTL index `{ completedAt: 1 }` with `expireAfterSeconds: 1209600` (14 days). |
| modify | `apps/base-app/src/configs.ts` | Skill registers `queueJobHistory`. Call `validate_config` after. |
| modify | `apps/base-app/src/models.ts` | Skill registers model. Call `validate_config` after. |
| modify | `apps/base-app/src/context/DashboardContext.tsx` | Skill registers config in context. Call `validate_config` after. |
| modify | `packages/queue/src/QueueManager.ts` | `initialize()` signature extended to accept `models` parameter (the registered models map from `@moix197/db`). Worker event handlers for `completed`, `failed`, `error` call new private `_writeJobHistory(jobData, event)` method. |
| create | `packages/queue/src/writeJobHistory.ts` | Private helper. Captures `requestId = tryGetRequestContext()?.requestId` (from `@moix197/next-server`) SYNCHRONOUSLY before any await. Queue workers run outside a request scope, so `tryGetRequestContext()` will return `undefined` for most calls — that is correct behavior (records are written with no `requestId`, which is why the index is sparse). When a queue job is enqueued while inside a request scope (future enhancement: thread `requestId` into `BaseJobData` and re-enter the scope inside the worker), the captured `requestId` correlates the history record back to the originating API request. Sanitizes `job.data` via `sanitizeObject`. Sanitizes `job.returnvalue` via `sanitizeObject`. Truncates `error` message to 500 chars. Calls `circuitBreaker.execute(() => addItemToDb(...))` with the models injected at initialize time. The entire function is wrapped in a try/catch that logs warn on failure — never throws. Idempotency guard: check for existing record with same `jobId` before insert (use `getDataFromDb` with `{ jobId, status }` filter). |
| create | `apps/base-app/src/app/api/admin/queue-history/route.ts` | System-owner auth. Returns paginated `queueJobHistory` records via `getDataFromDb`. Filter by `tenantId`, optional `queueName`, `status`, date range. |
| create | `apps/base-app/src/app/dashboard/queue-history/page.tsx` | Thin page. Uses `useDashboardData("queueJobHistory", setHistory)` for system-level admin view. Stub if `DASHBOARD_CONTEXT_REFACTOR` not yet landed — see coordination note above. |
| create | `packages/queue/src/__tests__/writeJobHistory.test.ts` | Tests: happy path writes record, idempotency guard skips duplicate, PII stripped from job data, error truncated to 500 chars, circuit breaker open → no write (mock `circuitBreaker.execute`), thrown error inside execute is caught and logged (does not propagate), requestId captured from context |

**Steps:**
- [ ] Invoke `new-config-category` skill for `queueJobHistory`. Follow all skill-generated steps.
- [ ] After skill completes, call `validate_config { category: "queueJobHistory" }` — resolve any errors before continuing.
- [ ] Add TTL index and sparse `requestId` index to the model file (skill may not add these automatically — verify and add manually if needed).
- [ ] Extend `QueueManager.initialize()` to accept `models`. Check all existing callers of `initialize()` in the monorepo and update them to pass `models` (likely one caller in the app startup path).
- [ ] Write `writeJobHistory.ts`. Capture `requestId = tryGetRequestContext()?.requestId` synchronously on first line. Idempotency check via `getDataFromDb`. Circuit breaker wraps `addItemToDb`. Try/catch swallows all errors with `logger.warn`.
- [ ] Call `validateValuesFromDataModelAndReturnOnlyValidOnes` before each `addItemToDb` call in `writeJobHistory.ts`.
- [ ] Wire worker event handlers in QueueManager to call `writeJobHistory`.
- [ ] Create admin API route and page stub (or full page if refactor landed).
- [ ] Write tests for `writeJobHistory`. Use DI pattern — inject `getDataFromDb` and `addItemToDb` as parameters (do not import directly) so they can be replaced with `vi.fn()`.
- [ ] `pnpm test --filter @moix197/queue` — all pass.

**Edge cases:**
- `requestId` capture: `tryGetRequestContext()?.requestId` must be called BEFORE the first `await` inside `writeJobHistory`. After yielding, the AsyncLocalStorage context may no longer be active (fire-and-forget callers exit the run context). Capture to a local const immediately. Queue workers running outside any request scope receive `undefined` — that is correct; the model's `requestId` index is sparse for exactly this case.
- Fire-and-forget: the caller in QueueManager event handlers must NOT await `writeJobHistory`. Use `void writeJobHistory(...)` to make the intent explicit and suppress TypeScript's unhandled-promise warning.
- Circuit breaker state is module-level. In tests, call `resetForTesting()` in `beforeEach` to prevent state leak between test cases.
- TTL index: MongoDB TTL indexes are approximate (±60 seconds). Records may linger slightly past 14 days — this is acceptable.
- Idempotency: QueueManager `completed` event may fire more than once in edge cases (worker restart). The `jobId + status` check prevents duplicate records.
- `models` injection: if `QueueManager.initialize()` is called before models are registered (unlikely but possible in test environments), `writeJobHistory` must detect the missing models and log warn rather than throw.

**Verification:**
- [ ] Submit a test job to the queue. After completion, query `queueJobHistory` collection directly — record exists with correct `status`, `durationMs`, and no PII in `jobData`.
- [ ] Submit same job ID twice (simulate duplicate event). Query collection — only one record exists.
- [ ] Set `OBSERVABILITY_WRITES_ENABLED=false`. Submit job. Query — no record written. Reset env var.
- [ ] Open circuit breaker manually (call `execute` with a failing fn until threshold). Submit job. Query — no record, warn logged.
- [ ] `validate_config { category: "queueJobHistory" }` — no errors
- [ ] `pnpm test --filter @moix197/queue` — all pass

**Phase review:**
- [ ] Code-reviewer agent has verified this phase
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] Documentation updated
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(observability): add queueJobHistory config, model, TTL index, and QueueManager write path`
- [ ] Phase marked complete

---

### Phase 5: `userActivity` config, `observability` MiddlewareModule, client-side event tracking
**Risk:** medium-high
**Success criteria:** `userActivity` records are written for every API request that opts into observability via `routeConfig.observability` on `customApiHandler` (fire-and-forget, circuit-breaker-guarded). The `observability` module is implemented as a `MiddlewareModule<ObservabilityConfig>` with `after` and `error` hooks that fire after the route handler completes. Client-side `trackEvent` batches events and flushes them via `/api/analytics/track`. `runConfigActions` instrumentation captures `beforeNew`/`afterNew` hook timing. Update/delete hook sites are instrumented at their caller locations. `userActivity:*` already in RBAC from Phase 3.

**DASHBOARD_CONTEXT_REFACTOR coordination:** The `userActivity` admin view uses `useDashboardData`. Apply the same coordination rule as Phase 4: if the refactor has not yet landed, ship the page as a stub and wire data fetching after merge. Coordinate merge order with the user before starting.

**Scope decision — `runConfigActions` instrumentation:** `runConfigActions` in `packages/server-helpers/addValuesFromConfig.ts` (lines 578-608) processes only `beforeNew` and `afterNew` hooks. `beforeUpdate`, `afterUpdate`, and `afterDelete` are called at separate caller sites, not inside this function. This phase instruments `runConfigActions` for `beforeNew`/`afterNew` AND adds equivalent timing instrumentation at the caller sites for `beforeUpdate`, `afterUpdate`, and `afterDelete`. All hook types receive consistent observability. The caller sites are identified via `find_owner` before editing.

**Commit message:** `feat(observability): add userActivity config, observability MiddlewareModule, hook timing, and client event tracking`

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
| create | `apps/base-app/src/data/config/userActivity/index.ts` | Config produced by skill. Fields: `tenantId` (ObjectId, required), `userTenantId` (ObjectId, nullable — nullable because system-level events may not have a tenant-scoped user), `userId` (ObjectId), `category` (string), `action` (string — no `"view"` action; valid values: `"create"`, `"update"`, `"delete"`, `"customAction"`), `source` (string enum: `"server"\|"client"` — always set server-side; never accepted from request body), `requestId` (string, nullable, sparse index), `durationMs` (number, nullable), `metadata` (object, nullable), `recordedAt` (Date). Dual-purpose: system-owner analytics now, tenant-facing activity log later (Phase 6). ObjectId refs stored, not display names — display names are resolved at read time. |
| create/modify | `apps/base-app/src/data/models/userActivity.ts` | Model produced by/guided by skill. Indexes: compound `{ tenantId: 1, recordedAt: -1 }`, compound `{ userTenantId: 1, recordedAt: -1 }` (for tenant-facing future use), sparse `{ requestId: 1 }`. TTL: `{ recordedAt: 1 }` with `expireAfterSeconds: 7776000` (90 days). |
| modify | `apps/base-app/src/configs.ts` | Skill registers `userActivity`. `validate_config` after. |
| modify | `apps/base-app/src/models.ts` | Skill registers model. `validate_config` after. |
| modify | `apps/base-app/src/context/DashboardContext.tsx` | Skill registers in context. `validate_config` after. |
| create | `packages/observability/src/middleware/observabilityMiddleware.ts` | `MiddlewareModule<ObservabilityConfig>` named `"observability"`. `before(ctx, cfg)`: stash `cfg.category` and `cfg.action` on `ctx.state` under keys `observability.category` and `observability.action` so `after`/`error` hooks can read them; also capture `startedAt = ctx.startedAt` (set by runner). **`after(ctx, result, cfg)`** — note the parameter order matches the framework's `MiddlewareModule.after` signature in `packages/next-server/src/middleware/types.ts` (`(ctx, result, cfg)`); the runner at `packages/next-server/src/middleware/runner.ts` binds them in that order: compute `durationMs = Date.now() - startedAt`, call fire-and-forget `writeUserActivity({ requestId: ctx.requestId, tenantId: ctx.tenantId, userTenantId: ctx.userTenantId, category: cfg.category, action: cfg.action, source: "server", durationMs, metadata: cfg.meta })`. `error(ctx, err, cfg)`: same write with `metadata.error = sanitizeObject({ message: err.message, name: err.name })`. The module never throws — write errors are swallowed by `writeUserActivity`'s internal try/catch (consistent with the framework's invariant that `error`-hook secondary exceptions propagate, so a non-throwing `error` hook is mandatory here). |
| create | `packages/observability/src/middleware/writeUserActivity.ts` | Fire-and-forget helper (same pattern as `writeJobHistory`). Reads `requestId` from the arguments (captured by the middleware before any `await`). Circuit-breaker-guarded `addItemToDb`. Try/catch swallows all errors. Calls `validateValuesFromDataModelAndReturnOnlyValidOnes` before write. Idempotency: `requestId` + `category` + `action` uniqueness check (skip if record with same requestId already exists for this category+action). Accepts injected `addItemToDb` and `getDataFromDb` for testability. |
| modify | `packages/observability/src/server.ts` | Re-export `observabilityMiddleware` and `writeUserActivity`. |
| modify | `apps/base-app/src/lib/customApiHandler.ts` | Extend `buildExtraModules` to append `observabilityMiddleware` when `routeConfig?.observability` is present (mirrors the existing `authMiddleware` wiring pattern). No new public signature — the route's `observability` config is read off `routeConfig` and forwarded as the module's `cfg`. |
| modify | `packages/server-helpers/src/addValuesFromConfig.ts` | Wrap `runConfigActions` body with `trackDuration("runConfigActions:beforeNew", ...)` and `trackDuration("runConfigActions:afterNew", ...)`. Add `{ category, hookType }` to the meta. Identify `beforeUpdate`, `afterUpdate`, `afterDelete` caller sites via `find_owner` and add equivalent `trackDuration` wrappers at those locations. |
| create | `apps/base-app/src/lib/trackEvent.ts` | Client-side utility. Batches events (max 10) with a 5-second flush timer. Flushes on `visibilitychange` (page hidden). Sends to `/api/analytics/track` with `keepalive: true` on visibility flush. Silent failure — network errors are swallowed. Returns void. Exported as `trackEvent(name: string, props?: Record<string, unknown>): void`. Does NOT accept `tenantId`, `userTenantId`, or `source` — those are server-set. |
| create | `apps/base-app/src/app/api/analytics/track/route.ts` | Migrated to `routeConfig.auth` per the framework — `action: "create"`, `systemRoles: ["owner","user"]`, no per-category permission check (analytics writes are an opt-in self-report). Derives `tenantId` from `ctx.userTenant.tenantId._id` and `userTenantId` from `ctx.userTenant._id` — NEVER from request body. Server-sets `source: "client"`. Validates: max 50 events per request (rejects with 400 if exceeded). Strips `"view"` action if present. Validates `action` against allowlist. Writes via fire-and-forget `writeUserActivity` for each event. Returns `{ received: N }`. Rate limiting — `routeConfig.rateLimit: { strategy: "fixed-window", limit: 200, windowMs: 60_000, keyBy: ["userTenantId"] }` (per `rate-limit-package.md`). |
| create | `apps/base-app/src/app/dashboard/user-activity/page.tsx` | Thin page. Uses `useDashboardData("userActivity", setActivity)` for system admin view. Stub if `DASHBOARD_CONTEXT_REFACTOR` not landed. |
| create | `apps/base-app/src/app/api/admin/user-activity/route.ts` | System-owner auth via `routeConfig.auth` (`systemRoles: ["owner"]`, `requiredPermissions: ["userActivity:read"]`). Returns paginated `userActivity` records via `getDataFromDb`. Filters: `tenantId`, `category`, `action`, `source`, date range. |
| create | `packages/observability/src/__tests__/observabilityMiddleware.test.ts` | Tests: `after` writes a record with correct fields; `error` writes a record with sanitized error meta; `before` captures `category`/`action` onto `ctx.state` (verified by reading state in a downstream module); module never re-throws from `error`. |
| create | `packages/observability/src/__tests__/writeUserActivity.test.ts` | Tests: happy path, idempotency (same requestId+category+action skips write), `source` cannot be overridden by caller, no PII fields passed through, circuit breaker open → no write, error swallowed with warn log |
| create | `apps/base-app/src/__tests__/trackEvent.test.ts` | Tests: batches up to 10, flushes at 5s, flushes on visibilitychange, sends keepalive on visibility flush, silent failure on network error, does not send source/tenantId/userTenantId |

**Steps:**
- [ ] Invoke `new-config-category` skill for `userActivity`. Follow all skill-generated steps.
- [ ] Call `validate_config { category: "userActivity" }` after skill completes.
- [ ] Add TTL and sparse indexes to model (verify skill output, add manually if needed).
- [ ] Write `writeUserActivity.ts` with DI-injectable deps in `packages/observability/src/middleware/`.
- [ ] Write `observabilityMiddleware.ts` — `MiddlewareModule<ObservabilityConfig>` with `before` (state stash), `after` (success write), and `error` (failure write). Capture `ctx.requestId`, `ctx.tenantId`, `ctx.userTenantId` synchronously inside `after`/`error` BEFORE any `await` — the runner has already exited the active ALS scope by the time the fire-and-forget continuation runs.
- [ ] Write `trackEvent.ts` client utility. Use `useRef` for batch accumulation if inside a React context, or a module-level array if used outside React.
- [ ] Create `/api/analytics/track/route.ts` using `routeConfig.auth` + `routeConfig.rateLimit` (depends on `rate-limit-package.md` Phase 2 — memory-backed fixed-window MVP — being merged first; if rate-limit package not yet available, ship without rate limiting and add it in a follow-up PR rather than re-implementing the ad-hoc in-process counter that the rate-limit package replaces).
- [ ] Extend `apps/base-app/src/lib/customApiHandler.ts` — `buildExtraModules` appends `observabilityMiddleware` when `routeConfig?.observability` is set. Mirror the existing `authMiddleware` wiring pattern.
- [ ] Per migrated route that should record user activity, add `observability: { category, action }` to the route's `routeConfig`. Start with `/create`, `/update`, `/delete`, `/bulkUpdate` (the high-signal write routes) — read routes remain off observability for now to avoid record volume.
- [ ] Call `find_owner { symbol: "runConfigActions" }` to confirm all caller sites for update/delete hooks. Instrument each site with `trackDuration`.
- [ ] Wrap `runConfigActions` internals for `beforeNew`/`afterNew`.
- [ ] Create admin route and page stub (or full page if refactor landed).
- [ ] Write all tests. DI pattern for all DB function calls.
- [ ] `pnpm test` — all pass.
- [ ] `validate_config { category: "userActivity" }` — no errors.

**Edge cases:**
- `/api/analytics/track`: `source` MUST be set server-side, never from body. Even if the client sends `{ source: "server" }`, the field is overwritten. Use a destructure that explicitly excludes `source` from the body-parsed event object.
- Rate limiting on `/api/analytics/track`: handled by the `@moix197/rate-limit` package via `routeConfig.rateLimit` (see `rate-limit-package.md`). The 50-events-per-request limit in the route handler is an additional payload-size guard, separate from the request-count rate limit.
- `userTenantId` is nullable in the model. System-level events (written for system-owner routes whose `ctx.userTenant` may be absent) may not have a `userTenantId`. The write path must handle this — do not default to a placeholder ID.
- `trackEvent` on the client: if called before the DOM is ready (SSR context), it must be a no-op. Check for `typeof window !== "undefined"` before accessing `visibilitychange`.
- `runConfigActions` instrumentation: `trackDuration` re-throws errors. The existing `runConfigActions` callers may not be wrapping in try/catch themselves — verify and ensure error propagation behavior is unchanged. If `trackDuration` adds an error log and re-throws, that is acceptable (the caller already handles the thrown error).
- `action` field: no `"view"` action. The `observability` module never writes a record when `cfg.action` is `"view"` (the type already excludes it; this is a defensive runtime guard for callers that pass through `routeConfig` dynamically).
- **Routes without `routeConfig.observability` are silent.** Migration is opt-in per route. This is the deliberate adoption ramp — start with the write routes (`/create`, `/update`, `/delete`, `/bulkUpdate`) and expand based on signal value vs record volume.

**Verification:**
- [ ] Make an authenticated API call to a route with `routeConfig.observability` set. Query `userActivity` collection — record exists with correct `tenantId`, `userTenantId`, `category`, `action: "create"` (or appropriate), `source: "server"`, `requestId` matching the response's `X-Request-Id` header.
- [ ] Make an API call to a route WITHOUT `routeConfig.observability` — no `userActivity` record is written (opt-in invariant).
- [ ] Call `/api/analytics/track` with `{ events: [{ name: "button_click", source: "server" }] }` — source in stored record is `"client"` (server overrode it).
- [ ] Call `/api/analytics/track` with 51 events — returns 400.
- [ ] Call hook on a model update. Query `userActivity` — timing record with `hookType: "beforeUpdate"` exists.
- [ ] `validate_config { category: "userActivity" }` — no errors
- [ ] `pnpm test` — all pass

**Phase review:**
- [ ] Code-reviewer agent has verified this phase
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] Documentation updated
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(observability): add userActivity config, apiHandler instrumentation, hook timing, and client event tracking`
- [ ] Phase marked complete

---

### Phase 6: Future Enhancements (documented, not implemented)

This phase is a deferred backlog. No code is written here. Items are sized for awareness and sequencing only.

**Deferred items:**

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

### Phase 7: Final Verification
**Overall success criteria:** All phases complete, all tests pass, no CLAUDE.md invariants violated, all new configs validated, structured logging flows through every high-value path, health endpoint reflects real system state, queue dashboard operational, job history and user activity records written and queryable, client-side tracking functional.

**Steps:**
- [ ] Code-reviewer agent reviews entire change end-to-end across all phases
- [ ] Reviewer-driven changes reflected back into plan file
- [ ] `pnpm test` across all packages — zero failures
- [ ] `pnpm lint` — zero errors, `no-console` enforced in migrated directories
- [ ] `pnpm build` — zero TypeScript errors
- [ ] `validate_config { category: "queueJobHistory" }` — no errors
- [ ] `validate_config { category: "userActivity" }` — no errors
- [ ] `validate_config` on RBAC registry — no errors
- [ ] No CLAUDE.md invariants violated (checklist below):
  - [ ] All DB writes use `addItemToDb` / `updateItemFromDb` / `getDataFromDb`
  - [ ] All writes preceded by `validateValuesFromDataModelAndReturnOnlyValidOnes`
  - [ ] All new routes use `requireUserWithRole` with `category: "userTenants"` and `populate: { path: "tenantId" }`
  - [ ] No `console.*` in migrated directories
  - [ ] All buttons use `SolidButton`
  - [ ] No business logic in presentation components
  - [ ] All status values from `statusTypes.ts` (`JobStatusValues` now included)
  - [ ] All new models have compound index on `tenantId` + primary query field
  - [ ] All idempotency guards implemented and tested
  - [ ] `userTenantId` never confused with `userId` in auth or data paths
- [ ] Manual end-to-end test:
  - [ ] Submit queue job → check `/api/health` → check queue dashboard → check job history admin view
  - [ ] Make API call as authenticated user → check `userActivity` record with correct `requestId`
  - [ ] Click client-side tracked button → check `/api/analytics/track` receives batch → check `userActivity` record with `source: "client"`
  - [ ] Kill Redis → `/api/health` returns 503 → queue dashboard shows degraded state → circuit breaker opens after failures → `OBSERVABILITY_WRITES_ENABLED=false` kills all observability writes without affecting core functionality
- [ ] All phase checkboxes ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| `@moix197/observability` package API | `packages/observability/README.md` |
| `JobStatusValues` added to statusTypes | `packages/helpers/README.md` (API section) |
| `QueueManager` new query methods and `models` param | `packages/queue/README.md` |
| `observability` MiddlewareModule, `ObservabilityConfig` shape, `routeConfig.observability` usage | `packages/observability/README.md` and `packages/next-server/README.md` (MiddlewareModule subsection) |
| `customApiHandler` integration (already documented by framework) | `packages/next-server/README.md` |
| `trackEvent` client utility | `apps/base-app/README.md` (client utilities section) |
| `/api/health` enhanced response shape | `apps/base-app/README.md` (API section) |
| Queue management dashboard | `apps/base-app/README.md` (dashboard pages section) |
| `queueJobHistory` config | Auto-generated by `new-config-category` skill + `apps/base-app/README.md` |
| `userActivity` config | Auto-generated by `new-config-category` skill + `apps/base-app/README.md` |
| DASHBOARD_CONTEXT_REFACTOR coordination points | Inline comments in Phase 4 and Phase 5 page stubs |
| ESLint `no-console` overrides | Root `.eslintrc.js` inline comment explaining scope |

---

## Human Summary

**What this plan builds:** A layered observability system for the platform, delivered in six implementation phases plus a final verification gate.

**Why now:** The platform is approaching production launch with no structured logging, no request correlation, no job failure visibility, and no user behavior signal. When something breaks in production, there will be no way to diagnose it. This plan installs the scaffolding before that moment arrives.

**How the phases connect:**

Phase 1 creates the foundation — a shared `@moix197/observability` package with a thin logger, a PII sanitizer, a 3-state circuit breaker, and a duration tracker. Request-context (ALS) is owned by `@moix197/next-server` and consumed via `tryGetRequestContext()`; the observability package does not define its own ALS. Everything else depends on this. The package has a client-safe barrel (`index.ts`) and a server-only barrel (`server.ts`) to maintain the project's strict SSR/client boundary.

Phase 2 consumes the foundation by migrating the highest-signal console sites (queue workers, mailer, webhook handlers) to structured logs and enhancing the already-existing `/api/health` endpoint and its subroutes to reflect real system state (Mongo, Redis, circuit breaker). `requestId` propagation and the `X-Request-Id` response header are already provided by the API middleware framework's `requestId` built-in module — this plan reads from `tryGetRequestContext()` rather than implementing its own request-context store.

Phase 3 adds operational visibility for the job queue — a system-owner-only dashboard that reads live Redis state via a custom polling hook (deliberately not `useDashboardData`, because this is live Redis state, not config-driven MongoDB data). Destructive queue actions require explicit confirmation. Queue-name parameters are validated against a compile-time allowlist to prevent injection. RBAC is also updated in this phase to grant `queueJobHistory:*` and `userActivity:*` to system owners, so Phases 4 and 5 require no further registry edits.

Phase 4 makes job history durable — a `queueJobHistory` config category (created via the mandatory `new-config-category` skill) stores one record per terminal job state, with a 14-day TTL, PII-sanitized job data, and a sparse `requestId` index for correlation. The QueueManager write path is fire-and-forget and circuit-breaker-guarded, so a slow or failing database never blocks job execution.

Phase 5 closes the loop with user activity tracking — a `userActivity` config category records every API request (server-side, via the `observability` MiddlewareModule registered on `routeConfig.observability`) and every client interaction (via the `trackEvent` batching utility and `/api/analytics/track` endpoint). The instrumentation is opt-in per route: routes that should record activity declare `observability: { category, action }` on their `routeConfig`; routes without it stay silent. Hook execution timing is added to `runConfigActions` for `beforeNew`/`afterNew` AND at the caller sites for `beforeUpdate`/`afterUpdate`/`afterDelete` — all hook types receive consistent timing instrumentation.

Phase 6 documents deferred work: tenant-facing activity logs, external monitoring integrations (Sentry, Grafana, OpenTelemetry), additional domain configs (`emailEvents`, `webhookEvents`, `systemEvents`), and tenant fairness metrics. These are sized and sequenced but not implemented.

**Key trade-offs accepted:**

- Custom logger over pino: pino is the industry standard but adds a dependency and a configuration surface. The custom logger (~50 lines) produces compatible JSON output and can be replaced by pino without changing call sites. This is a deliberate starting point, not a permanent choice.
- Fire-and-forget observability writes: writes to `queueJobHistory` and `userActivity` are not awaited. This means some records may be lost if the process crashes between the write being dispatched and completing. The alternative — awaiting every write — would add latency to every API response and every job execution. The trade-off favors application performance over perfect observability completeness.
- Circuit breaker as a module-level singleton: this makes it globally shared across all observability write paths, which simplifies state management but means a failure spike in job history writes will also disable user activity writes. A per-category circuit breaker would be more precise but significantly more complex. Revisit if false positive suppression becomes a problem.
- `DASHBOARD_CONTEXT_REFACTOR` coordination: Phases 4 and 5 admin views are designed to work with a stub until the refactor lands. This is a deliberate sequencing choice to avoid building against an in-flux API.
- Rate limiting on `/api/analytics/track` is delegated to `@moix197/rate-limit` (`rate-limit-package.md`) rather than implemented ad hoc inside this plan. The originally-proposed in-process counter was the seed that spawned the rate-limit package — see that plan's Context section.

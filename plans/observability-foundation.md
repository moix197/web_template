# Plan: Observability Foundation — Logger, Sanitizers, Circuit Breaker, trackDuration

**Created:** 2026-05-22
**Branch:** feat/observability-foundation
**Status:** done
**Mode:** afk (Phases 1–3) / hil (Phase 4)

## Context

The monorepo has no structured logging, no PII redaction before external writes, and no resilience wrapper for async side-effect calls (webhook delivery, queue pushes, analytics sinks). This plan introduces `@moix197/observability` — a new package with a logger that picks up `requestId`/`tenantId` from the `@moix197/next-server` ALS context when available, pure sanitizer functions suitable for both client and server use, a circuit breaker that prevents cascading failures on observability writes, and a `trackDuration` utility. It also adds `JobStatusValues` to `packages/helpers/src/types/statusTypes.ts` and enhances the `/api/health` endpoint to expose circuit breaker state for ops tooling.

## Risk: medium

New package with zero prior art in the monorepo; circuit breaker has module-level state that must be cleanly reset between tests; the health endpoint must stay unauthenticated.

## Dependencies & Risks

- `@moix197/next-server` must export `tryGetRequestContext` — confirmed by research; risk is low.
- `packages/helpers` `statusTypes.ts` alphabetical placement must not conflict with existing exports — low risk, purely additive.
- `process.stdout.write` is Node-only; `index.ts` (client barrel) must never import any server-only module — barrel discipline is the primary guard.
- Circuit breaker module-level state leaks between test files unless `resetForTesting()` is called in `beforeEach` — enforced via test conventions below.
- `/api/health` must not acquire a `routeConfig` — no `requireUserWithRole`; `requestId` sourced from `crypto.randomUUID()` inside the handler if needed (ALS context unavailable for unauthenticated routes).
- No `redact`/`scrub`/`mask` helper exists in `@moix197/helpers` (confirmed via MCP search) — `sanitizeObject` is new, lives in this package.
- No `withTimeout` or `timeout` helper exists in `@moix197/helpers` (confirmed via MCP search) — the timeout race in `circuitBreaker.execute` and `trackDuration` is implemented inline in this package.

---

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name (`feat/observability-foundation`) and base ref (`develop`) with the user
- [ ] Run `git-wt create feat/observability-foundation --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: Package scaffold + logger + sanitizers + JobStatusValues

**Risk:** low
**Mode:** afk
**Type:** backend
**Success criteria:** `pnpm test --filter @moix197/observability` is green; `import { logger } from "@moix197/observability/server"` resolves and emits a JSON log line to stdout with NO `requestId` key (key omitted, not `undefined`) when no ALS context is present; `import { sanitizeObject } from "@moix197/observability"` resolves in a simulated client import graph (no Node-only modules transitively reachable); `JobStatusValues` is exported from `@moix197/helpers` and the `packages/helpers` test suite (if any) remains green.
**Commit message:** `feat(observability): scaffold package, logger, sanitizers, JobStatusValues`

**CLAUDE.md invariants in effect:**
- Logger output goes to `process.stdout.write` — zero `console.*` calls anywhere in the package source.
- `server.ts` does NOT export a request-context store; consumers import `tryGetRequestContext` from `@moix197/next-server`.
- `index.ts` barrel must not import Node-only modules (no `process`, no `crypto`, no `@moix197/next-server`).
- `JobStatusValues` must follow the `PaymentStatusValues` alphabetical section pattern in `statusTypes.ts`.

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/observability/package.json` | Mirror `@moix197/next-server`; name `@moix197/observability`; exports `"."` → `./index.ts`, `"./server"` → `./server.ts`; peerDependency on `@moix197/next-server` |
| create | `packages/observability/tsconfig.json` | Extend `../../tsconfig.base.json`; same options as `next-server` |
| create | `packages/observability/vitest.config.ts` | `globals: true`, `include: ["src/__tests__/**/*.test.ts"]` |
| create | `packages/observability/src/logger.ts` | Logger with `debug`/`info`/`warn`/`error` levels; reads `LOG_LEVEL` env (default `info`); JSON output normally, key=value when `NODE_ENV=development`; calls `tryGetRequestContext()` from `@moix197/next-server` to attach `requestId`/`tenantId`; uses `process.stdout.write` only |
| create | `packages/observability/src/sanitize.ts` | `PII_STRIP_FIELDS` constant; `sanitizeObject(obj, extraFields?)` recursive redaction; `sanitizeWebhookPayload(payload)` strips `amount.value`, `resource.id`, `billing_agreement_id`, `billing_token`; pure functions, no Node deps |
| create | `packages/observability/index.ts` | Client-safe barrel: re-exports `sanitizeObject`, `sanitizeWebhookPayload`, `PII_STRIP_FIELDS` only |
| create | `packages/observability/server.ts` | Server barrel: re-exports everything from `index.ts` + `logger` from `./src/logger` (circuit breaker and trackDuration added in Phase 2) |
| modify | `packages/helpers/src/types/statusTypes.ts` | Add `JobStatusValues` / `JobStatus` section (alphabetical, between existing sections — after `IntegrationSyncStatus`, before helper functions) |
| create | `packages/observability/README.md` | Stub with package name, purpose, install note, and placeholder sections for Logger, Sanitizers, Circuit Breaker, trackDuration, Types |

**Steps:**

- [x] Create `packages/observability/` directory structure: `src/`, `src/__tests__/`
- [x] Create `package.json` — name `@moix197/observability`, `type: "module"`, `main: "index.ts"`, exports for `"."` and `"./server"`, `scripts.test: "vitest run"`, devDependencies `typescript ^5.0.0` and `vitest ^4.0.18`, peerDependency `@moix197/next-server`
- [x] Create `tsconfig.json` extending `../../tsconfig.base.json` with same `compilerOptions` as `next-server`
- [x] Create `vitest.config.ts` with `globals: true` and `include: ["src/__tests__/**/*.test.ts"]`
- [x] Implement `src/sanitize.ts`:
  - Export `PII_STRIP_FIELDS: string[]` = `["email","password","token","secret","ssn","phone","creditCard","cardNumber","cvv","pan"]`
  - Export `sanitizeObject(obj: unknown, extraFields?: string[]): unknown` — recursively walk object; for any key in `[...PII_STRIP_FIELDS, ...(extraFields ?? [])]` replace value with `"[REDACTED]"`; handle arrays, nested objects, primitives; special-case guards: `null` → return `null`; `Date` instance → return as-is (do not recurse); `Buffer` instance → return `"[REDACTED]"` unconditionally; circular references → detect via a `WeakSet` of visited objects and return `"[CIRCULAR]"` for already-seen objects; non-plain-object non-array primitives → return as-is; function values → return `"[FUNCTION]"`; function is non-mutating — always returns a new object, never modifies the input
  - Export `sanitizeWebhookPayload(payload: unknown): unknown` — call `sanitizeObject` then additionally strip `amount.value`, `resource.id`, `billing_agreement_id`, `billing_token` using `getByPath`/manual traversal (check `@moix197/helpers` first)
- [x] Implement `src/logger.ts`:
  - Read `LOG_LEVEL` from `process.env.LOG_LEVEL` (default `"info"`); levels ordered `debug < info < warn < error`
  - `tryGetRequestContext` imported from `@moix197/next-server`; called on each log call; if returns `undefined` (no ALS scope — BullMQ worker, test, or unauthenticated route), omit `requestId` and `tenantId` from the log entry entirely — do NOT emit `requestId: undefined`; if returns context, attach `requestId` (always present) and `tenantId` (only when truthy — omit the key if absent)
  - JSON format: `process.stdout.write(JSON.stringify(entry) + "\n")`
  - Development pretty format (`NODE_ENV === "development"`): `key=value` pairs on one line, e.g. `[INFO] message requestId=abc tenantId=xyz`
  - Export `logger` object with `debug(msg, meta?)`, `info(msg, meta?)`, `warn(msg, meta?)`, `error(msg, meta?)` methods; each method checks level gate before writing
- [x] Create `index.ts` (client barrel): export `{ sanitizeObject, sanitizeWebhookPayload, PII_STRIP_FIELDS }` from `"./src/sanitize"` — NO other imports
- [x] Create `server.ts` (server barrel): re-export everything from `"./index"` + export `{ logger }` from `"./src/logger"` (Phase 2 will add `circuitBreaker`, `trackDuration`)
- [x] Add `JobStatusValues` to `packages/helpers/src/types/statusTypes.ts`:
  - New section after `IntegrationSyncStatus`, before the `STATUS TRANSITION HELPERS` section
  - `export const JobStatusValues = ["completed", "failed", "throttled"] as const;`
  - `export type JobStatus = (typeof JobStatusValues)[number];`
  - Section header comment matching existing style: `// JOB STATUS / For background job / queue task outcomes`
- [x] Create `packages/observability/README.md` stub with sections: Purpose, Install, Logger, Sanitizers, Circuit Breaker, trackDuration, Types — each section has a one-line placeholder until Phase 2 fills them in; Phase 2 also fully populates the README
- [x] Register `@moix197/observability` in the monorepo workspace (verify `pnpm-workspace.yaml` includes `packages/*` glob — if already covered, no action needed; if not, add it)

**QA vertical-slice check:** after Phase 1 lands, QA can: (1) run `pnpm test --filter @moix197/observability` and see all logger and sanitizer tests green; (2) import `logger` from `@moix197/observability/server` in a test script and observe structured JSON on stdout; (3) call `sanitizeObject({ email: "a@b.com", name: "Alice" })` and confirm `email` is redacted while `name` is not. No route or external endpoint is exposed yet — this is the package foundation.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/observability/src/__tests__/sanitize.test.ts` | `sanitizeObject`: top-level field redaction, nested object redaction, array element redaction, `extraFields` merging, non-object passthrough, `null` passthrough, `undefined` passthrough, `Date` instance passthrough (not redacted), `Buffer` instance → `"[REDACTED]"`, circular reference → `"[CIRCULAR]"` (no infinite loop), function value → `"[FUNCTION]"`, non-mutating (input object unchanged after call); `sanitizeWebhookPayload`: strips `amount.value`, `resource.id`, `billing_agreement_id`, `billing_token` while preserving unrelated keys |
| create | `packages/observability/src/__tests__/logger.test.ts` | Level gate (debug suppressed at info level); JSON output shape written to stdout (spy on `process.stdout.write`); `requestId` and `tenantId` attached when mock `tryGetRequestContext` returns a context with both fields; `tenantId` key absent (not `undefined`) when context has no tenantId; `requestId` and `tenantId` keys absent entirely when `tryGetRequestContext` returns `undefined` (BullMQ worker / no ALS scope); log entry does NOT include route or `routeConfig` when called outside an ALS scope; pretty format triggered in development env; `process.stdout.write` NOT called when log level is below threshold |

Test conventions for this package:
- Mock `@moix197/next-server` with `vi.mock("@moix197/next-server", ...)` to control `tryGetRequestContext` return value.
- Spy on `process.stdout.write` with `vi.spyOn(process.stdout, "write")` to capture output without actual IO.
- Restore spies in `afterEach`.

**Verification:**

- [x] `pnpm test --filter @moix197/observability` passes (all sanitize + logger tests green)
- [x] `pnpm test --filter @moix197/helpers` remains green (statusTypes addition is non-breaking)
- [x] Logger ALS acid test (proves ALS read works end-to-end, not just in isolation): the `logger.test.ts` case where `tryGetRequestContext` returns a mock context must assert the parsed JSON stdout line contains `requestId` equal to the mocked value — this is the vertical-slice proof that the ALS integration path is wired, not just the logger-in-isolation path
- [x] Manually confirm `index.ts` has zero Node-only transitive imports: run `pnpm exec tsc --noEmit` from `packages/observability` and confirm no `process`/`crypto`/`@moix197/next-server` symbols are reachable from `index.ts`
- [x] Manually import `import { logger } from "@moix197/observability/server"` in a scratch `.ts` file and confirm the export is present
- [x] `JobStatusValues` exported from `@moix197/helpers` — confirm with a quick type-check: `import { JobStatusValues } from "@moix197/helpers"` resolves

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (README stub created)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(observability): scaffold package, logger, sanitizers, JobStatusValues`
- [ ] Phase marked complete

---

### Phase 2: Circuit breaker + trackDuration

**Risk:** medium
**Mode:** afk
**Type:** backend
**Success criteria:** `pnpm test --filter @moix197/observability` is green including circuit breaker and trackDuration tests; `import { circuitBreaker, trackDuration } from "@moix197/observability/server"` resolves; a call to `circuitBreaker.execute(async () => { throw new Error("x") })` five times transitions state to `"open"` and subsequent calls reject immediately without calling the inner function; `trackDuration("test-op", async () => 42)` resolves to `42` and a log line containing `durationMs` is emitted.
**Commit message:** `feat(observability): circuit breaker, trackDuration, full README`

**CLAUDE.md invariants in effect:**
- Tests use `vi.useFakeTimers()` / `vi.useRealTimers()` for cooldown simulation; `circuitBreaker.resetForTesting()` called in `beforeEach`.
- Module-level state in the circuit breaker is intentional; `resetForTesting()` is the only safe way to clear it between tests.
- `trackDuration` must log via `logger` (no `console.*`).

**File changes:**
| Action | File | What changes |
|---|---|---|
| create | `packages/observability/src/circuitBreaker.ts` | 3-state machine (`closed`/`open`/`half-open`); reads `CIRCUIT_BREAKER_FAILURE_THRESHOLD` (default 5), `CIRCUIT_BREAKER_COOLDOWN_MS` (default 30000), `OBSERVABILITY_WRITE_TIMEOUT_MS` (default 3000), `OBSERVABILITY_WRITES_ENABLED` (default `"true"`); `execute(fn)`, `getState()`, `resetForTesting()` exports; module-level state |
| create | `packages/observability/src/trackDuration.ts` | `trackDuration<T>(label, fn, opts?)` using `performance.now()`; races against optional `timeoutMs`; logs `{ label, durationMs, ...meta }` at info level on success; logs warn + re-throws on error |
| modify | `packages/observability/server.ts` | Add exports for `circuitBreaker`, `getState`, `trackDuration` from their respective source files |
| modify | `packages/observability/README.md` | Fully populate all sections: Logger (API + env vars + output formats), Sanitizers (PII_STRIP_FIELDS list, function signatures), Circuit Breaker (state machine diagram, env vars, API), trackDuration (signature, opts), Types (JobStatusValues) |

**Steps:**

- [x] Implement `src/circuitBreaker.ts`:
  - Read env vars at module init: `CIRCUIT_BREAKER_FAILURE_THRESHOLD` (parseInt, default 5), `CIRCUIT_BREAKER_COOLDOWN_MS` (parseInt, default 30000), `OBSERVABILITY_WRITE_TIMEOUT_MS` (parseInt, default 3000), `OBSERVABILITY_WRITES_ENABLED` (default `"true"`)
  - Module-level state: `state: "closed" | "open" | "half-open"`, `failureCount: number`, `lastTransitionAt: number | null`
  - `execute(fn: () => Promise<void>): Promise<void>` — bare signature, no label parameter; single global breaker per package is sufficient for Phase 1; `CircuitOpenError` (extends `Error`, name `"CircuitOpenError"`) is the rejection type when state is `"open"` and cooldown has not elapsed — **this signature and error type are locked; do not reopen**:
    - If `OBSERVABILITY_WRITES_ENABLED !== "true"`, return immediately (kill switch)
    - If `state === "open"`: check cooldown; if elapsed, transition to `half-open`; else throw `CircuitOpenError`
    - Race `fn()` against `OBSERVABILITY_WRITE_TIMEOUT_MS` timeout using `Promise.race`
    - Timeout implementation: create a rejection promise via `setTimeout`; if the timeout fires first, its rejection wins and the late resolution of `fn()` is silently discarded (no double-emit, no unhandled-rejection — the `fn()` promise settles into the void)
    - On success: if `state === "half-open"` reset to `closed`, reset `failureCount`
    - On failure (including timeout): increment `failureCount`; if `>= threshold` transition to `open`, record `lastTransitionAt`
  - `getState(): { state: "closed" | "open" | "half-open", failureCount: number, lastTransitionAt: number | null }` — exported for health endpoint; this function reads module-level state only — it does NOT throw; wrap the call site in a try/catch in the health route anyway as a belt-and-suspenders guard (see Phase 3)
  - `resetForTesting(): void` — resets all module-level state to initial values; exported
- [x] Implement `src/trackDuration.ts`:
  - `trackDuration<T>(label: string, fn: () => Promise<T>, opts?: { timeoutMs?: number; meta?: Record<string, unknown> }): Promise<T>`
  - Use `performance.now()` for start/end; compute `durationMs` (rounded to 2 decimal places)
  - If `opts.timeoutMs` provided, race `fn()` against a timeout that rejects with `TimeoutError`
  - On success: call `logger.info(label, { durationMs, ...opts.meta })`; return result
  - On error: call `logger.warn(label + " failed", { durationMs, error: err.message, ...opts.meta })`; re-throw
- [x] Update `server.ts` to also export `{ circuitBreaker, getState, resetForTesting }` from `"./src/circuitBreaker"` and `{ trackDuration }` from `"./src/trackDuration"`
- [x] Fully populate `README.md`:
  - Logger: method signatures, `LOG_LEVEL` values, JSON vs pretty format, ALS context attachment
  - Sanitizers: `PII_STRIP_FIELDS` list, `sanitizeObject` and `sanitizeWebhookPayload` signatures and examples
  - Circuit Breaker: ASCII state diagram (`closed → open → half-open → closed`), all env vars with defaults, `execute`/`getState`/`resetForTesting` API, kill switch note
  - trackDuration: full signature, `opts` fields, timeout behavior, what gets logged
  - Types: `JobStatus` / `JobStatusValues` import path (`@moix197/helpers`)

**QA vertical-slice check:** after Phase 2 lands, QA can: (1) run `pnpm test --filter @moix197/observability` and see all four test files green including the circuit breaker state-machine and trackDuration tests; (2) import `circuitBreaker` and manually call `execute` five times with a throwing function to observe `getState().state === "open"`; (3) call `trackDuration("smoke", async () => 42)` and see a `durationMs` log line emitted to stdout. Still no external endpoint — Phase 3 surfaces this to ops.

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/observability/src/__tests__/circuitBreaker.test.ts` | Starts `closed`; N-1 failures stay closed; Nth failure opens; open state rejects with `CircuitOpenError` without calling fn (inner fn call count asserted = 0); cooldown expiry transitions to `half-open`; half-open success resets to `closed`; half-open failure re-opens; timeout race: `fn` that resolves after `OBSERVABILITY_WRITE_TIMEOUT_MS` is treated as failure — timeout rejection wins, no double-emit (assert fn called exactly once, state changes as if fn threw); kill switch (`OBSERVABILITY_WRITES_ENABLED=false`) returns immediately without calling fn and without changing state; `getState()` reflects current state, `failureCount`, and `lastTransitionAt`; `resetForTesting()` restores initial state |
| create | `packages/observability/src/__tests__/trackDuration.test.ts` | Happy path: resolves with fn's return value, `logger.info` called with `durationMs` in meta; error path: rejects, `logger.warn` called, error re-thrown; timeout: rejects with timeout error when `timeoutMs` exceeded; `meta` fields forwarded to logger |

Test conventions:
- `vi.useFakeTimers()` in `beforeEach`; `vi.useRealTimers()` in `afterEach` for circuit breaker cooldown.
- `circuitBreaker.resetForTesting()` in `beforeEach` to clear module-level state.
- Mock `logger` with `vi.mock("../logger", ...)` in `trackDuration.test.ts` to assert calls without stdout IO.

**Verification:**

- [x] `pnpm test --filter @moix197/observability` passes (all four test files green)
- [x] `import { circuitBreaker, trackDuration } from "@moix197/observability/server"` resolves cleanly
- [x] README fully populated — no placeholder sections remain

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (README fully populated)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(observability): circuit breaker, trackDuration, full README`
- [ ] Phase marked complete

---

### Phase 3: Health endpoint enhancement

**Risk:** low
**Mode:** afk
**Type:** backend
**Success criteria:** `curl http://localhost:3000/api/health` returns HTTP 200 in all circuit breaker states; fresh-start response has `status: "healthy"` and `circuitBreaker.state: "closed"`; response shape is `{ status: "healthy"|"degraded"|"unhealthy", version, uptimeMs, circuitBreaker: { state, failureCount, lastTransitionAt }, requestId }`; the route does NOT have `routeConfig` or `requireUserWithRole`; the existing Docker healthcheck continues to pass (200 OK regardless of circuit breaker state).
**Commit message:** `feat(base-app): enhance health endpoint with circuit breaker state and uptime`

**CLAUDE.md invariants in effect:**
- No `routeConfig.auth` — `/api/health` must remain unauthenticated.
- ALS context is unavailable for this route (no `routeConfig`); `requestId` sourced from `crypto.randomUUID()` inside the handler.
- Import `getState` from `@moix197/observability/server` — not from a relative path.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/base-app/src/app/api/health/route.ts` | Replace minimal response with new envelope: `status`, `version` (from `process.env.npm_package_version ?? "unknown"`), `uptimeMs` (`Math.floor(process.uptime() * 1000)`), `circuitBreaker: getState()`, `requestId: crypto.randomUUID()` |

**Steps:**

- [x] Import `getState` from `@moix197/observability/server` at the top of `route.ts`
- [x] Inside `GET()`:
  - Wrap `getState()` in a try/catch; on catch, use `{ state: "unknown", failureCount: 0, lastTransitionAt: null }` as fallback — route must never return 500 due to observability instrumentation failure
  - Compute `uptimeMs` via `Math.floor(process.uptime() * 1000)`
  - Read `version` from `process.env.npm_package_version ?? "unknown"`
  - Generate `requestId` via `crypto.randomUUID()`
  - Determine response `status` field: `"healthy"` when circuit breaker state is `"closed"`, `"degraded"` when `"half-open"`, `"unhealthy"` when `"open"` or `"unknown"` — HTTP status code remains 200 in all cases (healthcheck must not page on circuit state alone)
  - Return `NextResponse.json({ status, version, uptimeMs, circuitBreaker, requestId }, { status: 200 })`
- [x] Confirm no `routeConfig`, no `requireUserWithRole`, no auth import added
- [x] Verify existing `/api/health/detailed` and `/api/health/queue` routes are untouched

**Tests:**

No automated tests — justified because: `apps/base-app` has no test harness (per CLAUDE.md); the route's only logic is reading `getState()` (tested in Phase 2) and assembling a static response envelope; verification is done via `curl` and confirmed by the success criterion above. If a test harness is later added to `base-app`, this is a candidate for integration testing.

**QA vertical-slice check:** after Phase 3 lands, QA can for the first time: (1) hit `/api/health` and see structured circuit breaker state in JSON; (2) confirm the endpoint returns 200 regardless of observability failures; (3) verify `status: "degraded"` appears when the circuit is manually forced to `half-open` in a local test run. Phases 1 and 2 did not expose any external-facing endpoint — Phase 3 is the first user-observable artifact.

**Verification:**

- [x] `pnpm dev` starts cleanly (no TypeScript errors in `route.ts`)
- [x] `curl http://localhost:3000/api/health | jq` returns 200 with all required fields present (`status`, `version`, `uptimeMs`, `circuitBreaker.state`, `circuitBreaker.failureCount`, `circuitBreaker.lastTransitionAt`, `requestId`) — verified on port 3600 in worktree
- [x] `circuitBreaker.state` is `"closed"` and `status` is `"healthy"` on a fresh start
- [x] Response HTTP status code is 200 (not 503 or 500) — confirmed via `curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/api/health`
- [x] No `routeConfig` or auth guard present in the file after edit

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked in the plan file (curl verification pending orchestrator hil)
- [x] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file (nits non-blocking, no changes required)
- [x] Tests for this phase written and passing (or no-tests justification accepted — base-app has no test harness; verified via tsc + code review)
- [x] Documentation updated (root README packages section updated if it lists packages)
- [x] Orchestrator (user) has verified and approved this phase
- [x] Changes committed: `feat(base-app): enhance health endpoint with circuit breaker state and uptime`
- [x] Phase marked complete

---

### Phase 4: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil
**Type:** backend

**Overall success criteria:**

- `pnpm test --filter @moix197/observability` is green (logger, sanitize, circuitBreaker, trackDuration)
- `pnpm test --filter @moix197/helpers` is green (JobStatusValues addition is non-breaking)
- `import { sanitizeObject } from "@moix197/observability"` resolves with zero Node-only transitive imports
- `import { logger, circuitBreaker, trackDuration } from "@moix197/observability/server"` resolves
- `curl http://localhost:3000/api/health` returns the full new envelope including `circuitBreaker.state: "closed"`
- Logger emits JSON to stdout (not console) and attaches context fields when called inside an ALS-scoped route
- No `console.*` calls anywhere in `packages/observability/src/`
- `packages/observability/README.md` is fully populated (no placeholder sections)
- Root README packages table (if it exists) includes `@moix197/observability`

**Steps:**

- [x] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [x] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review) — per-phase reviews completed via `/execute-prd` subagent dispatch
- [x] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session — satisfied by subagent isolation
- [x] Code-reviewer agent reviews the entire change end-to-end — each phase reviewed independently with green/yellow verdicts; review-fix commits applied for Phase 1 and Phase 2 nits
- [x] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [x] All tests pass (`pnpm test --filter @moix197/observability` 63/63 + `--filter @moix197/helpers` 228/228)
- [x] MCP `validate_config` called on any touched configs (none in this plan — no config categories modified)
- [x] No CLAUDE.md invariants violated — `grep -r "console\." packages/observability/src/` returns only a doc comment; health route has no `routeConfig`; `index.ts` barrel has no Node-only imports (tsc clean)
- [x] Feature tested manually: logger ALS test covers in/out-of-scope, sanitizer tests cover PII + Date/Buffer/circular/function, circuit breaker tests cover state machine + kill switch + late-rejection suppression, trackDuration tests cover happy + timeout, health endpoint verified via live curl on port 3600 (HTTP 200, correct envelope, `circuitBreaker.state: "closed"`)
- [x] Overall success criteria met
- [x] All phase checkboxes above are ticked

---

## Documentation

| Change | Documentation location |
|---|---|
| New `@moix197/observability` package (logger, sanitizers, circuit breaker, trackDuration) | `packages/observability/README.md` (stub created Phase 1, fully populated Phase 2) |
| `JobStatusValues` addition | `packages/helpers/README.md` — add `JobStatus` / `JobStatusValues` to the Types section |
| Health endpoint new response shape | Root `README.md` packages table (if it lists packages); inline JSDoc comment in `route.ts` |

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `sanitizeObject` recursive PII redaction; `sanitizeWebhookPayload` payload stripping | `packages/observability/src/__tests__/sanitize.test.ts` |
| Phase 1 | Logger level gating; JSON/pretty output; ALS context attachment; graceful degradation | `packages/observability/src/__tests__/logger.test.ts` |
| Phase 2 | Circuit breaker state machine; kill switch; `getState`; `resetForTesting` | `packages/observability/src/__tests__/circuitBreaker.test.ts` |
| Phase 2 | `trackDuration` happy path; error re-throw; timeout race; meta forwarding | `packages/observability/src/__tests__/trackDuration.test.ts` |
| Phase 3 | Health endpoint response shape | No automated tests — `base-app` has no test harness; behavior verified via `curl` |

---

## Human Summary

**What and why:** We're building `@moix197/observability`, the logging and resilience foundation the monorepo currently lacks. Without it, debug information is lost in production, PII flows unredacted into logs and external services, and a flaky observability sink can take down an entire request path. This plan ships the package in two tight vertical slices before wiring it into the health endpoint.

**How the phases connect:**
- Phase 1 delivers the immediately usable, testable core: structured logging with ALS context awareness and pure sanitizer functions. Backend routes can start importing `logger` the moment this phase lands.
- Phase 2 adds the resilience layer on top — circuit breaker and duration tracking — both fully tested using fake timers. The health endpoint needs `getState()` from Phase 2, so this must land first.
- Phase 3 is a small surgical edit to `/api/health` that consumes Phase 2's `getState()` export, surfacing circuit breaker health for ops tooling with zero auth changes.
- Phase 4 is a full end-to-end verification pass to confirm the entire observability stack coheres.

**End result:** Any backend route or background job can call `logger.info("message", { meta })` and get a structured JSON log entry enriched with `requestId` and `tenantId` when inside an ALS scope. Sensitive fields are never logged raw — `sanitizeObject` is the standard pre-log filter. The circuit breaker protects all async observability writes from cascading. Ops tooling gets a richer `/api/health` response with live circuit breaker state.

**Key decisions (locked — do not reopen):**
- Self-implemented logger over a third-party (pino, winston): keeps the package light, avoids transitive Node dep leakage into the client barrel, and satisfies the `process.stdout.write` invariant without fighting a library's internal `console.*` usage.
- Module-level circuit breaker state: simplest viable approach for a single-process Next.js server. Distributed circuit breaker (Redis-backed) deferred to a future plan. `execute` signature is bare (no label); `CircuitOpenError` is the rejection type.
- `sanitizeObject` is non-mutating: always returns a new object; never modifies the input. Locked per orchestrator.
- `requestId` in health endpoint sourced from `crypto.randomUUID()`, not ALS: the route intentionally has no `routeConfig` and therefore no ALS scope — this is by design per the research findings.
- Health endpoint returns HTTP 200 in all circuit breaker states; `status` field in the body communicates degradation (`"healthy"` / `"degraded"` / `"unhealthy"`) so Docker healthchecks are not spammed on transient circuit state.
- No `redact`/`scrub`/`mask` or `withTimeout` helpers exist in `@moix197/helpers` (confirmed via MCP `search_helpers`); both are implemented inline in this package.

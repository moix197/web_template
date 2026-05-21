# Plan: `@moix197/rate-limit` — Reusable Rate-Limiting Package

**Created:** 2026-04-18
**Branch:** `feat/rate-limit-package`
**Status:** not started

> **Framework alignment (added 2026-05-21, via `API_MIDDLEWARE_FRAMEWORK.md` Phase 9):**
> This plan was written before the API middleware framework landed. The coupling point and import paths have moved:
> 1. **Coupling point** — Rate limiting attaches to `customApiHandler` via `routeConfig.rateLimit`, not as a second-arg option on `apiHandler`. The implementation is a `MiddlewareModule<RateLimitPolicy>` whose `before` hook calls `rateLimit(req, cfg)` and throws `RateLimitError` on limit hit. The error propagates to the framework's outer catch via the chain runner's error pass, which builds the 429 envelope. `apiHandler` itself is **not modified** by this plan.
> 2. **`UserFacingError` import** — sourced from `@moix197/next-server` (carved out of `@moix197/next-ui` in `API_MIDDLEWARE_FRAMEWORK.md` Phase 1). The `RateLimitError` subclass imports from `@moix197/next-server`, never from `@moix197/next-ui`.
> 3. **Response envelope + headers** — the framework's outer catch (`composeMiddleware` in `packages/next-server/src/middleware/compose.ts`) needs a small extension to honor `err.headers` on `RateLimitError` and propagate them onto the 429 response. This is the single framework-side touchpoint added by this plan.

---

## Context

`plans/OBSERVABILITY_PLAN.md` Phase 5 currently proposes an ad-hoc, in-process rate-limit counter scoped to `/api/analytics/track`. That approach is not reusable, is wrong in multi-instance deployments, and conflates observability with request-admission control. This plan extracts rate-limiting into a first-class shared package (`@moix197/rate-limit`) that any API route, webhook, or background job can opt into declaratively. The observability plan is then patched to reference this package rather than own the logic itself.

The platform's CLAUDE.md principle is explicit: shared packages are the primary abstraction layer. Rate-limiting is a cross-cutting concern that belongs in a package, not in route-local code.

**DRY confirmation:**
- `search_helpers "rate limit"` → 0 results
- `search_helpers "throttle"` → 0 results
- Repo-wide grep for `rateLimit`, `throttle`, `429`, `X-RateLimit`, `Retry-After` → 0 production hits
- `UserFacingError` confirmed at `packages/next-server/src/api/handlers/UserFacingError.ts` and exported from `packages/next-server/index.ts` (moved from `next-ui` in `API_MIDDLEWARE_FRAMEWORK.md` Phase 1) — safe to subclass
- Lua atomic counter precedent: `packages/queue/src/tenantFairness.ts` (`ACQUIRE_SLOT_LUA` uses `GET`+`INCR`+`EXPIRE`) — mirror this pattern

No status enums from `packages/helpers/src/types/statusTypes.ts` are needed. No new Mongo model, config category, or RBAC entry is required — `validate_config` is N/A for this plan.

---

## Data Types (canonical reference)

All downstream phases use these types. `packages/rate-limit/src/types.ts` is the source of truth; this section exists so implementers across phases share one mental model.

```ts
// Base policy — fields common to every strategy
interface RateLimitPolicyBase {
  limit: number;                  // max allowed events per window (fixed/sliding) or max bucket size (token-bucket)
  windowMs: number;               // window length in ms (fixed/sliding); ignored by token-bucket
  keyBy?: Array<"userTenantId" | "tenantId" | "ip" | "apiKey" | "route" | string>; // parts to compose into key
  key?: string;                   // explicit key override — when set, `keyBy` is ignored (used by webhook helper)
  prefix?: string;                // namespacing prefix (defaults to strategy name)
  observe?: boolean;              // default true for first week post-launch; when true, limit hits log but do not throw
}

// Discriminated union on `strategy`
type RateLimitPolicy =
  | (RateLimitPolicyBase & { strategy: "fixed-window" })
  | (RateLimitPolicyBase & { strategy: "sliding-window" })
  | (RateLimitPolicyBase & { strategy: "token-bucket"; burst: number; rate: number }); // rate = tokens per second

interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;                // epoch ms
  retryAfter: number;             // seconds (rounded up from resetAt - now)
}

interface RateLimitStore {
  get(key: string): Promise<{ count: number; expiresAt: number } | null>;
  increment(key: string, windowMs: number, amount?: number): Promise<{ count: number; expiresAt: number }>;
  // strategy-specific store operations are added as additional methods (sortedSetAdd, hashBucketOp) — see Phase 3
}

interface Clock { now(): number }                // injected everywhere for deterministic tests
interface RateLimitLogger { warn(msg: string, meta?: Record<string, unknown>): void }

interface RateLimitDeps {
  getRedis?: () => import("ioredis").Redis;     // defaults to @moix197/queue/server getRedisConnection
  isRedisHealthy?: () => Promise<boolean>;      // defaults to cached wrapper over @moix197/queue/server isRedisHealthy
  clock?: Clock;                                // defaults to { now: Date.now }
  logger?: RateLimitLogger;                     // defaults to createLogger() (see Phase 2 / 6)
  store?: RateLimitStore;                       // test override — bypasses Redis/memory resolution
  getRequestId?: () => string | undefined;      // optional — used for correlation in log entries
}

type WebhookSource = "paypal" | "mercadopago" | "gmail" | "generic";

interface WebhookRateLimitConfig {
  deriveKey(req: import("next/server").NextRequest): string;
  defaultPolicy: RateLimitPolicy;
}
```

**Key format (canonical):** `rl:v1:<strategy>:<prefix>:<parts-joined-by-":">`

- Parts are sanitized before joining: any `:` character is replaced with `%3A` (URL-encoded), any null byte is stripped, empty parts are replaced with `_` (preserving position). This prevents key-space collision attacks where a user-controlled field like `partValue = "other-user:bucket:999"` could be crafted to impersonate another bucket.

**429 response body (canonical):** `{ err: true, message: "Rate limit exceeded. Retry after ${retryAfter}s." }` — the `retryAfter` value appears both in the `Retry-After` header (as seconds) and in the message body (as human-readable seconds).

---

## Risk: Medium

New shared package inserted into the request path. Bad defaults or a latent Redis bug could throttle legitimate traffic or degrade all endpoints simultaneously. Mitigations baked into the design:

- Every policy is **opt-in per route** — no global middleware, no automatic enforcement
- `observe: true` default (recommended for the first week after a route enables rate-limiting) logs would-be rejections without returning 429. Phase 7's adoption guidance requires every route owner to flip `observe: false` in a follow-up PR after validation
- Kill switch via `RATE_LIMIT_ENABLED=false` env var short-circuits before any store access
- In-process fallback fails **open** (not closed) — if Redis and the fallback both misbehave, requests pass through rather than being denied
- Framework integration is purely additive — the `rateLimitMiddleware` module only fires when `routeConfig.rateLimit` is set; the existing 29 routes that opt out are untouched
- Health check result is cached with a 5-second TTL; only one request per 5s pays the `PING` round-trip, and EVAL failures fall back inline without a second round-trip

---

## Dependencies & Risks

- **`API_MIDDLEWARE_FRAMEWORK.md` is a prerequisite** (Phases 1–8). The framework provides `customApiHandler` as the middleware mount point, `RouteConfig` (which reserves `rateLimit?: unknown` as a loosely-typed slot — this plan's Phase 4 narrows it to `RateLimitPolicy` in `packages/next-server/src/middleware/types.ts`), `composeMiddleware` (which runs `before`/`after`/`error` hooks and builds the error envelope), and the `UserFacingError`/`resolveErrorStatus` primitives at their new home in `@moix197/next-server`. This plan does not modify `apiHandler` or `customApiHandler` beyond wiring `rateLimitMiddleware` into `buildExtraModules` (mirrors `authMiddleware`).
- `@moix197/queue` must export `getRedisConnection` and `isRedisHealthy` from `queue/server` — confirmed in `packages/queue/server.ts`; no change needed
- `@moix197/next-server` exports `UserFacingError` from its root barrel — verified post-Phase-1 of the framework; safe to subclass
- `@moix197/observability` is in parallel development (`plans/OBSERVABILITY_PLAN.md`) — Phase 6 of this plan integrates with it softly via dynamic import. The stderr fallback is introduced in Phase 2, so every phase is independently functional even if observability never lands
- Lua script atomicity requires Redis ≥ 2.6 (already met by BullMQ requirement). Lua `EVAL` is used in the same way as `packages/queue/src/tenantFairness.ts`
- In multi-instance deployments, the in-process `Map`-based fallback is **per-instance only** — limits are not globally enforced when Redis is unavailable. Documented in README as degraded mode
- `extractIp` trusts `x-forwarded-for` — deployment assumption is that the platform sits behind a trusted reverse proxy. An optional `RATE_LIMIT_TRUSTED_PROXY=true` env var gates use of the header; when unset, `extractIp` returns `req.ip` only (or `"unknown"`). README documents this trust boundary explicitly

---

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create the worktree.

**Steps:**
- [ ] Confirm branch name (`feat/rate-limit-package`) and base ref (`develop`) with the user
- [ ] Run `git-wt create feat/rate-limit-package --from develop --local`
- [ ] Verify worktree is active and on the correct branch; `git status` clean

**Phase review:**
- [ ] Worktree created and confirmed at the correct base commit
- [ ] Orchestrator (user) has verified and approved this phase

---

### Phase 1: Scaffold package + patch Observability Plan

**Risk:** Low — scaffolding and doc changes only; no runtime logic beyond the pure `composeKey`.

**Success criteria:**
- `packages/rate-limit/` exists with correct `package.json`, `tsconfig.json`, dual barrels (`src/index.ts` client-safe, `src/server.ts` backend), and stub modules for every other source file
- `composeKey` is fully implemented (pure, no I/O) with unit tests covering sanitization of `:` and null bytes
- Package is registered in `vitest.workspace.ts`
- `apps/base-app/tsconfig.json` path alias resolves `@moix197/rate-limit`
- `plans/OBSERVABILITY_PLAN.md` no longer contains in-process rate-limit logic; references `plans/RATE_LIMIT_PACKAGE.md`

**Commit message:** `feat(rate-limit): scaffold package, implement composeKey, patch observability plan`

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `packages/rate-limit/package.json` | Name `@moix197/rate-limit`, `type: "module"`, dual exports (`.` → `./src/index.ts`, `./server` → `./src/server.ts`), `peerDependencies`: `@moix197/queue`, `@moix197/helpers`, `@moix197/next-server` (for `UserFacingError` and the `MiddlewareModule`/`RouteConfig` types); `peerDependenciesMeta`: `@moix197/observability: { optional: true }`; dev deps: `vitest`, `typescript` |
| create | `packages/rate-limit/tsconfig.json` | Extends root base tsconfig; `composite: true`; includes `src/**/*` |
| create | `packages/rate-limit/src/index.ts` | Client-safe barrel — exports ONLY types and `composeKey` (pure, no Node builtins) |
| create | `packages/rate-limit/src/server.ts` | Backend barrel — re-exports all types + `rateLimit`, `rateLimitWebhook`, `extractIp`, `createRedisStore`, `createMemoryStore`, `RateLimitError` |
| create | `packages/rate-limit/src/types.ts` | All shared types per "Data Types" section above |
| create | `packages/rate-limit/src/composeKey.ts` | Full implementation: sanitizes `:` → `%3A`, strips null bytes, replaces empty parts with `_`; format `rl:v1:<strategy>:<prefix>:<parts>` |
| create | `packages/rate-limit/src/errors.ts` | Stub — exports `RateLimitError extends UserFacingError` skeleton (no header-building logic yet) |
| create | `packages/rate-limit/src/stores/memoryStore.ts` | Stub — `createMemoryStore()` throws `"not implemented"` |
| create | `packages/rate-limit/src/stores/redisStore.ts` | Stub — `createRedisStore(deps)` throws `"not implemented"` |
| create | `packages/rate-limit/src/strategies/fixedWindow.ts` | Stub — `fixedWindowStrategy` throws `"not implemented"` |
| create | `packages/rate-limit/src/strategies/slidingWindow.ts` | Stub |
| create | `packages/rate-limit/src/strategies/tokenBucket.ts` | Stub |
| create | `packages/rate-limit/src/rateLimit.ts` | Stub — exports `rateLimit(req, policy, deps?)` throws `"not implemented"` |
| create | `packages/rate-limit/src/webhookHelper.ts` | Stub |
| create | `packages/rate-limit/src/extractIp.ts` | Stub |
| create | `packages/rate-limit/src/logger.ts` | **Stub logger with stderr fallback implemented here in Phase 1** — `createLogger()` returns `{ warn: (msg, meta) => process.stderr.write(JSON.stringify({ level: "warn", msg, ...meta }) + "\n") }`. Phase 6 replaces the internals with dynamic import of observability, but the fallback path is real from day one |
| create | `packages/rate-limit/README.md` | Scaffold sections (filled incrementally): Overview, Installation, Quick Start (pending), Key Composition, Strategies (pending), Configuration, Redis Fallback callout, Webhook Integration (pending), Observability integration (pending), Planned Adoption (Phase 7) |
| create | `packages/rate-limit/src/__tests__/composeKey.test.ts` | Tests: happy-path format, `:` in parts is encoded, null bytes stripped, empty parts replaced with `_`, two distinct inputs cannot produce the same key |
| edit | `vitest.workspace.ts` | Add `packages/rate-limit` to the workspace array |
| edit | `apps/base-app/tsconfig.json` | Add `"@moix197/rate-limit": ["../../packages/rate-limit/src"]` to `paths` |
| ~~edit~~ | ~~`plans/OBSERVABILITY_PLAN.md`~~ | **Already aligned via `API_MIDDLEWARE_FRAMEWORK.md` Phase 9** — that phase rewrote OBSERVABILITY_PLAN's `/api/analytics/track` to use `routeConfig.rateLimit: { strategy: "fixed-window", limit: 200, windowMs: 60_000, keyBy: ["userTenantId"] }`. No edit needed in this phase. |

**Steps:**
- [ ] Before writing any code, call `mcp.search_helpers "key"` and `mcp.search_helpers "slug"` to confirm no existing key-composition helper exists in `@moix197/helpers` that `composeKey` should reuse
- [ ] Confirm `UserFacingError` import path: `import { UserFacingError } from "@moix197/next-server"` — verified present at `packages/next-server/index.ts` (moved from `next-ui` in `API_MIDDLEWARE_FRAMEWORK.md` Phase 1)
- [ ] Create directory tree and stub files
- [ ] Implement `composeKey.ts` in full — keep under 30 lines, extract `sanitizePart(part: string): string` helper for the `:` / null-byte / empty handling
- [ ] Implement `logger.ts` with the stderr fallback path (dynamic observability import is deferred to Phase 6 but the structure must support swapping)
- [ ] Write `composeKey.test.ts` with all sanitization cases covered
- [ ] Register package in `vitest.workspace.ts` and add path alias in `apps/base-app/tsconfig.json`
- [ ] ~~Edit `plans/OBSERVABILITY_PLAN.md`~~ — skipped; already aligned by `API_MIDDLEWARE_FRAMEWORK.md` Phase 9
- [ ] Scaffold `packages/rate-limit/README.md` with placeholder section headers — filled incrementally through Phases 2–8

**Verification:**
- [ ] `pnpm --filter @moix197/rate-limit build` exits 0
- [ ] `pnpm --filter @moix197/rate-limit test` passes (composeKey tests only; stubs excluded from coverage)
- [ ] Import `{ composeKey } from "@moix197/rate-limit"` in a Next.js client component compiles without bundler error (no Node builtins leaked through the client barrel)
- [ ] `grep -rn "in-process.*rate\|per-user rate limit" plans/OBSERVABILITY_PLAN.md` returns empty
- [ ] `grep "RATE_LIMIT_PACKAGE" plans/OBSERVABILITY_PLAN.md` returns at least one hit
- [ ] `grep -r "console\." packages/rate-limit/src/` returns empty

**Phase review:**
- [ ] Code-reviewer agent has verified this phase
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] Documentation updated (`packages/rate-limit/README.md` scaffold written)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(rate-limit): scaffold package, implement composeKey, patch observability plan`
- [ ] Phase marked complete

---

### Phase 2: MVP — fixed-window + stores + `RateLimitError` + core `rateLimit()` + tests

**Risk:** Medium. Redis Lua scripts and the in-process Map fallback are stateful; correct window math is critical. Wrong boundaries could over-throttle or silently allow unlimited traffic.

**Success criteria:**
- `rateLimit(req, { strategy: "fixed-window", limit: 200, windowMs: 60_000, keyBy: ["userTenantId"] })` works end-to-end with a fake Redis client and with the memory store
- `RateLimitError` carries `statusCode = 429` and a `headers` map with `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, `Retry-After`
- `RATE_LIMIT_ENABLED=false` short-circuits before any store call
- `observe: true` returns `{ allowed: true }` even when over limit; logger still records the would-be rejection
- Health check result is cached (5s TTL); `EVAL` failures fall back inline without a second round-trip
- Memory store uses **FIFO eviction** (documented, not mislabeled as LRU) with lazy TTL expiration on `get`
- Lua script results are defensively parsed — `nil`, error objects, or unexpected types trigger fail-open to memory fallback
- `rateLimit()` delegates to named helper functions: `resolveStore(deps)`, `dispatchStrategy(store, policy, key, clock)`, `buildErrorHeaders(result)` — each under 30 lines

**Commit message:** `feat(rate-limit): implement fixed-window strategy, redis + memory stores, RateLimitError, rateLimit entry point`

**File changes:**

| Action | File | What changes |
|---|---|---|
| implement | `packages/rate-limit/src/stores/memoryStore.ts` | Full FIFO-with-TTL Map implementation. `createMemoryStore(opts?: { maxEntries?: number })`. Lazy eviction on `get` (checks `expiresAt`). `maxEntries` default 10_000; on overflow, evict insertion-order oldest via `map.keys().next().value`. Documents per-instance limitation in JSDoc. Documents that eviction is FIFO (not true LRU) |
| implement | `packages/rate-limit/src/stores/redisStore.ts` | `createRedisStore(deps: { getRedis, isHealthy, fallback })`. Both `getRedis()` calls and `EVAL` calls wrapped in try/catch (covers sync throws and async rejections). On Redis error or unhealthy result, delegates to `fallback`. Lua result parsed defensively: expected shape `[count, expiresAt]`; anything else triggers fallback |
| implement | `packages/rate-limit/src/strategies/fixedWindow.ts` | Computes bucket start = `Math.floor(clock.now() / windowMs) * windowMs`; bucket key = `${key}:${bucketStart}`; `resetAt` = `bucketStart + windowMs`. Single responsibility: window math + store call |
| implement | `packages/rate-limit/src/errors.ts` | `RateLimitError extends UserFacingError`. Constructor `({ limit, remaining, resetAt, retryAfter })` sets `statusCode = 429`, message = `"Rate limit exceeded. Retry after ${retryAfter}s."`, builds `headers` map. `headers` is a public readonly field (NOT inherited from UserFacingError — it's a new field on the subclass; Phase 4 reads this field explicitly) |
| implement | `packages/rate-limit/src/rateLimit.ts` | `rateLimit(req, policy, deps?)` entry point. Function body ≤ 15 lines; delegates to these named helpers in the same file: `isEnabled()` (reads env var), `resolveStore(deps)` (Redis → memory fallback chain with cached health check), `dispatchStrategy(store, policy, key, clock)` (picks strategy by `policy.strategy`), `buildResult(count, policy, resetAt, clock)`, `buildErrorHeaders(result)`. `resolveStore` caches the health-check result for 5 seconds via a module-level `{ healthyUntil: number; healthy: boolean }` record |
| implement | `packages/rate-limit/src/logger.ts` | Promote the Phase 1 stub: if `deps.getRequestId` provided, include `requestId` in every log `meta`. Module-level cached logger factory that Phase 6 swaps to the dynamic observability import |
| create | `packages/rate-limit/src/__tests__/memoryStore.test.ts` | Tests: increments correctly, `maxEntries` eviction is FIFO, expired entries return 0 on next `get`, concurrent sync access is safe |
| create | `packages/rate-limit/src/__tests__/redisStore.test.ts` | Tests: sync throw from `getRedis()` → fallback invoked; Redis unhealthy → fallback invoked without `EVAL` attempted; `EVAL` returns `nil` → fallback invoked; `EVAL` returns `[5, 1700000000000]` → parsed and returned; async reject from `EVAL` → fallback invoked |
| create | `packages/rate-limit/src/__tests__/fixedWindow.test.ts` | Tests: counter resets at window boundary; `resetAt` equals `bucketStart + windowMs`; `remaining` computed correctly |
| create | `packages/rate-limit/src/__tests__/rateLimit.test.ts` | Tests: `RATE_LIMIT_ENABLED=false` bypasses all stores; `observe: true` returns `allowed: true` when over limit AND logger called; enforce mode throws `RateLimitError` with all 4 headers; cached health check → only first of 10 sequential calls pings Redis |
| edit | `packages/rate-limit/README.md` | Fill "Quick Start", "Redis Fallback" (degraded-mode callout), "Configuration" (env vars including `RATE_LIMIT_ENABLED` and `RATE_LIMIT_TRUSTED_PROXY`) |

**Steps:**
- [ ] Implement `memoryStore.ts` — name the eviction explicitly "FIFO" in code comments and JSDoc to prevent future confusion
- [ ] Implement `redisStore.ts` — both `try { const redis = deps.getRedis(); ... } catch` (sync) and `.catch` (async) must route to fallback; Lua script string is module-level const (not inlined per call); defensive parse of `EVAL` result with a helper `parseEvalResult(raw): [number, number] | null` — null triggers fallback
- [ ] Implement `fixedWindow.ts` — under 30 lines; window math extracted to `computeBucket(now, windowMs): { bucketStart, resetAt }` helper
- [ ] Implement `errors.ts` — `RateLimitError` constructor builds `headers` from the passed values; confirm the subclass does not shadow `statusCode` incorrectly
- [ ] Implement `rateLimit.ts` — the top-level function must read `if (process.env.RATE_LIMIT_ENABLED === "false") return { allowed: true, limit: policy.limit, remaining: policy.limit, resetAt: 0, retryAfter: 0 }` as the first line; delegate everything else to named helpers
- [ ] Implement the cached health check inside `resolveStore` — not as a new module; keep the cache scope minimal
- [ ] Write all tests using `vi.hoisted()` + `vi.mock()` pattern; inject fake Redis as `{ eval: vi.fn(), status: "ready" }`
- [ ] Fill in README sections for Quick Start, Redis Fallback, Configuration

**Edge cases addressed:**
- `composeKey` parts containing `:` or null bytes are sanitized (Phase 1)
- `deps.getRedis()` synchronous throw is caught and routed to fallback
- Lua `EVAL` returning `nil`, error, or unexpected type triggers fallback (fail-open)
- Memory store eviction is explicitly FIFO (documented; not mislabeled as LRU)
- Health check cached (5s) to avoid per-request PING round-trip on hot paths

**Verification:**
- [ ] `pnpm --filter @moix197/rate-limit test` exits 0 with all tests passing
- [ ] `pnpm --filter @moix197/rate-limit build` exits 0
- [ ] `grep -r "console\." packages/rate-limit/src/` returns empty
- [ ] `rateLimit.ts` top-level function body is ≤ 15 lines (helpers in same file can be longer but each ≤ 30)
- [ ] `RateLimitError` instantiated with `{ limit: 5, remaining: 0, resetAt: 1700000060000, retryAfter: 60 }` produces all 4 headers with correct values
- [ ] Test covering cached health check: 10 sequential `rateLimit()` calls produce exactly 1 `isRedisHealthy()` invocation within the 5s window

**Phase review:**
- [ ] Code-reviewer agent has verified this phase
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] Documentation updated (README Quick Start, Redis Fallback, Configuration sections)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(rate-limit): implement fixed-window strategy, redis + memory stores, RateLimitError, rateLimit entry point`
- [ ] Phase marked complete

---

### Phase 3: Sliding-window and token-bucket strategies + tests

**Risk:** Low-Medium. More complex window math than fixed-window, but fully contained within their own modules. Independent of Phase 4 — can ship before or after the framework integration.

**Ordering note:** Phase 4 depends only on Phase 2's `rateLimit()` entry point and `fixedWindow` strategy. Phase 3 can land before or after Phase 4 without conflict.

**Success criteria:**
- `slidingWindowStrategy` gives a more accurate remaining count than fixed-window at window boundaries (no cliff reset)
- `tokenBucketStrategy` allows bursts up to `burst` tokens and refills at `rate` tokens/second
- All three strategies satisfy the same `Strategy` interface — callers cannot tell which backend is being used
- Token-bucket Lua script uses `math.floor` for the stored token count (integer storage) and documents that `rate < 1 token/second` is the minimum meaningful rate; rates below that are rejected at policy-construction time with a descriptive error
- Sliding-window clock skew tolerance documented: instances within ±1 second drift produce correct limits; beyond that, window boundaries may admit slightly more requests than `limit`

**Commit message:** `feat(rate-limit): implement sliding-window and token-bucket strategies`

**File changes:**

| Action | File | What changes |
|---|---|---|
| implement | `packages/rate-limit/src/strategies/slidingWindow.ts` | Redis sorted-set approach via `EVAL` Lua script: `ZADD` new timestamp, `ZREMRANGEBYSCORE` to drop expired, `ZCARD` for count, `PEXPIRE` for key TTL — all atomic in one `EVAL`. Memory fallback: `Map<string, number[]>` timestamps, filter on access |
| implement | `packages/rate-limit/src/strategies/tokenBucket.ts` | Redis Hash approach via `EVAL`: read `tokens`/`lastRefill`, compute refill via `math.floor(min(burst, tokens + elapsed_s * rate))` — integer token storage, `PEXPIRE` for hash key. Memory fallback: same formula on plain object. Policy validation: reject `rate < 1` at construction with `RateLimitPolicyError` |
| create | `packages/rate-limit/src/strategies/shared.ts` | Extracted helpers if strategy files exceed 80 lines: `computeResetAt`, `evictExpiredTimestamps`, `computeRefill` |
| edit | `packages/rate-limit/src/types.ts` | Enforce `burst` and `rate` as required fields when `strategy: "token-bucket"` via the discriminated union (already in Data Types section above); add `RateLimitPolicyError` type |
| create | `packages/rate-limit/src/__tests__/slidingWindow.test.ts` | Tests: requests within window counted; requests outside evicted; no cliff reset at boundary; `resetAt` always in future; clock skew tolerance documented in test comment |
| create | `packages/rate-limit/src/__tests__/tokenBucket.test.ts` | Tests: burst of N allowed, N+1 blocked; tokens refill correctly over elapsed time (injected clock); `rate < 1` rejected at construction; integer floor applied correctly |
| edit | `packages/rate-limit/README.md` | Fill "Strategies" section with per-strategy semantics, use cases, and the token-bucket minimum-rate note |

**Steps:**
- [ ] Define `Strategy` interface in `types.ts` formally (if not already in Phase 2): `(store, policy, key, clock) => Promise<{ count: number; resetAt: number }>`
- [ ] Implement `slidingWindow.ts` — Redis Lua script writes atomically; memory path extracted to named helpers
- [ ] Implement `tokenBucket.ts` — Lua script uses `math.floor` on stored token count; policy validation at the strategy dispatch point in `rateLimit.ts` (throw `RateLimitPolicyError` if `policy.rate < 1`)
- [ ] Write tests with controllable `clock.now` via `vi.fn().mockReturnValue(timestamp)`
- [ ] Fill in README "Strategies" section

**Verification:**
- [ ] All strategy tests pass
- [ ] `grep -r "console\." packages/rate-limit/src/` returns empty
- [ ] Each strategy file ≤ 80 lines (helpers extracted to `shared.ts` if needed)
- [ ] `RateLimitPolicy` with `strategy: "token-bucket"` and no `burst`/`rate` fails at TypeScript compile time (discriminated union enforcement)
- [ ] Runtime rejection of `rate < 1` tested with expected error message

**Phase review:**
- [ ] Code-reviewer agent has verified this phase
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] Documentation updated (README Strategies section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(rate-limit): implement sliding-window and token-bucket strategies`
- [ ] Phase marked complete

---

### Phase 4: `rateLimitMiddleware` module + `composeMiddleware` header pass-through

**Risk:** Medium. The framework's `composeMiddleware` is on every routed route's critical path. The header-pass-through extension must preserve the existing error-envelope invariant for non-`RateLimitError` throws.

**Dependency:** Requires Phase 2 complete (`rateLimit()` entry + `fixedWindow` + `RateLimitError`). Does NOT require Phase 3.

**Success criteria:**
- Routes that do not set `routeConfig.rateLimit` still work identically (zero behavior change — the module is opt-in like every other framework module)
- Routes with `routeConfig.rateLimit: policy` call `rateLimit(req, policy)` from the module's `before` hook; on limit hit, the runner's error pass propagates `RateLimitError` to `composeMiddleware`'s outer catch, which returns 429 with correct headers and `{ err: true, message }` body
- `composeMiddleware`'s outer catch reads `err.headers` when `err instanceof RateLimitError` and merges them into the 429 envelope alongside the existing `X-Request-Id` stamp; **non-`RateLimitError` errors flow through `resolveErrorStatus` exactly as today** — no change to the existing envelope path
- `pnpm build --filter @moix197/next-server` and `pnpm build --filter base-app` both exit 0

**Commit message:** `feat(rate-limit): add rateLimitMiddleware module and header pass-through in composeMiddleware`

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `packages/rate-limit/src/middleware/rateLimitMiddleware.ts` | `MiddlewareModule<RateLimitPolicy>` named `"rateLimit"`. `before(ctx, cfg)`: `await rateLimit(ctx.req, cfg)` — throws `RateLimitError` on limit hit, which propagates naturally to the chain's error pass. No `after` or `error` hook needed (the throw is the signal; no cleanup). |
| edit | `packages/rate-limit/src/server.ts` | Re-export `rateLimitMiddleware` |
| edit | `packages/next-server/src/middleware/compose.ts` | Extend the outer catch in `composeMiddleware` so that when the chain's error pass produces a `UserFacingError` subclass with a `headers` field (i.e. `RateLimitError`), those headers are merged onto the response built from `resolveErrorStatus`. Implementation: after building the envelope, if `caughtErr instanceof UserFacingError && (caughtErr as any).headers` is a `Headers` or plain object, copy entries onto the response headers. **`resolveErrorStatus` itself is not changed** — only `composeMiddleware`'s envelope-builder honors the new field. |
| edit | `packages/next-server/index.ts` | No new export needed for the headers extension (it's internal to compose), but verify `UserFacingError` is exported (already is post-Phase-1 of the framework) |
| edit | `apps/base-app/src/lib/customApiHandler.ts` | `buildExtraModules`: when `routeConfig?.rateLimit` is present, append `rateLimitMiddleware` to the extra modules array (mirrors the existing `authMiddleware` wiring pattern). No new public signature — the route's `rateLimit` policy is read off `routeConfig` and forwarded as the module's `cfg`. |
| create | `packages/rate-limit/src/__tests__/rateLimitMiddleware.test.ts` | Tests: under limit → `before` returns, chain continues; over limit → `before` throws `RateLimitError` with 4 headers; `observe: true` → no throw, logger called; works when `cfg.deps?` injected (DI for store/clock/logger). |
| create | `packages/next-server/src/__tests__/middleware.compose.rateLimit.test.ts` | Integration test on the framework side: (1) a chain with a `rateLimit` module that throws `RateLimitError` produces a 429 response with `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, `Retry-After`, AND `X-Request-Id` headers (proves the framework's existing `X-Request-Id` stamp coexists with the new rate-limit headers); (2) a `UserFacingError` (no `headers` field) thrown from the same chain produces the standard envelope without any rate-limit headers (proves zero-impact on the non-rate-limit error path); (3) **adversarial case**: a `UserFacingError`-subclass throw whose `headers` map deliberately includes a stray `X-Request-Id` entry — assert the framework's stamped request id survives unchanged (locks the merge-order invariant against future header additions). |
| edit | `packages/next-server/README.md` | Document the `composeMiddleware` envelope's optional `err.headers` honoring; cross-reference `RATE_LIMIT_PACKAGE.md` as the canonical caller-side example |

**Steps:**
- [ ] Read `packages/next-server/src/middleware/compose.ts` end-to-end before editing — confirm where the outer catch builds the envelope from `resolveErrorStatus`
- [ ] Read `apps/base-app/src/lib/customApiHandler.ts` `buildExtraModules` and `withAuthDefaults` to mirror the same pattern for rate-limit
- [ ] Implement `rateLimitMiddleware.ts` — body ≤ 10 lines (`before` is a one-liner `await rateLimit(ctx.req, cfg)`)
- [ ] Implement the header-merge in `composeMiddleware`'s outer catch. Defensive read: `const headers = (caughtErr as any).headers; if (headers instanceof Headers) { for (const [k, v] of headers) response.headers.set(k, v); } else if (headers && typeof headers === "object") { for (const k of Object.keys(headers)) response.headers.set(k, String((headers as any)[k])); }`. **Place this BEFORE the existing `X-Request-Id` stamp**, so the framework's request id is the LAST header written and cannot be overwritten by a future `RateLimitError.headers` entry that accidentally includes `X-Request-Id`. The current rate-limit headers (`X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, `Retry-After`) do not collide today, but the ordering encodes the invariant for future header additions. (`Headers.set` semantics — later calls overwrite earlier ones — so the LAST writer wins.)
- [ ] Edit `customApiHandler.ts` — thread `rateLimitMiddleware` into `buildExtraModules`
- [ ] Write the framework-side integration test (`middleware.compose.rateLimit.test.ts`) to lock the header-merge behavior in place
- [ ] Write the package-side module test (`rateLimitMiddleware.test.ts`)
- [ ] Run `pnpm build --filter @moix197/next-server` and `pnpm build --filter base-app`
- [ ] Update `packages/next-server/README.md`

**Edge cases addressed:**
- Backward compatibility: existing routes without `routeConfig.rateLimit` continue to work unchanged — the module is not registered into `extraModules` when the field is absent
- Error invariant: non-`RateLimitError` errors flow through the existing `resolveErrorStatus` path; only `UserFacingError` subclasses with a `headers` field get additional headers merged
- Header conflict: rate-limit headers (`X-RateLimit-*`, `Retry-After`) do not collide with `X-Request-Id`; the merge order (framework stamps first, rate-limit headers second) is documented in the inline comment as defense against future header additions on either side
- `observe: true` mode: the policy's observe flag short-circuits before any throw — the `before` hook returns normally and the chain proceeds, with the would-be rejection logged

**Verification:**
- [ ] `pnpm --filter @moix197/next-server test` exits 0 (no regression on the existing 72 middleware tests; new integration test passes)
- [ ] `pnpm --filter @moix197/rate-limit test` exits 0
- [ ] `pnpm build --filter @moix197/next-server` exits 0
- [ ] `pnpm build --filter base-app` exits 0 — full app build, not just spot-check
- [ ] `grep -rn "apiHandler(" apps/base-app/src/app/api/ | grep -v "customApiHandler"` returns 0 (or an explicit list — direct `apiHandler` callers, if any, must remain unaffected since this plan no longer modifies `apiHandler`)
- [ ] New tests cover: route without `routeConfig.rateLimit` (baseline), route with policy under limit, route with policy over limit (429 + 4 headers + `X-Request-Id`), `observe: true`, non-`RateLimitError` thrown from a rate-limit-instrumented route (standard envelope, no rate-limit headers)

**Phase review:**
- [ ] Code-reviewer agent has verified this phase
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] Documentation updated (`packages/next-server/README.md`)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(rate-limit): add rateLimitMiddleware module and header pass-through in composeMiddleware`
- [ ] Phase marked complete

---

### Phase 5: Webhook helpers + IP extraction + tests

**Risk:** Low. Adds new helpers; does not modify any existing webhook routes. Adoption is deferred to Phase 7 (documentation-only) and separate follow-up PRs.

**Success criteria:**
- `rateLimitWebhook(req, { source: "paypal", ... })` derives a stable key from `paypal-transmission-id` (or first 16 chars of `paypal-auth-signature` as fallback)
- `rateLimitWebhook(req, { source: "mercadopago", ... })` derives a key from `extractIp(req)`
- `extractIp(req)` is a standalone exported helper with documented trust boundary: trusts `x-forwarded-for` only when `RATE_LIMIT_TRUSTED_PROXY=true` env var is set
- `WEBHOOK_CONFIGS` is a data-driven `Record<WebhookSource, WebhookRateLimitConfig>` — adding a source is a one-line map entry
- Security trade-off documented in README: for PayPal, the rate limit guards volume only; authenticity is enforced separately by PayPal signature verification. A malicious client sending novel transmission IDs gets fresh windows per ID — this is acceptable because signature verification rejects the request anyway

**Commit message:** `feat(rate-limit): add rateLimitWebhook helper and IP extraction utility`

**File changes:**

| Action | File | What changes |
|---|---|---|
| implement | `packages/rate-limit/src/extractIp.ts` | `extractIp(req): string`. If `process.env.RATE_LIMIT_TRUSTED_PROXY === "true"`: reads `x-forwarded-for` first entry, then `x-real-ip`. Otherwise: skips forwarded headers. Final fallback: `req.ip` (NextRequest), then `"unknown"` |
| implement | `packages/rate-limit/src/webhookHelper.ts` | `WEBHOOK_CONFIGS: Record<WebhookSource, WebhookRateLimitConfig>`:  paypal → `deriveKey` reads `paypal-transmission-id` or first 16 chars of `paypal-auth-signature`, default `fixed-window 300/min`; mercadopago → `extractIp(req)`, default `fixed-window 200/min`; gmail → constant `"gmail-push"`, default `fixed-window 60/min`; generic → `extractIp(req)`, default `fixed-window 100/min`. `rateLimitWebhook(req, { source, policy?, deps? })` merges caller policy over defaults, passes derived key as `policy.key` override, delegates to `rateLimit()` |
| edit | `packages/rate-limit/src/types.ts` | `WebhookSource` string literal union; `WebhookRateLimitConfig` interface (already in Data Types section) |
| edit | `packages/rate-limit/src/server.ts` | Export `rateLimitWebhook`, `extractIp`, `WEBHOOK_CONFIGS` |
| create | `packages/rate-limit/src/__tests__/webhookHelper.test.ts` | Tests: paypal uses transmission-id; paypal falls back to signature prefix when transmission-id absent; mercadopago uses IP; gmail uses constant; generic uses IP; caller policy overrides default |
| create | `packages/rate-limit/src/__tests__/extractIp.test.ts` | Tests: `RATE_LIMIT_TRUSTED_PROXY=true` trusts `x-forwarded-for` first entry (comma-separated list); `RATE_LIMIT_TRUSTED_PROXY` unset or false skips forwarded headers; `x-real-ip` fallback under trusted mode; `"unknown"` when all absent |
| edit | `packages/rate-limit/README.md` | Fill "Webhook Integration" section with per-source config, trust-boundary callout for `extractIp`, and the PayPal volume-vs-authenticity security note |

**Steps:**
- [ ] Implement `extractIp.ts` first (dependency of webhook helper); ≤ 20 lines
- [ ] Define `WEBHOOK_CONFIGS` as a `const` map
- [ ] Implement `rateLimitWebhook` — look up config, merge policy, build explicit `key`, delegate to `rateLimit()`
- [ ] Write tests with fake `NextRequest` via `new Request(url, { headers }) as NextRequest`
- [ ] Fill README "Webhook Integration" section including the trust-boundary and authenticity notes

**Edge cases addressed:**
- `x-forwarded-for` spoofing: opt-in via `RATE_LIMIT_TRUSTED_PROXY=true`; default skips the header
- PayPal transmission-id rotation: acknowledged; real protection is the signature verification in the webhook route itself
- MercadoPago has no signature today (per existing code); IP-keyed limit is the only available control

**Verification:**
- [ ] `pnpm --filter @moix197/rate-limit test` exits 0
- [ ] `extractIp` with `"203.0.113.1, 10.0.0.1"` and `RATE_LIMIT_TRUSTED_PROXY=true` returns `"203.0.113.1"`
- [ ] `extractIp` with same header and `RATE_LIMIT_TRUSTED_PROXY` unset returns `req.ip` or `"unknown"`
- [ ] `rateLimitWebhook({ source: "paypal" })` with missing transmission-id falls back to signature prefix
- [ ] `grep -r "console\." packages/rate-limit/src/` returns empty

**Phase review:**
- [ ] Code-reviewer agent has verified this phase
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] Documentation updated (README Webhook Integration)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(rate-limit): add rateLimitWebhook helper and IP extraction utility`
- [ ] Phase marked complete

---

### Phase 6: Soft observability integration

**Risk:** Low. Soft dependency via dynamic import; the stderr fallback from Phase 1 stays as the absolute final fallback.

**Prerequisite:** Phase 2's `logger.ts` already implements the stderr fallback. This phase replaces the factory internals with the dynamic observability import path.

**Success criteria:**
- When `@moix197/observability` is resolvable at runtime, `logger.warn` calls flow through its logger (and inherit `requestId` correlation from its AsyncLocalStorage)
- When it is not resolvable, falls back to the Phase 2 stderr JSON line (zero behavior regression)
- `getRequestId` from `@moix197/observability` is attempted — if present, attached to log `meta`; if absent, logger still works
- `@moix197/observability` appears only in `peerDependenciesMeta` (never `dependencies`)
- Logger is still DI-injectable for tests — `deps.logger` overrides the resolved logger

**Commit message:** `feat(rate-limit): integrate @moix197/observability softly with stderr fallback`

**File changes:**

| Action | File | What changes |
|---|---|---|
| edit | `packages/rate-limit/src/logger.ts` | Promote the stub: cached lazy resolver that tries `await import("@moix197/observability")` in a try/catch. On success, returns a logger delegating to `observability.logger.warn` and reads `observability.getRequestContext()?.requestId` for correlation. On failure, returns the Phase 1 stderr logger. Resolution is cached after first call to avoid repeated dynamic imports |
| edit | `packages/rate-limit/src/rateLimit.ts` | On limit hit (observe or enforce), pass `{ requestId: deps.getRequestId?.() }` in log meta — takes effect when observability is present and provides request context |
| create | `packages/rate-limit/src/__tests__/logger.test.ts` | Tests: dynamic import success → uses observability logger (mocked via `vi.mock`); dynamic import throw → falls back to `process.stderr.write` (spied via `vi.spyOn(process.stderr, "write")`); stderr output parseable as JSON; cached after first resolution (second call does not re-import) |
| edit | `packages/rate-limit/README.md` | Fill "Observability Integration" section: describes soft dependency, dynamic import, requestId correlation when present |

**Steps:**
- [ ] Edit `logger.ts` — use `let resolvedLogger: Promise<RateLimitLogger> | null = null` at module level for caching; `async function getLogger()` awaits the import and caches the result
- [ ] The dynamic import path: `const obs = await import("@moix197/observability").catch(() => null)`; if `obs?.logger`, use it; else stderr fallback
- [ ] Edit `rateLimit.ts` to pass `requestId` in meta (falls through silently when observability is absent or returns undefined)
- [ ] Write logger tests — `vi.mock("@moix197/observability", () => ({ logger: { warn: vi.fn() } }))` for success case; override with `vi.mock` that throws for the failure case
- [ ] Fill README "Observability Integration" section

**Verification:**
- [ ] `grep -r "console\." packages/rate-limit/src/` returns empty
- [ ] `grep "@moix197/observability" packages/rate-limit/package.json` shows only in `peerDependenciesMeta`
- [ ] Logger test asserts JSON validity of stderr output (`JSON.parse` succeeds)
- [ ] `pnpm --filter @moix197/rate-limit test` exits 0
- [ ] If `@moix197/observability` is deleted from the workspace, `rateLimit()` still works (manual verification by temporarily renaming the package folder and running a rate-limit test)

**Phase review:**
- [ ] Code-reviewer agent has verified this phase
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] Documentation updated (README Observability Integration)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `feat(rate-limit): integrate @moix197/observability softly with stderr fallback`
- [ ] Phase marked complete

---

### Phase 7: Deferred adoption — route list (documentation only)

**Risk:** None. Documentation only. No code changes.

**Purpose:** Canonical reference listing every route that should adopt `@moix197/rate-limit` once the package ships. Adoption for each route is a separate PR scoped to that route's owner.

**Commit message:** `docs(rate-limit): document future route adoption list`

**File changes:**

| Action | File | What changes |
|---|---|---|
| edit | `packages/rate-limit/README.md` | Add "Planned Adoption" section with the table below and the adoption-process note |

**Planned adoption table:**

| Route | Recommended strategy | Key composition | Notes |
|---|---|---|---|
| `api/analytics/track` | `fixed-window` | `userTenantId` | 200 req/min per user — original trigger for this package |
| `api/webhooks/paypal/route.ts` | `fixed-window` | `paypal-transmission-id` | Use `rateLimitWebhook({ source: "paypal" })`; real authenticity guard is signature verification |
| `api/webhooks/mercadopago/route.ts` | `fixed-window` | IP via `x-forwarded-for` (when trusted proxy) | Use `rateLimitWebhook({ source: "mercadopago" })` |
| `api/webhooks/gmail/push/route.ts` | `fixed-window` | global bucket `"gmail-push"` | Low-volume push notifications |
| `api/auth/[...nextauth]/route.ts` | `sliding-window` | IP + `tenantId` | Brute-force protection — conservative 10 req/min |
| `api/auth/send-magic-link/route.ts` | `sliding-window` | IP + destination email hash | Prevent magic-link spam |
| `api/payments/paypal/capture/route.ts` | `token-bucket` | `userTenantId` | Burst-tolerant; retries legitimate |
| `api/payments/paypal/create-order/route.ts` | `fixed-window` | `userTenantId` | 20 req/min |
| `api/payments/paypal/create-subscription/route.ts` | `fixed-window` | `userTenantId` | 10 req/min |
| `api/payments/checkout/route.ts` | `token-bucket` | `userTenantId` | Burst-tolerant; allow retry on payment failure |
| `api/upload/route.ts` | `token-bucket` | `userTenantId` | Large payloads; slow refill (1 token / 5s) |
| `api/import/route.ts` | `token-bucket` | `userTenantId` | Same rationale as upload |
| `api/pdf/extract-and-update/route.ts` | `fixed-window` | `userTenantId` | 5 req/min — CPU-intensive |
| `api/acceptinvite/route.ts` | `sliding-window` | IP | Prevent invite-link enumeration |
| `api/generateWorkspaceInvite/route.ts` | `fixed-window` | `userTenantId` | 20 invites/hour |

**Adoption-process note** (include verbatim in README):
> Each adoption is a separate PR. The route owner must audit the recommended strategy and limits against actual traffic patterns before enforcing. Start with `observe: true` for at least one week and monitor logs for false positives before flipping to `observe: false` in a follow-up PR. The `observe: true` state must never be committed to production configs without a dated follow-up task tracking the flip.

**Steps:**
- [ ] Add "Planned Adoption" section to `packages/rate-limit/README.md` with the table and process note
- [ ] Verify no route files are modified in this phase

**Verification:**
- [ ] `packages/rate-limit/README.md` contains the adoption table and the process note
- [ ] `git diff --stat` shows only `packages/rate-limit/README.md` modified in this phase

**Phase review:**
- [ ] Code-reviewer agent has verified this phase
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `docs(rate-limit): document future route adoption list`
- [ ] Phase marked complete

---

### Phase 8: Final verification

**Risk:** None. Verification only.

**Overall success criteria:** All items in the checklist below pass before the branch is merged.

**Steps:**

**Package integrity:**
- [ ] `pnpm --filter @moix197/rate-limit build` exits 0
- [ ] `pnpm --filter @moix197/rate-limit test` exits 0 — all written tests pass
- [ ] `pnpm --filter @moix197/next-server build` exits 0 (no regression from Phase 4's `composeMiddleware` header-merge extension)
- [ ] `pnpm --filter @moix197/next-server test` exits 0
- [ ] `pnpm build` (root, all packages) exits 0
- [ ] `pnpm test` (root, full suite) exits 0

**Code quality:**
- [ ] `grep -r "console\." packages/rate-limit/src/` returns empty
- [ ] No new `console.*` calls in `packages/next-server/src/middleware/compose.ts`
- [ ] No function in `packages/rate-limit/src/` exceeds 30 lines (excluding extracted helpers; `rateLimit.ts` top-level ≤ 15 lines)
- [ ] Every exported function name describes what it does (`composeKey`, `rateLimit`, `rateLimitWebhook`, `extractIp`, `createRedisStore`, `createMemoryStore`, three strategy functions, `rateLimitMiddleware`)

**Architecture invariants:**
- [ ] No direct Mongoose or `@moix197/db` import anywhere in `packages/rate-limit/`
- [ ] No import of Node builtins in `packages/rate-limit/src/index.ts` (client-safe barrel) — `composeKey` is truly pure
- [ ] `@moix197/observability` appears only in `peerDependenciesMeta` in `package.json`
- [ ] `RATE_LIMIT_ENABLED=false` env var bypass is tested and confirmed to short-circuit before any Redis or memory store call
- [ ] Non-`RateLimitError` errors still flow through the existing `resolveErrorStatus` path untouched in `composeMiddleware` — verified by the new framework-side integration test (`middleware.compose.rateLimit.test.ts`)
- [ ] No backend file imports `@moix197/next-ui` for `UserFacingError`, `apiHandler`, `sanitizeDbError`, or `resolveErrorStatus` — all sourced from `@moix197/next-server`

**Observability plan consistency:**
- [ ] `grep -n "in-process.*rate\|rate.*in-process\|per-user rate limit\|Map.*counter" plans/OBSERVABILITY_PLAN.md` returns empty
- [ ] `grep "RATE_LIMIT_PACKAGE" plans/OBSERVABILITY_PLAN.md` returns at least one hit

**Multi-instance documentation:**
- [ ] `packages/rate-limit/README.md` contains a callout stating: "When Redis is unavailable, the package falls back to a per-instance in-memory FIFO store. In multi-instance deployments this means limits are not globally enforced during Redis downtime. This is intentional degraded behavior — the package fails open, not closed."
- [ ] README also documents `RATE_LIMIT_TRUSTED_PROXY` trust boundary

**Backward compatibility:**
- [ ] Spot-check five representative routes (`api/create`, `api/update`, `api/delete`, `api/getData`, `api/webhooks/paypal/route.ts`) — all still compile with zero TypeScript errors and continue to work with no `routeConfig.rateLimit` set
- [ ] `customApiHandler(handlers)` without `routeConfig.rateLimit` produces no TypeScript error and behaves identically to pre-change

**Documentation:**
- [ ] `packages/rate-limit/README.md` has all sections filled: Overview, Installation, Quick Start, Key Composition, Strategies, Configuration, Redis Fallback callout, Webhook Integration, Observability Integration, Planned Adoption
- [ ] `packages/next-server/README.md` documents the `composeMiddleware` envelope's optional `err.headers` honoring (added in Phase 4 of this plan)

**Manual end-to-end test:**
- [ ] Enable `rateLimit` on a local scratch route with `limit: 2, windowMs: 10_000, observe: false`; hit it 3 times rapidly → third request returns 429 with all 4 headers
- [ ] Flip to `observe: true` → third request returns 200; stderr shows the would-be rejection log line
- [ ] Set `RATE_LIMIT_ENABLED=false` → third request returns 200 with no log line
- [ ] Stop Redis → requests still succeed with in-process fallback, per-instance; README callout accurate

**Phase review:**
- [ ] Code-reviewer agent has verified entire change end-to-end
- [ ] Reviewer-driven changes reflected back into this plan file
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Branch merged via `git-wt merge feat/rate-limit-package --into develop`
- [ ] Phase marked complete

---

## Documentation

| Change | Documentation location |
|---|---|
| Package overview, API, quick start | `packages/rate-limit/README.md` |
| Key format canonical spec (`rl:v1:<strategy>:<prefix>:<parts>`) | `packages/rate-limit/README.md` — Key Composition section |
| Multi-instance fallback limitation | `packages/rate-limit/README.md` — Redis Fallback callout |
| `observe: true` default and flip-to-enforce process | `packages/rate-limit/README.md` — Configuration + Planned Adoption note |
| `RATE_LIMIT_ENABLED` and `RATE_LIMIT_TRUSTED_PROXY` env vars | `packages/rate-limit/README.md` — Configuration section |
| `composeMiddleware` honors `err.headers` for `UserFacingError` subclasses (rate-limit headers pass through to 429 envelope) | `packages/next-server/README.md` — Middleware Framework section |
| `rateLimitMiddleware` module, `routeConfig.rateLimit` usage, `customApiHandler` wiring | `packages/rate-limit/README.md` — Quick Start + `packages/next-server/README.md` cross-reference |
| Webhook helper usage (`rateLimitWebhook`) and per-source config | `packages/rate-limit/README.md` — Webhook Integration section |
| Soft observability integration and fallback behavior | `packages/rate-limit/README.md` — Observability Integration section |
| Planned route adoption table | `packages/rate-limit/README.md` — Planned Adoption section (Phase 7) |
| Observability plan cross-reference | `plans/OBSERVABILITY_PLAN.md` — cross-ref added in Phase 1 |

Documentation is added as a step within each relevant phase, not as a separate phase.

---

## Human Summary

**What this plan builds.** A new shared backend package `@moix197/rate-limit` that any API route, webhook, or background job can opt into with a single option. Reuses the existing Redis singleton from `@moix197/queue`. Falls back to an in-process FIFO store when Redis is unavailable (explicitly degraded, documented, fails open). Supports three strategies out of the box: fixed-window (simplest, for analytics), sliding-window (accurate, for auth brute-force protection), and token-bucket (burst-tolerant, for payments and uploads). Pluggable via a `Strategy` interface so a fourth can be added without touching the core.

**Why now.** The observability plan was proposing an ad-hoc in-process rate-limit counter for `/api/analytics/track`. That solution is not reusable, is incorrect across multiple server instances, and conflates observability with request-admission control. Shared packages are the primary abstraction layer per CLAUDE.md, and rate-limiting is a textbook cross-cutting concern. Extracting it now means every future endpoint that needs throttling (payments, uploads, auth, invites) is a one-liner instead of a new ad-hoc implementation.

**How the phases connect.** Phase 1 scaffolds the package. Phase 2 ships the MVP — fixed-window strategy, both stores, `RateLimitError`, the `rateLimit()` entry point, and the stderr-backed logger — everything needed to unblock the analytics endpoint. Phase 3 adds sliding-window and token-bucket as independent strategies that can land before or after Phase 4. Phase 4 plugs into the API middleware framework: a new `rateLimitMiddleware` module is wired into `customApiHandler.buildExtraModules` (mirrors the `authMiddleware` pattern), and `composeMiddleware`'s outer catch is extended once to honor `err.headers` on `UserFacingError` subclasses so the 429 response carries the canonical 4 rate-limit headers alongside the framework's existing `X-Request-Id` stamp — `apiHandler` itself is not modified. Phase 5 adds webhook helpers with an explicit trust boundary for IP extraction (`RATE_LIMIT_TRUSTED_PROXY` env var). Phase 6 integrates with `@moix197/observability` softly via dynamic import, with the stderr fallback from Phase 1 as the absolute safety net. Phase 7 is a documentation-only adoption table covering 15 routes; each adoption is a separate follow-up PR by its route owner. Phase 8 is the final verification gate.

**Key trade-offs accepted.**
- **In-process fallback is per-instance, not globally correct.** In a multi-instance deployment, a Redis outage means limits are enforced per-instance. This is documented as degraded mode. The alternative (failing closed) would take the entire platform offline during Redis downtime — unacceptable.
- **`observe: true` default for newly-enabled routes.** Every adoption starts in observe mode so operators can validate limits against real traffic before enforcing. This requires a follow-up PR per route to flip to enforce mode — an explicit process cost we accept to avoid throttling legitimate traffic on day one.
- **Trust boundary for `x-forwarded-for`.** The package does not trust the header by default. Opt in via `RATE_LIMIT_TRUSTED_PROXY=true` only when the deployment actually sits behind a trusted reverse proxy. This is slightly less convenient than auto-trusting but prevents IP spoofing bypasses.
- **PayPal rate-limit keys on client-supplied transmission IDs.** A malicious client could rotate transmission IDs to get fresh windows. We accept this because PayPal signature verification (performed separately in the webhook route) rejects unauthenticated requests regardless. The rate-limit here guards volume, not authenticity.
- **Soft observability dependency.** The rate-limit package works with or without `@moix197/observability`. This adds a small amount of logger-resolution complexity but means the packages can land in either order and neither blocks the other.

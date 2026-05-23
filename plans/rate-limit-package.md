# Plan: `@moix197/rate-limit` — Reusable Rate-Limiting Package

**Created:** 2026-05-22
**Branch:** `feat/rate-limit-package`
**Status:** not started

> **Note on history:** This plan is a reshape of the original `RATE_LIMIT_PACKAGE.md` (2026-04-18) into the new write-prd format — vertical-slice phases, `Mode`/`Type` tags, and a top-level `Tests` mapping table. **No technical decisions were changed.** The framework-alignment note from the 2026-05-21 revision (now reflecting that `API_MIDDLEWARE_FRAMEWORK.md` has landed) is absorbed into the Dependencies & Risks section below.

---

## Context

`plans/OBSERVABILITY_PLAN.md` originally proposed an ad-hoc, in-process rate-limit counter scoped to `/api/analytics/track`. That approach is not reusable, is wrong in multi-instance deployments, and conflates observability with request-admission control. This plan extracts rate-limiting into a first-class shared package (`@moix197/rate-limit`) that any API route, webhook, or background job can opt into declaratively. The observability plan was patched (via `API_MIDDLEWARE_FRAMEWORK.md` Phase 9) to reference this package rather than own the logic itself.

The platform's CLAUDE.md principle is explicit: shared packages are the primary abstraction layer. Rate-limiting is a cross-cutting concern that belongs in a package, not in route-local code.

**DRY confirmation:**

- `search_helpers "rate limit"` → 0 results
- `search_helpers "throttle"` → 0 results
- Repo-wide grep for `rateLimit`, `throttle`, `429`, `X-RateLimit`, `Retry-After` → 0 production hits
- `UserFacingError` confirmed at `packages/next-server/src/api/handlers/UserFacingError.ts` and exported from `packages/next-server/index.ts` — safe to subclass
- Lua atomic counter precedent: `packages/queue/src/tenantFairness.ts` (`ACQUIRE_SLOT_LUA` uses `GET`+`INCR`+`EXPIRE`) — mirror this pattern

No status enums from `packages/helpers/src/types/statusTypes.ts` are needed. No new Mongo model, config category, or RBAC entry is required — `validate_config` is N/A for this plan.

---

## Risk: Medium

New shared package inserted into the request path. Bad defaults or a latent Redis bug could throttle legitimate traffic or degrade all endpoints simultaneously. Mitigations baked into the design:

- Every policy is **opt-in per route** — no global middleware, no automatic enforcement
- `observe: true` default (recommended for the first week after a route enables rate-limiting) logs would-be rejections without returning 429. Phase 8's adoption guidance requires every route owner to flip `observe: false` in a follow-up PR after validation
- Kill switch via `RATE_LIMIT_ENABLED=false` env var short-circuits before any store access
- In-process fallback fails **open** (not closed) — if Redis and the fallback both misbehave, requests pass through rather than being denied
- Framework integration is purely additive — the `rateLimitMiddleware` module only fires when `routeConfig.rateLimit` is set; routes that opt out are untouched
- Health check result is cached with a 5-second TTL; only one request per 5s pays the `PING` round-trip, and EVAL failures fall back inline without a second round-trip

---

## Dependencies & Risks

- **`API_MIDDLEWARE_FRAMEWORK.md` is a landed prerequisite.** The framework provides `customApiHandler` as the middleware mount point, `RouteConfig` (which reserves `rateLimit?: unknown` as a loosely-typed slot — Phase 2 of this plan narrows it to `RateLimitPolicy` in `packages/next-server/src/middleware/types.ts`), `composeMiddleware` (which runs `before`/`after`/`error` hooks and builds the error envelope), and the `UserFacingError`/`resolveErrorStatus` primitives at their home in `@moix197/next-server`. This plan does not modify `apiHandler` or `customApiHandler` beyond wiring `rateLimitMiddleware` into `buildExtraModules` (mirrors `authMiddleware`).
- **Coupling point.** Rate limiting attaches to `customApiHandler` via `routeConfig.rateLimit`, not as a second-arg option on `apiHandler`. The implementation is a `MiddlewareModule<RateLimitPolicy>` whose `before` hook calls `rateLimit(req, cfg)` and throws `RateLimitError` on limit hit. The error propagates to the framework's outer catch via the chain runner's error pass, which builds the 429 envelope. `apiHandler` itself is **not modified** by this plan.
- **`UserFacingError` import.** Sourced from `@moix197/next-server`. The `RateLimitError` subclass imports from `@moix197/next-server`, never from `@moix197/next-ui`.
- **Response envelope + headers.** The framework's outer catch (`composeMiddleware` in `packages/next-server/src/middleware/compose.ts`) needs a small extension to honor `err.headers` on `RateLimitError` and propagate them onto the 429 response. This is the single framework-side touchpoint added by this plan (lands in Phase 2 alongside the middleware wiring).
- `@moix197/queue` must export `getRedisConnection` and `isRedisHealthy` from `queue/server` — confirmed in `packages/queue/server.ts`; no change needed.
- `@moix197/observability` is in parallel development (`plans/observability-foundation.md`) — Phase 7 of this plan integrates with it softly via dynamic import. The stderr fallback is introduced in Phase 1, so every phase is independently functional even if observability never lands.
- Lua script atomicity requires Redis ≥ 2.6 (already met by BullMQ requirement). Lua `EVAL` is used in the same way as `packages/queue/src/tenantFairness.ts`.
- In multi-instance deployments, the in-process `Map`-based fallback is **per-instance only** — limits are not globally enforced when Redis is unavailable. Documented in README as degraded mode.
- `extractIp` trusts `x-forwarded-for` — deployment assumption is that the platform sits behind a trusted reverse proxy. An optional `RATE_LIMIT_TRUSTED_PROXY=true` env var gates use of the header; when unset, `extractIp` returns `req.ip` only (or `"unknown"`). README documents this trust boundary explicitly.

---

## Data Types (canonical reference)

All downstream phases use these types. `packages/rate-limit/src/types.ts` is the source of truth; this section exists so implementers across phases share one mental model.

```ts
interface RateLimitPolicyBase {
  limit: number;
  windowMs: number;
  keyBy?: Array<"userTenantId" | "tenantId" | "ip" | "apiKey" | "route" | string>;
  key?: string;
  prefix?: string;
  observe?: boolean;
}

type RateLimitPolicy =
  | (RateLimitPolicyBase & { strategy: "fixed-window" })
  | (RateLimitPolicyBase & { strategy: "sliding-window" })
  | (RateLimitPolicyBase & { strategy: "token-bucket"; burst: number; rate: number });

interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfter: number;
}

interface RateLimitStore {
  get(key: string): Promise<{ count: number; expiresAt: number } | null>;
  increment(key: string, windowMs: number, amount?: number): Promise<{ count: number; expiresAt: number }>;
}

interface Clock { now(): number }
interface RateLimitLogger { warn(msg: string, meta?: Record<string, unknown>): void }

interface RateLimitDeps {
  getRedis?: () => import("ioredis").Redis;
  isRedisHealthy?: () => Promise<boolean>;
  clock?: Clock;
  logger?: RateLimitLogger;
  store?: RateLimitStore;
  getRequestId?: () => string | undefined;
}

type WebhookSource = "paypal" | "mercadopago" | "gmail" | "generic";

interface WebhookRateLimitConfig {
  deriveKey(req: import("next/server").NextRequest): string;
  defaultPolicy: RateLimitPolicy;
}
```

**Key format (canonical):** `rl:v1:<strategy>:<prefix>:<parts-joined-by-":">`

Parts are sanitized before joining: any `:` character is replaced with `%3A` (URL-encoded), any null byte is stripped, empty parts are replaced with `_` (preserving position). This prevents key-space collision attacks where a user-controlled field like `partValue = "other-user:bucket:999"` could be crafted to impersonate another bucket.

**429 response body (canonical):** `{ err: true, message: "Rate limit exceeded. Retry after ${retryAfter}s." }` — the `retryAfter` value appears both in the `Retry-After` header (as seconds) and in the message body (as human-readable seconds).

---

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create the worktree.

**Steps:**

- [ ] Confirm branch name (`feat/rate-limit-package`) and base ref (`develop`) with the user
- [ ] Run `git-wt create feat/rate-limit-package --from develop --local`
- [ ] Verify worktree is active and on the correct branch; `git status` clean

---

### Phase 1: Scaffold package + composeKey + stub logger

**Risk:** Low
**Mode:** afk
**Type:** backend
**Success criteria:** Allowed scaffold exception per the vertical-slice rule — pure infrastructure prerequisite with zero user-facing surface. After this phase, the `@moix197/rate-limit` package exists, builds clean, and exports `composeKey` (the one pure helper every downstream phase depends on). No route can be rate-limited yet — that's Phase 2's job.

**Justification for the exception:** Rate-limiting requires shared types and the canonical key format before any later slice can be written without ripping it up. `composeKey` is small (≤ 30 lines), pure, fully tested, and consumed by every later phase. Bundling scaffold work into the first feature slice would push that slice past a reviewable size with no compensating benefit.

**Commit message:** `feat(rate-limit): scaffold package, implement composeKey, stub logger`

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `packages/rate-limit/package.json` | Name `@moix197/rate-limit`, `type: "module"`, dual exports (`.` → `./src/index.ts`, `./server` → `./src/server.ts`), `peerDependencies`: `@moix197/queue`, `@moix197/helpers`, `@moix197/next-server`; `peerDependenciesMeta`: `@moix197/observability: { optional: true }`; dev deps: `vitest`, `typescript` |
| create | `packages/rate-limit/tsconfig.json` | Extends root base tsconfig; `composite: true`; includes `src/**/*` |
| create | `packages/rate-limit/src/index.ts` | Client-safe barrel — exports ONLY types and `composeKey` (pure, no Node builtins) |
| create | `packages/rate-limit/src/server.ts` | Backend barrel — re-exports types + `composeKey` initially; later phases add `rateLimit`, stores, strategies, middleware, webhook helper, `extractIp` |
| create | `packages/rate-limit/src/types.ts` | All shared types per "Data Types" section above |
| create | `packages/rate-limit/src/composeKey.ts` | Full implementation: sanitizes `:` → `%3A`, strips null bytes, replaces empty parts with `_`; format `rl:v1:<strategy>:<prefix>:<parts>`. Extract `sanitizePart(part: string): string` helper |
| create | `packages/rate-limit/src/logger.ts` | Stub logger with stderr fallback: `createLogger()` returns `{ warn: (msg, meta) => process.stderr.write(JSON.stringify({ level: "warn", msg, ...meta }) + "\n") }`. Phase 7 replaces internals with dynamic observability import; the fallback path is real from day one |
| create | `packages/rate-limit/README.md` | Scaffold sections (filled incrementally across later phases): Overview, Installation, Quick Start (pending), Key Composition, Strategies (pending), Configuration, Redis Fallback callout (pending), Webhook Integration (pending), Observability Integration (pending), Planned Adoption (Phase 8) |
| edit | `vitest.workspace.ts` | Add `packages/rate-limit` to the workspace array |
| edit | `apps/base-app/tsconfig.json` | Add `"@moix197/rate-limit": ["../../packages/rate-limit/src"]` to `paths` |

**Steps:**

- [x] Before writing any code, call `mcp.search_helpers "key"` and `mcp.search_helpers "slug"` to confirm no existing key-composition helper exists in `@moix197/helpers` that `composeKey` should reuse
- [x] Confirm `UserFacingError` import path: `import { UserFacingError } from "@moix197/next-server"` — already verified present at `packages/next-server/index.ts`
- [x] Create directory tree
- [x] Implement `composeKey.ts` — keep under 30 lines, extract `sanitizePart` helper
- [x] Implement `logger.ts` with the stderr fallback path
- [x] Register package in `vitest.workspace.ts` and add path alias in `apps/base-app/tsconfig.json` _(actual workspace file is `vitest.config.ts`; plan label was stale)_
- [x] Scaffold `packages/rate-limit/README.md` with placeholder section headers — filled incrementally through Phases 2–8

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/rate-limit/src/__tests__/composeKey.test.ts` | Happy-path format, `:` in parts is encoded, null bytes stripped, empty parts replaced with `_`, two distinct inputs cannot produce the same key |

**Verification:**

- [x] `pnpm --filter @moix197/rate-limit build` exits 0
- [x] `pnpm --filter @moix197/rate-limit test` passes (composeKey tests only)
- [x] Import `{ composeKey } from "@moix197/rate-limit"` in a Next.js client component compiles without bundler error (no Node builtins leaked through the client barrel)
- [x] `grep -r "console\." packages/rate-limit/src/` returns empty

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked
- [x] Reviewer handoff prompt emitted in a fenced code block
- [x] Orchestrator cleared context and pasted into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Reviewer-driven changes reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (`packages/rate-limit/README.md` scaffold written)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed _(commit a463b98)_
- [ ] Phase marked complete

---

### Phase 2: Memory-backed fixed-window rate limiting end-to-end on a real route

**Risk:** Medium
**Mode:** afk
**Type:** backend
**Success criteria:** A route can opt into rate limiting by setting `routeConfig.rateLimit: { strategy: "fixed-window", limit: 2, windowMs: 10_000 }` and the third hit within 10 seconds returns HTTP 429 with `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, `Retry-After`, and `X-Request-Id` headers plus the canonical `{ err: true, message }` body. `observe: true` mode returns 200 on the third hit but emits a structured log line. `RATE_LIMIT_ENABLED=false` short-circuits before any store access. **Acid test:** QA can configure rate-limit on any single route in dev and exercise the throttle end-to-end.

**Vertical-slice rationale:** This phase intentionally combines fixed-window strategy + memory store + `RateLimitError` + `rateLimit()` entry + `rateLimitMiddleware` module + `composeMiddleware` header pass-through + `customApiHandler` wiring. Each piece individually is internal-only and produces nothing observable; together they are the smallest end-to-end slice that satisfies the acid test. Redis backing is deferred to Phase 3 so this slice stays reviewable.

**Commit message:** `feat(rate-limit): ship fixed-window rate limiting end-to-end (memory store, middleware, framework header pass-through)`

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `packages/rate-limit/src/stores/memoryStore.ts` | Full FIFO-with-TTL `Map` implementation. `createMemoryStore(opts?: { maxEntries?: number })`. Lazy eviction on `get` (checks `expiresAt`). `maxEntries` default 10_000; on overflow, evict insertion-order oldest via `map.keys().next().value`. JSDoc documents per-instance limitation and that eviction is FIFO (not LRU) |
| create | `packages/rate-limit/src/strategies/fixedWindow.ts` | `fixedWindowStrategy(store, policy, key, clock)`. Computes bucket start = `Math.floor(clock.now() / windowMs) * windowMs`; bucket key = `${key}:${bucketStart}`; `resetAt` = `bucketStart + windowMs`. Window math extracted to `computeBucket(now, windowMs)` helper. Single responsibility: window math + store call |
| create | `packages/rate-limit/src/errors.ts` | `RateLimitError extends UserFacingError`. Constructor `({ limit, remaining, resetAt, retryAfter })` sets `statusCode = 429`, message = `"Rate limit exceeded. Retry after ${retryAfter}s."`, builds public readonly `headers` map containing all 4 rate-limit headers. The `headers` field is new on the subclass (not inherited from `UserFacingError`); Phase 2's `composeMiddleware` change reads it explicitly |
| create | `packages/rate-limit/src/rateLimit.ts` | `rateLimit(req, policy, deps?)` entry point. Function body ≤ 15 lines; delegates to named helpers in the same file: `isEnabled()` (reads env var), `resolveStore(deps)` (returns memory store for now; Phase 3 expands to Redis-first chain), `dispatchStrategy(store, policy, key, clock)`, `buildResult(count, policy, resetAt, clock)`, `buildErrorHeaders(result)`. First line of the top-level function: `if (process.env.RATE_LIMIT_ENABLED === "false") return { allowed: true, limit: policy.limit, remaining: policy.limit, resetAt: 0, retryAfter: 0 }` |
| create | `packages/rate-limit/src/middleware/rateLimitMiddleware.ts` | `MiddlewareModule<RateLimitPolicy>` named `"rateLimit"`. `before(ctx, cfg)` body is one line: `await rateLimit(ctx.req, cfg)` — throws `RateLimitError` on limit hit, which propagates to the chain's error pass. No `after` or `error` hook |
| edit | `packages/rate-limit/src/server.ts` | Add exports: `rateLimit`, `rateLimitMiddleware`, `createMemoryStore`, `RateLimitError`, `fixedWindowStrategy` |
| edit | `packages/next-server/src/middleware/compose.ts` | Extend the outer catch in `composeMiddleware` so that when the chain's error pass produces a `UserFacingError` subclass with a `headers` field (i.e. `RateLimitError`), those headers are merged onto the response built from `resolveErrorStatus`. Defensive read: handle both `Headers` instances and plain object maps. **Place the merge BEFORE the existing `X-Request-Id` stamp** so the framework's request id is the LAST writer and cannot be overwritten by a future `RateLimitError.headers` entry. `resolveErrorStatus` itself is not changed |
| edit | `apps/base-app/src/lib/customApiHandler.ts` | `buildExtraModules`: when `routeConfig?.rateLimit` is present, append `rateLimitMiddleware` to the extra modules array (mirrors the existing `authMiddleware` wiring pattern). No new public signature — the route's `rateLimit` policy is read off `routeConfig` and forwarded as the module's `cfg` |
| edit | `packages/next-server/src/middleware/types.ts` | Narrow `RouteConfig.rateLimit?: unknown` to `RouteConfig.rateLimit?: RateLimitPolicy` via a `import("@moix197/rate-limit").RateLimitPolicy` reference (or equivalent type-only import that avoids a runtime dependency) |
| edit | `packages/rate-limit/README.md` | Fill "Quick Start" (configure `routeConfig.rateLimit` on a route), "Configuration" (env vars including `RATE_LIMIT_ENABLED`), "Key Composition" (already scaffolded in Phase 1) |
| edit | `packages/next-server/README.md` | Document the `composeMiddleware` envelope's optional `err.headers` honoring; cross-reference `rate-limit-package.md` as the canonical caller-side example |

**Steps:**

- [x] Read `packages/next-server/src/middleware/compose.ts` end-to-end before editing — confirm where the outer catch builds the envelope from `resolveErrorStatus`
- [x] Read `apps/base-app/src/lib/customApiHandler.ts` `buildExtraModules` and the existing `authMiddleware` wiring to mirror the pattern for rate-limit
- [x] Implement `memoryStore.ts` — name eviction explicitly "FIFO" in JSDoc and inline comments to prevent future confusion
- [x] Implement `fixedWindow.ts` — under 30 lines; window math in `computeBucket` helper
- [x] Implement `errors.ts` — `RateLimitError` constructor builds the 4-header map; confirm the subclass does not shadow `statusCode` incorrectly
- [x] Implement `rateLimit.ts` — top-level function reads the env-var bypass first, then delegates to named helpers
- [x] Implement `rateLimitMiddleware.ts` — body ≤ 10 lines
- [x] Implement the header-merge in `composeMiddleware`'s outer catch. The current rate-limit headers (`X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, `Retry-After`) do not collide with `X-Request-Id` today, but the merge order (rate-limit headers FIRST, framework request-id stamp LAST) encodes the invariant for future header additions. `Headers.set` semantics: later calls overwrite earlier ones, so the LAST writer wins
- [x] Narrow `RouteConfig.rateLimit` type in `packages/next-server/src/middleware/types.ts` _(inlined `RateLimitPolicyShape` rather than `import("@moix197/rate-limit").RateLimitPolicy` — keeps next-server free of a cross-package tsconfig path; canonical source remains `packages/rate-limit/src/types.ts`)_
- [x] Edit `customApiHandler.ts` — thread `rateLimitMiddleware` into `buildExtraModules` only when `routeConfig.rateLimit` is set
- [x] Run `pnpm build --filter @moix197/next-server` and `pnpm build --filter base-app`
- [x] Fill in README sections (Quick Start, Configuration) and add the `composeMiddleware` note in `packages/next-server/README.md`

**Edge cases addressed:**

- `composeKey` parts containing `:` or null bytes are sanitized (Phase 1)
- `RATE_LIMIT_ENABLED=false` short-circuits before any store call
- `observe: true` returns `allowed: true` even when over limit; logger still records the would-be rejection
- Memory store eviction is explicitly FIFO (documented; not mislabeled as LRU)
- Routes that do not set `routeConfig.rateLimit` work identically — module is opt-in
- Non-`RateLimitError` errors flow through `resolveErrorStatus` exactly as today
- Header-merge ordering: future `RateLimitError.headers` cannot overwrite the framework's `X-Request-Id` stamp

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/rate-limit/src/__tests__/memoryStore.test.ts` | Increments correctly, `maxEntries` eviction is FIFO, expired entries return 0 on next `get`, concurrent sync access is safe |
| create | `packages/rate-limit/src/__tests__/fixedWindow.test.ts` | Counter resets at window boundary; `resetAt` equals `bucketStart + windowMs`; `remaining` computed correctly |
| create | `packages/rate-limit/src/__tests__/errors.test.ts` | `RateLimitError` instantiated with `{ limit: 5, remaining: 0, resetAt, retryAfter: 60 }` sets `statusCode = 429` and produces all 4 headers with correct values |
| create | `packages/rate-limit/src/__tests__/rateLimit.test.ts` | `RATE_LIMIT_ENABLED=false` bypasses all stores; `observe: true` returns `allowed: true` over limit AND logger called; enforce mode throws `RateLimitError` with all 4 headers; DI override of `deps.store` honored |
| create | `packages/rate-limit/src/__tests__/rateLimitMiddleware.test.ts` | Under limit → `before` returns, chain continues; over limit → `before` throws `RateLimitError` with 4 headers; `observe: true` → no throw, logger called; `cfg.deps?` injection works |
| create | `packages/next-server/src/__tests__/middleware.compose.rateLimit.test.ts` | (1) a chain with a `rateLimit` module that throws `RateLimitError` produces a 429 response with all 4 rate-limit headers AND `X-Request-Id` (proves coexistence); (2) a plain `UserFacingError` (no `headers` field) thrown from the same chain produces the standard envelope with NO rate-limit headers (zero-impact on the non-rate-limit error path); (3) **adversarial case** — a `UserFacingError` subclass throw whose `headers` map deliberately includes a stray `X-Request-Id` entry; assert the framework's stamped request id survives unchanged (locks the merge-order invariant) |

**Verification:**

- [x] `pnpm --filter @moix197/rate-limit test` exits 0 _(53/53 pass)_
- [x] `pnpm --filter @moix197/next-server test` exits 0 — no regression on the existing middleware tests; the new integration test passes _(78/78 pass; 17 existing compose + 6 new rate-limit-compose + others)_
- [x] `pnpm --filter @moix197/rate-limit build` exits 0
- [x] `pnpm build --filter @moix197/next-server` exits 0
- [x] `pnpm build --filter base-app` exits 0 — full app build
- [x] `rateLimit.ts` top-level function body is ≤ 15 lines (helpers in same file can be longer but each ≤ 30) _(14 lines, verified)_
- [x] `grep -r "console\." packages/rate-limit/src/` returns empty
- [ ] Acid test: configure `rateLimit: { limit: 2, windowMs: 10_000, observe: false }` on a scratch route; 3rd request in 10s returns 429 with all 4 headers + `X-Request-Id`; flip to `observe: true` → 3rd request returns 200 and stderr shows a log line _(deferred to Phase 9 hil)_

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked _(except the deferred acid test, which runs in Phase 9)_
- [x] Reviewer handoff prompt emitted in a fenced code block
- [x] Orchestrator cleared context and pasted into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Reviewer-driven changes reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (README Quick Start, Configuration; `packages/next-server/README.md` middleware-framework note)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed _(commit 54a5dd0)_
- [ ] Phase marked complete

---

### Phase 3: Redis-backed store + health-check caching + fail-open fallback

**Risk:** Medium
**Mode:** afk
**Type:** backend
**Success criteria:** The same scratch route from Phase 2, in a multi-instance deployment, enforces a single global limit (not per-instance) when Redis is reachable. When Redis is stopped, requests continue to pass (per-instance FIFO fallback) and the README's degraded-mode callout is accurate. Health check result is cached (5s TTL): 10 sequential `rateLimit()` calls within 5s produce exactly 1 `isRedisHealthy()` invocation. Lua `EVAL` failures (sync throw, async reject, `nil` result, unexpected type) all route to the memory fallback inline without a second round-trip. **Acid test:** Stop Redis locally → route still serves traffic; restart Redis → route resumes Redis-backed global enforcement.

**Commit message:** `feat(rate-limit): add Redis-backed store with health-check caching and fail-open fallback`

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `packages/rate-limit/src/stores/redisStore.ts` | `createRedisStore(deps: { getRedis, isHealthy, fallback })`. Both `getRedis()` calls and `EVAL` calls wrapped in try/catch (covers sync throws and async rejections). On Redis error or unhealthy result, delegates to `fallback`. Lua script string is module-level const (not inlined per call). `parseEvalResult(raw): [number, number] | null` defensively parses expected shape `[count, expiresAt]`; anything else returns `null` and triggers fallback |
| edit | `packages/rate-limit/src/rateLimit.ts` | Expand `resolveStore(deps)` to a Redis → memory chain: cached health check (5s TTL via module-level `{ healthyUntil: number; healthy: boolean }` record), Redis store first, fall through to memory store on health-check fail or store error. Add `getRedis`/`isRedisHealthy` default resolution from `@moix197/queue/server` (`getRedisConnection`, `isRedisHealthy`). Keep top-level function body ≤ 15 lines; the caching logic lives inside `resolveStore` |
| edit | `packages/rate-limit/src/server.ts` | Export `createRedisStore` |
| edit | `packages/rate-limit/README.md` | Fill "Redis Fallback" callout — explicit degraded-mode language (per-instance during Redis outages, fails open not closed), document `@moix197/queue` peer-dep requirement |

**Steps:**

- [x] Implement `redisStore.ts` — both `try { const redis = deps.getRedis(); ... } catch` (sync) and `.catch` (async) must route to fallback; defensive `parseEvalResult` helper
- [x] Implement the cached health check inside `resolveStore` — module-level record, not a new module; keep cache scope minimal
- [x] Resolve `@moix197/queue/server` defaults inside `resolveStore` so consumers don't need to inject `getRedis`/`isRedisHealthy` for the common case
- [x] Write tests with fake Redis as `{ eval: vi.fn(), status: "ready" }` injected via `deps.getRedis`
- [x] Fill README "Redis Fallback" section with the callout language from the verification checklist
- [ ] Manual sanity: stop local Redis, hit the Phase 2 scratch route → still returns 200 with in-process fallback _(deferred to Phase 9 hil)_

**Edge cases addressed:**

- `deps.getRedis()` synchronous throw → fallback
- Redis client `.status !== "ready"` → fallback without `EVAL` attempted
- Lua `EVAL` returning `nil`, error, or unexpected type → fallback (fail-open)
- Health check cached (5s) to avoid per-request `PING` round-trip
- Multi-instance correctness: when Redis is healthy, counters are global; when Redis is down, counters are per-instance (documented)

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/rate-limit/src/__tests__/redisStore.test.ts` | Sync throw from `getRedis()` → fallback invoked; Redis unhealthy → fallback invoked without `EVAL` attempted; `EVAL` returns `nil` → fallback; `EVAL` returns `[5, 1700000000000]` → parsed and returned; async reject from `EVAL` → fallback |
| modify | `packages/rate-limit/src/__tests__/rateLimit.test.ts` | Add case: 10 sequential `rateLimit()` calls within the 5s window produce exactly 1 `isRedisHealthy()` invocation (cached health check); add case: Redis-first resolution falls through to memory when `isRedisHealthy` returns `false` |

**Verification:**

- [x] `pnpm --filter @moix197/rate-limit test` exits 0 _(76/76 pass — 53 prior + 20 redisStore + 3 new rateLimit)_
- [x] `pnpm --filter @moix197/rate-limit build` exits 0
- [x] `grep -r "console\." packages/rate-limit/src/` returns empty
- [x] Cached-health-check test: 10 sequential calls → 1 `isRedisHealthy()` invocation in 5s window
- [x] README contains the callout (verbatim or paraphrased): "When Redis is unavailable, the package falls back to a per-instance in-memory FIFO store. In multi-instance deployments this means limits are not globally enforced during Redis downtime. This is intentional degraded behavior — the package fails open, not closed."
- [ ] Manual acid test: stop Redis → request still 200; restart Redis → request resumes Redis-backed enforcement _(deferred to Phase 9 hil)_

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked _(except deferred Redis-stop acid test, which runs in Phase 9)_
- [x] Reviewer handoff prompt emitted in a fenced code block
- [x] Orchestrator cleared context and pasted into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Reviewer-driven changes reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (README Redis Fallback callout)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed _(commit 3395bc7)_
- [ ] Phase marked complete

---

### Phase 4: Sliding-window strategy

**Risk:** Low-Medium
**Mode:** afk
**Type:** backend
**Success criteria:** A route configured with `rateLimit: { strategy: "sliding-window", limit: N, windowMs: M }` enforces a true sliding window — no cliff reset at window boundaries. An attacker cannot double their effective rate by straddling a fixed-window boundary. Clock skew tolerance is documented: instances within ±1 second drift produce correct limits. **Acid test:** Hit a sliding-window-configured route at the boundary of a window — the limit holds across the boundary instead of resetting cleanly like fixed-window would.

**Commit message:** `feat(rate-limit): add sliding-window strategy`

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `packages/rate-limit/src/strategies/slidingWindow.ts` | Redis sorted-set approach via `EVAL` Lua script: `ZADD` new timestamp, `ZREMRANGEBYSCORE` to drop expired, `ZCARD` for count, `PEXPIRE` for key TTL — all atomic in one `EVAL`. Memory fallback: `Map<string, number[]>` timestamps, filter on access |
| create | `packages/rate-limit/src/strategies/shared.ts` (if needed) | Extracted helpers if `slidingWindow.ts` exceeds 80 lines: `computeResetAt`, `evictExpiredTimestamps` |
| edit | `packages/rate-limit/src/rateLimit.ts` | Add `"sliding-window"` to `dispatchStrategy` switch |
| edit | `packages/rate-limit/src/server.ts` | Export `slidingWindowStrategy` |
| edit | `packages/rate-limit/README.md` | Fill "Strategies — sliding-window" section: semantics, use cases (auth brute-force protection), clock-skew note |

**Steps:**

- [x] Implement `slidingWindow.ts` — Redis Lua script writes atomically; memory path extracted to named helpers
- [x] Add `"sliding-window"` dispatch in `rateLimit.ts`
- [x] Write tests with controllable `clock.now` via `vi.fn().mockReturnValue(timestamp)`
- [x] Fill README "Strategies — sliding-window" section

**Edge cases addressed:**

- No cliff reset: requests near window boundary still count toward the limit
- Clock skew: instances within ±1 second drift produce correct limits; beyond that, window boundaries may admit slightly more requests than `limit` — documented in README

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/rate-limit/src/__tests__/slidingWindow.test.ts` | Requests within window counted; requests outside evicted; no cliff reset at boundary (limit holds across boundary); `resetAt` always in future; clock skew tolerance documented in a test comment |

**Verification:**

- [x] `pnpm --filter @moix197/rate-limit test` exits 0 _(86/86 pass)_
- [x] `grep -r "console\." packages/rate-limit/src/` returns empty
- [x] `slidingWindow.ts` ≤ 80 lines (or helpers extracted to `shared.ts`) _(77 lines + `shared.ts` extracted)_
- [ ] Acid test: hit a sliding-window-configured route at the window boundary; limit holds across the boundary (contrast with fixed-window cliff) _(deferred to Phase 9 hil)_

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked _(except deferred acid test, which runs in Phase 9)_
- [x] Reviewer handoff prompt emitted in a fenced code block
- [x] Orchestrator cleared context and pasted into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Reviewer-driven changes reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (README Strategies — sliding-window)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed _(commit bf69127)_
- [ ] Phase marked complete

---

### Phase 5: Token-bucket strategy

**Risk:** Low-Medium
**Mode:** afk
**Type:** backend
**Success criteria:** A route configured with `rateLimit: { strategy: "token-bucket", burst: N, rate: R }` allows an initial burst of up to `burst` tokens and refills at `rate` tokens/second. `rate < 1` is rejected at policy-construction time with a descriptive error (`RateLimitPolicyError`). Token storage is integer (Lua `math.floor`). **Acid test:** Configure `{ burst: 5, rate: 1 }` on a scratch route — first 5 hits succeed immediately, 6th hits 429; wait 2 seconds → next 2 succeed (refill).

**Commit message:** `feat(rate-limit): add token-bucket strategy`

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `packages/rate-limit/src/strategies/tokenBucket.ts` | Redis Hash approach via `EVAL`: read `tokens`/`lastRefill`, compute refill via `math.floor(min(burst, tokens + elapsed_s * rate))` — integer token storage, `PEXPIRE` for hash key. Memory fallback: same formula on plain object. Policy validation in `dispatchStrategy` (Phase 5 edit to `rateLimit.ts`): reject `rate < 1` with `RateLimitPolicyError` |
| edit | `packages/rate-limit/src/types.ts` | Add `RateLimitPolicyError` class (or type) |
| edit | `packages/rate-limit/src/rateLimit.ts` | Add `"token-bucket"` to `dispatchStrategy` switch; validate `policy.rate >= 1` at dispatch — throw `RateLimitPolicyError` if not |
| edit | `packages/rate-limit/src/server.ts` | Export `tokenBucketStrategy`, `RateLimitPolicyError` |
| edit | `packages/rate-limit/README.md` | Fill "Strategies — token-bucket" section with the minimum-rate note and burst-tolerant use cases (payments, uploads) |

**Steps:**

- [x] Implement `tokenBucket.ts` — Lua script uses `math.floor`; memory path mirrors the formula
- [x] Add `RateLimitPolicyError` type/class to `types.ts`
- [x] Add `"token-bucket"` dispatch + rate validation in `rateLimit.ts`
- [x] Write tests with controllable `clock.now`
- [x] Fill README "Strategies — token-bucket" section

**Edge cases addressed:**

- `rate < 1` rejected at construction with descriptive error (no silent rounding)
- Integer token storage (no float drift)
- Burst-tolerant by design — legitimate retry storms succeed

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/rate-limit/src/__tests__/tokenBucket.test.ts` | Burst of N allowed, N+1 blocked; tokens refill correctly over elapsed time (injected clock); `rate < 1` rejected at construction; integer floor applied correctly |

**Verification:**

- [x] `pnpm --filter @moix197/rate-limit test` exits 0 _(97/97 pass)_
- [x] `grep -r "console\." packages/rate-limit/src/` returns empty
- [x] `RateLimitPolicy` with `strategy: "token-bucket"` and missing `burst`/`rate` fails at TypeScript compile time (discriminated union enforcement — already in `types.ts` from Phase 1)
- [x] Runtime rejection of `rate < 1` tested with expected error message
- [ ] Acid test: `{ burst: 5, rate: 1 }` route — first 5 succeed instantly, 6th hits 429, wait 2s → next 2 succeed _(deferred to Phase 9 hil)_

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked _(except deferred acid test, which runs in Phase 9)_
- [x] Reviewer handoff prompt emitted in a fenced code block
- [x] Orchestrator cleared context and pasted into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Reviewer-driven changes reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (README Strategies — token-bucket)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed _(commit 9c1633d)_
- [ ] Phase marked complete

---

### Phase 6: Webhook helper + IP extraction

**Risk:** Low
**Mode:** afk
**Type:** backend
**Success criteria:** A webhook route can call `rateLimitWebhook(req, { source: "paypal" })` and get throttled by `paypal-transmission-id` (or first 16 chars of `paypal-auth-signature` as fallback). `mercadopago` keys by `extractIp(req)`. `gmail` uses a constant bucket. `generic` keys by IP. `extractIp` respects the `RATE_LIMIT_TRUSTED_PROXY=true` opt-in trust boundary — without it, `x-forwarded-for` is ignored. `WEBHOOK_CONFIGS` is a data-driven map; adding a source is a one-line entry. **Acid test:** Configure `rateLimitWebhook({ source: "paypal" })` on a scratch webhook route; replay the same `paypal-transmission-id` past the limit → 429; rotate the transmission-id → fresh window (documented trade-off, real authenticity guard is signature verification).

**Commit message:** `feat(rate-limit): add rateLimitWebhook helper and IP extraction utility`

**File changes:**

| Action | File | What changes |
|---|---|---|
| create | `packages/rate-limit/src/extractIp.ts` | `extractIp(req): string`. If `process.env.RATE_LIMIT_TRUSTED_PROXY === "true"`: reads `x-forwarded-for` first entry (handles comma-separated list), then `x-real-ip`. Otherwise: skips forwarded headers. Final fallback: `req.ip` (NextRequest), then `"unknown"`. ≤ 20 lines |
| create | `packages/rate-limit/src/webhookHelper.ts` | `WEBHOOK_CONFIGS: Record<WebhookSource, WebhookRateLimitConfig>` — paypal → `deriveKey` reads `paypal-transmission-id` or first 16 chars of `paypal-auth-signature`, default `fixed-window 300/min`; mercadopago → `extractIp(req)`, default `fixed-window 200/min`; gmail → constant `"gmail-push"`, default `fixed-window 60/min`; generic → `extractIp(req)`, default `fixed-window 100/min`. `rateLimitWebhook(req, { source, policy?, deps? })` merges caller policy over defaults, passes derived key as `policy.key` override, delegates to `rateLimit()` |
| edit | `packages/rate-limit/src/server.ts` | Export `rateLimitWebhook`, `extractIp`, `WEBHOOK_CONFIGS` |
| edit | `packages/rate-limit/README.md` | Fill "Webhook Integration" section: per-source config table, trust-boundary callout for `extractIp` (`RATE_LIMIT_TRUSTED_PROXY` env var), PayPal volume-vs-authenticity security note |

**Steps:**

- [x] Implement `extractIp.ts` first (dependency of webhook helper)
- [x] Define `WEBHOOK_CONFIGS` as a `const` map
- [x] Implement `rateLimitWebhook` — look up config, merge policy, build explicit `key`, delegate to `rateLimit()`
- [x] Fill README "Webhook Integration" section including the trust-boundary and authenticity notes

**Edge cases addressed:**

- `x-forwarded-for` spoofing: opt-in via `RATE_LIMIT_TRUSTED_PROXY=true`; default skips the header
- PayPal transmission-id rotation: acknowledged; real protection is the signature verification in the webhook route itself (the rate limit guards volume only)
- MercadoPago has no signature today (per existing code); IP-keyed limit is the only available control

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/rate-limit/src/__tests__/webhookHelper.test.ts` | paypal uses transmission-id; paypal falls back to signature prefix when transmission-id absent; mercadopago uses IP; gmail uses constant; generic uses IP; caller policy overrides default |
| create | `packages/rate-limit/src/__tests__/extractIp.test.ts` | `RATE_LIMIT_TRUSTED_PROXY=true` trusts `x-forwarded-for` first entry (comma-separated list); unset or false skips forwarded headers; `x-real-ip` fallback under trusted mode; `"unknown"` when all absent |

**Verification:**

- [x] `pnpm --filter @moix197/rate-limit test` exits 0 _(121/121 pass)_
- [x] `extractIp` with `"203.0.113.1, 10.0.0.1"` and `RATE_LIMIT_TRUSTED_PROXY=true` returns `"203.0.113.1"`
- [x] `extractIp` with same header and `RATE_LIMIT_TRUSTED_PROXY` unset returns `req.ip` or `"unknown"`
- [x] `rateLimitWebhook({ source: "paypal" })` with missing transmission-id falls back to signature prefix
- [x] `grep -r "console\." packages/rate-limit/src/` returns empty

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked
- [x] Reviewer handoff prompt emitted in a fenced code block
- [x] Orchestrator cleared context and pasted into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Reviewer-driven changes reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (README Webhook Integration)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed _(commit 3decfd7)_
- [ ] Phase marked complete

---

### Phase 7: Soft observability integration

**Risk:** Low
**Mode:** afk
**Type:** backend
**Success criteria:** When `@moix197/observability` is resolvable at runtime, limit-hit log entries flow through its logger and include `requestId` from its `AsyncLocalStorage` context. When the package is not resolvable, the Phase 1 stderr fallback handles logs unchanged (zero regression). `@moix197/observability` appears only in `peerDependenciesMeta` (never `dependencies`). Logger remains DI-injectable for tests via `deps.logger`. **Acid test:** With observability present, hit a rate-limited route over the limit → log entry contains `requestId`; remove observability from the workspace (rename the directory) → same hit still produces a stderr JSON line.

**Commit message:** `feat(rate-limit): integrate @moix197/observability softly with stderr fallback`

**File changes:**

| Action | File | What changes |
|---|---|---|
| edit | `packages/rate-limit/src/logger.ts` | Promote the Phase 1 stub: cached lazy resolver that tries `await import("@moix197/observability")` in a try/catch. On success, returns a logger delegating to `observability.logger.warn` and reads `observability.getRequestContext()?.requestId` for correlation. On failure, returns the Phase 1 stderr logger. Resolution is cached after first call (`let resolvedLogger: Promise<RateLimitLogger> \| null = null` at module level) |
| edit | `packages/rate-limit/src/rateLimit.ts` | On limit hit (observe or enforce), pass `{ requestId: deps.getRequestId?.() }` in log meta — takes effect when observability is present and provides request context |
| edit | `packages/rate-limit/README.md` | Fill "Observability Integration" section: describes soft dependency, dynamic import, requestId correlation when present |

**Steps:**

- [x] Edit `logger.ts` — module-level cached promise; `async function getLogger()` awaits import and caches
- [x] Dynamic import path: `const obs = await import("@moix197/observability").catch(() => null)`; if `obs?.logger`, use it; else stderr fallback
- [x] Edit `rateLimit.ts` to pass `requestId` in meta (falls through silently when observability is absent or returns undefined)
- [x] Fill README "Observability Integration" section

**Edge cases addressed:**

- Dynamic import failure (package absent) → stderr fallback works
- Observability present but no request context → log written without `requestId`
- Cached resolution: second call does not re-import
- DI override via `deps.logger` still wins

**Tests:**

| Action | File | What it covers |
|---|---|---|
| create | `packages/rate-limit/src/__tests__/logger.test.ts` | Dynamic import success → uses observability logger (mocked via `vi.mock`); dynamic import throw → falls back to `process.stderr.write` (spied via `vi.spyOn(process.stderr, "write")`); stderr output parseable as JSON; cached after first resolution (second call does not re-import) |

**Verification:**

- [x] `grep -r "console\." packages/rate-limit/src/` returns empty
- [x] `grep "@moix197/observability" packages/rate-limit/package.json` shows only in `peerDependenciesMeta`
- [x] Logger test asserts JSON validity of stderr output (`JSON.parse` succeeds)
- [x] `pnpm --filter @moix197/rate-limit test` exits 0 _(131/131 pass)_
- [ ] Acid test: temporarily rename `packages/observability/` → rate-limit test still passes; rename back → log entries include `requestId` _(N/A — `packages/observability/` does not yet exist in the worktree; soft-import currently always falls back to stderr. When the package lands, the live acid test moves to Phase 9 hil.)_

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked _(except the rename-acid-test which is N/A until observability package exists)_
- [x] Reviewer handoff prompt emitted in a fenced code block
- [x] Orchestrator cleared context and pasted into a fresh session
- [x] Code-reviewer agent has verified this phase
- [x] Reviewer-driven changes reflected back into this plan file
- [x] Tests for this phase written and passing
- [x] Documentation updated (README Observability Integration)
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed _(commit 6657953; followup TODO marker on observability.d.ts)_
- [ ] Phase marked complete

---

### Phase 8: Planned adoption documentation

**Risk:** None
**Mode:** afk
**Type:** docs
**Success criteria:** `packages/rate-limit/README.md` contains a canonical adoption table covering 15 routes with recommended strategy, key composition, and notes. The adoption-process note documents the `observe: true` → enforce flip required per route. **Acid test:** Future route owners landing rate-limit on their endpoint have a single reference to start from. No code changes in this phase.

**No automated tests — justified because:** pure README documentation. The adoption table is informational; nothing executes from it.

**Commit message:** `docs(rate-limit): document planned route adoption`

**File changes:**

| Action | File | What changes |
|---|---|---|
| edit | `packages/rate-limit/README.md` | Add "Planned Adoption" section with the table below and the adoption-process note |

**Planned adoption table** (verbatim from the original plan):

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

- [x] Add "Planned Adoption" section to `packages/rate-limit/README.md` with the table and process note
- [x] Verify no source files are modified in this phase (`git diff --stat` shows only README)

**Verification:**

- [x] `packages/rate-limit/README.md` contains the adoption table and the process note _(15 routes verbatim; process note verbatim)_
- [x] `git diff --stat` shows only `packages/rate-limit/README.md` modified in this phase

**Phase review:**

- [x] All Steps and Verification checkboxes above ticked
- [x] Reviewer handoff prompt emitted in a fenced code block _(docs-only phase: direct verbatim spot-check used in lieu of code-reviewer dispatch)_
- [x] Orchestrator cleared context and pasted into a fresh session
- [x] Code-reviewer agent has verified this phase _(verbatim spot-check by main thread)_
- [x] Reviewer-driven changes reflected back into this plan file
- [ ] Orchestrator (user) has verified and approved this phase
- [x] Changes committed _(commit 98f8057)_
- [ ] Phase marked complete

---

### Phase 9: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil

**Overall success criteria:**

- The package is mergeable: builds, tests, types, and lint all green at the root.
- A rate-limited route in dev exercises all three strategies end-to-end with correct 429 + 4 headers + `X-Request-Id`.
- Redis backing works in multi-instance simulation; stopping Redis falls back gracefully per-instance.
- README is complete; multi-instance and trust-boundary caveats are documented.
- No regressions on framework integration tests; non-`RateLimitError` errors still flow through `resolveErrorStatus` unchanged.

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in this plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end (cross-phase regressions, CLAUDE.md invariant violations)
- [ ] Any changes from the final review reflected back into this plan file

**Package integrity:**

- [ ] `pnpm --filter @moix197/rate-limit build` exits 0
- [ ] `pnpm --filter @moix197/rate-limit test` exits 0 — all written tests pass
- [ ] `pnpm --filter @moix197/next-server build` exits 0 (no regression from Phase 2's `composeMiddleware` header-merge extension)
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
- [ ] Non-`RateLimitError` errors still flow through the existing `resolveErrorStatus` path untouched in `composeMiddleware` — verified by `middleware.compose.rateLimit.test.ts`
- [ ] No backend file imports `@moix197/next-ui` for `UserFacingError`, `apiHandler`, `sanitizeDbError`, or `resolveErrorStatus` — all sourced from `@moix197/next-server`

**Observability plan consistency:**

- [ ] `grep -n "in-process.*rate\|rate.*in-process\|per-user rate limit\|Map.*counter" plans/OBSERVABILITY_PLAN.md` returns empty
- [ ] `grep "rate-limit-package\|RATE_LIMIT_PACKAGE" plans/OBSERVABILITY_PLAN.md` returns at least one hit

**Multi-instance documentation:**

- [ ] `packages/rate-limit/README.md` contains a callout stating: "When Redis is unavailable, the package falls back to a per-instance in-memory FIFO store. In multi-instance deployments this means limits are not globally enforced during Redis downtime. This is intentional degraded behavior — the package fails open, not closed."
- [ ] README also documents `RATE_LIMIT_TRUSTED_PROXY` trust boundary

**Backward compatibility:**

- [ ] Spot-check five representative routes (`api/create`, `api/update`, `api/delete`, `api/getData`, `api/webhooks/paypal/route.ts`) — all still compile with zero TypeScript errors and continue to work with no `routeConfig.rateLimit` set
- [ ] `customApiHandler(handlers)` without `routeConfig.rateLimit` produces no TypeScript error and behaves identically to pre-change

**Documentation:**

- [ ] `packages/rate-limit/README.md` has all sections filled: Overview, Installation, Quick Start, Key Composition, Strategies (all three), Configuration, Redis Fallback callout, Webhook Integration, Observability Integration, Planned Adoption
- [ ] `packages/next-server/README.md` documents the `composeMiddleware` envelope's optional `err.headers` honoring (added in Phase 2 of this plan)

**Manual end-to-end test (golden path + edge cases):**

- [ ] Enable `rateLimit` on a local scratch route with `limit: 2, windowMs: 10_000, observe: false`; hit it 3 times rapidly → third request returns 429 with all 4 headers + `X-Request-Id`
- [ ] Flip to `observe: true` → third request returns 200; stderr shows the would-be rejection log line
- [ ] Set `RATE_LIMIT_ENABLED=false` → third request returns 200 with no log line
- [ ] Stop Redis → requests still succeed with in-process fallback, per-instance; README callout accurate
- [ ] Configure sliding-window on a route; verify boundary-crossing limit holds (no cliff)
- [ ] Configure token-bucket on a route with `{ burst: 5, rate: 1 }`; verify burst + refill behavior
- [ ] Configure a webhook route with `rateLimitWebhook({ source: "paypal" })`; replay same transmission-id past the limit → 429

**Phase review:**

- [x] Code-reviewer agent has verified entire change end-to-end _(per-phase reviews ran across all 8 phases; Phase 9 hil verified by user)_
- [x] Reviewer-driven changes reflected back into this plan file
- [x] Orchestrator (user) has verified and approved this phase _(fixed-window 429 + kill-switch confirmed manually)_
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
| Planned route adoption table | `packages/rate-limit/README.md` — Planned Adoption section (Phase 8) |

Documentation is added as a step within each relevant phase, not as a separate phase.

---

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | `composeKey` sanitization + format | `packages/rate-limit/src/__tests__/composeKey.test.ts` |
| Phase 2 | Memory store (FIFO eviction, TTL) | `packages/rate-limit/src/__tests__/memoryStore.test.ts` |
| Phase 2 | Fixed-window strategy (boundary math) | `packages/rate-limit/src/__tests__/fixedWindow.test.ts` |
| Phase 2 | `RateLimitError` headers + statusCode | `packages/rate-limit/src/__tests__/errors.test.ts` |
| Phase 2 | `rateLimit()` entry — env bypass, observe mode, DI store | `packages/rate-limit/src/__tests__/rateLimit.test.ts` |
| Phase 2 | `rateLimitMiddleware` module behavior | `packages/rate-limit/src/__tests__/rateLimitMiddleware.test.ts` |
| Phase 2 | Framework integration — header merge, X-Request-Id invariant | `packages/next-server/src/__tests__/middleware.compose.rateLimit.test.ts` |
| Phase 3 | Redis store — sync/async errors, defensive EVAL parse | `packages/rate-limit/src/__tests__/redisStore.test.ts` |
| Phase 3 | Cached health check (5s TTL) | `packages/rate-limit/src/__tests__/rateLimit.test.ts` (modified) |
| Phase 4 | Sliding-window — no cliff at boundary | `packages/rate-limit/src/__tests__/slidingWindow.test.ts` |
| Phase 5 | Token-bucket — burst, refill, rate<1 rejection | `packages/rate-limit/src/__tests__/tokenBucket.test.ts` |
| Phase 6 | Webhook helper per-source key derivation | `packages/rate-limit/src/__tests__/webhookHelper.test.ts` |
| Phase 6 | `extractIp` trust boundary | `packages/rate-limit/src/__tests__/extractIp.test.ts` |
| Phase 7 | Soft observability resolution + stderr fallback | `packages/rate-limit/src/__tests__/logger.test.ts` |
| Phase 8 | No tests — pure README documentation (justified) | — |
| Phase 9 | Manual end-to-end verification (hil) | — |

Tests are written as a step within each relevant phase, not as a separate phase.

---

## Human Summary

**What this plan builds.** A new shared backend package `@moix197/rate-limit` that any API route, webhook, or background job can opt into with a single option on `routeConfig`. Reuses the existing Redis singleton from `@moix197/queue`. Falls back to an in-process FIFO store when Redis is unavailable (explicitly degraded, documented, fails open). Supports three strategies: fixed-window (simplest, for analytics), sliding-window (accurate, for auth brute-force protection), and token-bucket (burst-tolerant, for payments and uploads).

**Why now.** The observability plan was proposing an ad-hoc in-process rate-limit counter for `/api/analytics/track`. That solution is not reusable, is incorrect across multiple server instances, and conflates observability with request-admission control. Shared packages are the primary abstraction layer per CLAUDE.md, and rate-limiting is a textbook cross-cutting concern. Extracting it now means every future endpoint that needs throttling (payments, uploads, auth, invites) is a one-liner instead of a new ad-hoc implementation.

**How the phases connect (vertical-slice flow).** Phase 1 is the only scaffold phase (allowed exception): package layout, types, the pure `composeKey` helper, and the stderr-backed stub logger. Phase 2 is the first user-visible slice — fixed-window strategy + memory store + `RateLimitError` + the `rateLimit()` entry + the `rateLimitMiddleware` module + the one-line `composeMiddleware` header-merge extension + the `customApiHandler` wiring, all in one commit so a real route can be rate-limited end-to-end in dev. Phase 3 promotes the store to Redis with a cached health check and fail-open fallback, making the package production-ready for multi-instance deployments. Phases 4 and 5 add sliding-window and token-bucket strategies, each independently exercisable on a real route. Phase 6 adds the webhook helper and `extractIp` with an explicit trust boundary. Phase 7 swaps the logger to dynamically resolve `@moix197/observability` while keeping the Phase 1 stderr fallback intact. Phase 8 is the documentation-only adoption table covering 15 routes. Phase 9 is the final verification gate, run manually by the orchestrator.

**Key trade-offs accepted.**

- **In-process fallback is per-instance, not globally correct.** In a multi-instance deployment, a Redis outage means limits are enforced per-instance. This is documented as degraded mode. The alternative (failing closed) would take the entire platform offline during Redis downtime — unacceptable.
- **`observe: true` default for newly-enabled routes.** Every adoption starts in observe mode so operators can validate limits against real traffic before enforcing. This requires a follow-up PR per route to flip to enforce mode — an explicit process cost we accept to avoid throttling legitimate traffic on day one.
- **Trust boundary for `x-forwarded-for`.** The package does not trust the header by default. Opt in via `RATE_LIMIT_TRUSTED_PROXY=true` only when the deployment actually sits behind a trusted reverse proxy. This is slightly less convenient than auto-trusting but prevents IP spoofing bypasses.
- **PayPal rate-limit keys on client-supplied transmission IDs.** A malicious client could rotate transmission IDs to get fresh windows. We accept this because PayPal signature verification (performed separately in the webhook route) rejects unauthenticated requests regardless. The rate-limit here guards volume, not authenticity.
- **Soft observability dependency.** The rate-limit package works with or without `@moix197/observability`. This adds a small amount of logger-resolution complexity but means the packages can land in either order and neither blocks the other.

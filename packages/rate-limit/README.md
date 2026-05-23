# @moix197/rate-limit

## Overview

Reusable rate-limiting package for API routes, webhooks, and background jobs. Supports fixed-window, sliding-window, and token-bucket strategies. Backed by the shared Redis singleton from `@moix197/queue` with a fail-open in-process FIFO fallback when Redis is unavailable.

Every policy is opt-in per route — no global middleware, no automatic enforcement.

## Installation

This is a private workspace package. Add it as a peer dependency in your package's `package.json`:

```json
"peerDependencies": {
  "@moix197/rate-limit": "*"
}
```

And add the path alias to your `tsconfig.json`:

```json
"paths": {
  "@moix197/rate-limit": ["../../packages/rate-limit/src"]
}
```

## Quick Start

Enable rate limiting on any route by adding `rateLimit` to its `routeConfig`:

```ts
// apps/base-app/src/app/api/example/route.ts
import { customApiHandler } from "@/lib/customApiHandler";

export const POST = customApiHandler(
  {
    POST: async (req) => {
      // ...business logic
      return { ok: true };
    },
  },
  {
    rateLimit: {
      strategy: "fixed-window",
      limit: 2,
      windowMs: 10_000,
    },
  }
);
```

The third hit within 10 seconds returns HTTP 429 with:

```
X-RateLimit-Limit: 2
X-RateLimit-Remaining: 0
X-RateLimit-Reset: <unix-seconds>
Retry-After: <seconds>
X-Request-Id: <uuid>
```

and body:

```json
{ "err": true, "message": "Rate limit exceeded. Retry after Xs." }
```

### Observe mode

Set `observe: true` to log would-be rejections without enforcing them. Use this for at least one week after enabling rate limiting on a route to validate limits against real traffic before flipping to enforce mode (`observe: false` or omit the field).

```ts
rateLimit: {
  strategy: "fixed-window",
  limit: 2,
  windowMs: 10_000,
  observe: true,  // logs but never returns 429
},
```

### Explicit bucket key

By default the bucket key is derived from the request path. Supply an explicit `key` for routes where you want precise control:

```ts
rateLimit: {
  strategy: "fixed-window",
  limit: 100,
  windowMs: 60_000,
  key: "my-route-bucket",
},
```

## Key Composition

Keys follow the canonical format:

```
rl:v1:<strategy>:<prefix>:<parts-joined-by-":">
```

Parts are sanitized before joining:

- Any `:` character is replaced with `%3A` (URL-encoded) — prevents key-space collision attacks where a user-controlled field like `"other-user:bucket:999"` could be crafted to impersonate another bucket.
- Null bytes (`\x00`) are stripped from parts.
- Empty parts are replaced with `_`, preserving positional meaning.

Example:

```ts
import { composeKey } from "@moix197/rate-limit";

const key = composeKey(
  { strategy: "fixed-window", prefix: "analytics" },
  [userTenantId, tenantId]
);
// → "rl:v1:fixed-window:analytics:usr_123:ten_456"
```

The `composeKey` function is the only export on the client-safe barrel (`@moix197/rate-limit`). All backend exports (strategies, stores, middleware, webhook helpers) are available from `@moix197/rate-limit/server`.

## Strategies

### Fixed-window

Counts requests within discrete, non-overlapping time buckets. The bucket resets cleanly at the boundary, which means a client can send `2 × limit` requests in a short burst by straddling a window boundary (e.g. `limit` requests just before midnight and `limit` requests just after). Simplest strategy; lowest per-request overhead.

**Best for:** analytics ingestion, general API throughput, any route where cliff-reset is acceptable.

```ts
rateLimit: { strategy: "fixed-window", limit: 200, windowMs: 60_000 }
```

### Sliding-window

Counts requests within a rolling time window anchored at the current moment. There is no boundary cliff: a request at time `T` counts all prior requests in the range `(T − windowMs, T]`. An attacker cannot double their effective rate by straddling a bucket boundary.

**Best for:** auth brute-force protection, magic-link spam prevention, invite enumeration prevention — any route where a hard global rate matters more than simplicity.

```ts
rateLimit: { strategy: "sliding-window", limit: 10, windowMs: 60_000 }
```

**Redis implementation:** a single atomic Lua `EVAL` per request — `ZADD`, `ZREMRANGEBYSCORE`, `ZCARD`, and `PEXPIRE` — all in one round-trip. Each request gets a unique sorted-set member (`${now}-${randomUUID()}`), so concurrent requests from the same client are counted separately without key collision.

**Memory fallback:** a per-process `Map<key, number[]>` of timestamps, filtered on each access. Per-instance only (see [Redis Fallback](#redis-fallback)).

**Clock skew:** instances within ±1 second drift produce correct limits. Beyond that, boundary requests may admit slightly more than `limit` — the window cutoff is computed per-instance using the local clock, so if two instances disagree by more than 1 second they may admit marginally different sets of requests at the boundary.

### Token-bucket

Allows an initial burst of up to `burst` tokens, then refills at `rate` tokens per second. Ideal for routes where occasional bursts are legitimate (payment retries, file uploads) but sustained high throughput should be throttled.

**Minimum rate:** `rate` must be ≥ 1 token/second. Fractional rates (e.g. `rate: 0.5`) are rejected at dispatch time with a `RateLimitPolicyError`. If you need a slow refill use a larger `burst` and a `rate` of 1 (one token per second) rather than a sub-1 rate.

**`policy.limit` must equal `policy.burst`** so that the generic `buildResult` helper computes `remaining` and `allowed` correctly for this strategy.

**Best for:** payment captures, file uploads, import jobs — any route where legitimate clients retry and bursts should succeed, but sustained hammering should not.

```ts
rateLimit: {
  strategy: "token-bucket",
  burst: 5,     // up to 5 requests in immediate succession
  rate: 1,      // refill 1 token per second
  limit: 5,     // must equal burst
  windowMs: 0,  // not used for window calculation; set to 0 or omit
}
```

With `{ burst: 5, rate: 1 }`: the first 5 requests succeed immediately (consuming 1 token each), the 6th hits 429. After waiting 2 seconds, 2 tokens have refilled — the next 2 requests succeed.

**Redis implementation:** a single atomic Lua `EVAL` per request over a Redis Hash containing `tokens` (integer, `math.floor` applied on refill) and `lastRefill` (ms timestamp). The hash key has a TTL of `ceil(burst / rate * 2)` seconds so unused buckets expire automatically.

**Memory fallback:** a per-process `Map<key, { tokens, lastRefill }>` with the same refill formula. Per-instance only (see [Redis Fallback](#redis-fallback)).

## Configuration

### Environment variables

| Variable | Default | Description |
|---|---|---|
| `RATE_LIMIT_ENABLED` | `true` | Set to `"false"` to disable all rate-limit enforcement globally before any store access. Routes still receive `{ allowed: true }` but no counter increments occur. Useful for emergency rollback or local development. |
| `RATE_LIMIT_TRUSTED_PROXY` | — | Set to `"true"` to trust `x-forwarded-for` headers for IP extraction (`extractIp`). Only enable when the platform sits behind a trusted reverse proxy. Introduced in Phase 6. |

### Per-route policy shape

```ts
interface RateLimitPolicyBase {
  strategy: "fixed-window" | "sliding-window" | "token-bucket";
  limit: number;           // max requests per window
  windowMs: number;        // window duration in milliseconds
  key?: string;            // explicit bucket key (skips keyBy derivation)
  keyBy?: Array<"userTenantId" | "tenantId" | "ip" | "apiKey" | "route">;
  prefix?: string;         // optional key prefix (default: "default")
  observe?: boolean;       // log-only mode — never returns 429
}
```

## Redis Fallback

> **Degraded mode:** When Redis is unavailable, the package falls back to a per-instance in-memory FIFO store. In multi-instance deployments this means limits are not globally enforced during Redis downtime. This is intentional degraded behavior — the package fails open, not closed.

The Redis store is provided by the `@moix197/queue` peer dependency, which manages the shared Redis singleton used by BullMQ. You must have `@moix197/queue` installed and its Redis connection configured for global rate-limiting to take effect.

### How the cached health check works

Before routing a request to the Redis store, `rateLimit()` calls `isRedisHealthy()` from `@moix197/queue/server`. The result is cached in-process with a **5-second TTL**: only the first call within each 5 s window pays the Redis round-trip; all subsequent calls within the same window reuse the cached result.

When the cached state is **healthy**, requests are counted via a Lua `EVAL` in Redis (atomic, globally consistent). When the cached state is **unhealthy**, or when a Redis `EVAL` fails at runtime, the call falls through to the in-process memory store inline — no second round-trip, no 429 cascade.

### Failure modes (all fail-open)

| Scenario | Behavior |
|---|---|
| `getRedisConnection()` throws synchronously | Falls back to memory store |
| Redis `EVAL` rejects asynchronously | Falls back to memory store |
| Lua script returns `nil` or unexpected shape | Falls back to memory store |
| `isRedisHealthy()` returns `false` | Skips Redis entirely; uses memory store |

### `@moix197/queue` peer dependency

Add it to your package's `peerDependencies`:

```json
"peerDependencies": {
  "@moix197/queue": "*"
}
```

The rate-limit package imports `getRedisConnection` and `isRedisHealthy` from `@moix197/queue/server` automatically. No extra wiring is required unless you want to inject a custom Redis client via `deps.getRedis` in tests.

## Webhook Integration (pending)

_Filled in Phase 6 — covers `rateLimitWebhook`, per-source config table, trust-boundary callout for `extractIp`, and the PayPal volume-vs-authenticity trade-off._

## Observability Integration (pending)

_Filled in Phase 7 — covers soft dependency on `@moix197/observability`, dynamic import, and requestId correlation when the observability package is present._

## Planned Adoption (Phase 8)

_Filled in Phase 8 — canonical adoption table covering 15 routes with recommended strategy, key composition, and notes._

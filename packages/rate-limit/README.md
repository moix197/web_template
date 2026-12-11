# @moix197/rate-limit

## Overview

Reusable rate-limiting package for API routes, webhooks, and background jobs. Supports fixed-window, sliding-window, and token-bucket strategies. Backed by the shared Redis singleton from `@moix197/queue` with a fail-open in-process FIFO fallback when Redis is unavailable.

Every route behind `customApiHandler` is rate-limited automatically. A global default policy (400 req/min, fixed-window, keyed by IP) is injected when no explicit policy is provided. Routes can override with a custom policy or opt out entirely with `rateLimit: false`.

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

## Global Default Policy

Every route wrapped in `customApiHandler` receives rate-limiting automatically. When a route does not specify a `rateLimit` field in its `routeConfig`, the `DEFAULT_RATE_LIMIT_POLICY` is injected:

```ts
// packages/rate-limit/src/types.ts
export const DEFAULT_RATE_LIMIT_POLICY: RateLimitPolicy = {
  strategy: "fixed-window",
  limit: 400,
  windowMs: 60_000,
  keyBy: ["ip"],
  noIpFallback: { byUser: true },
} as const;
```

With no client IP (see [IP extraction](#ip-extraction-and-the-trust-boundary)) the default keys by the authenticated user when `authMiddleware` ran (it runs before the rate-limit middleware); unauthenticated requests without an IP skip it.

This applies to:

- Routes with a `routeConfig` that omits `rateLimit` (most common case).
- Routes that pass no `routeConfig` at all to `customApiHandler`.

The injection happens inside `buildExtraModules` in `customApiHandler.ts`. It uses `resolveRateLimitPolicy` (see [API Reference](#api-reference)) to determine whether to inject the default, pass through an explicit policy, or skip rate-limiting entirely.

The `RATE_LIMIT_ENABLED=false` kill switch and the fail-open memory-store fallback remain operative for default-injected policies, exactly as for explicit ones.

## Per-Route Overrides

To apply a tighter or looser policy, set `rateLimit` in the route's `routeConfig`. The explicit policy replaces the global default entirely:

```ts
import { customApiHandler } from "@/lib/customApiHandler";

export const POST = customApiHandler(
  {
    POST: async (req) => {
      return { ok: true };
    },
  },
  {
    rateLimit: {
      strategy: "sliding-window",
      limit: 10,
      windowMs: 60_000,
      keyBy: ["ip"],
    },
  }
);
```

Any valid `RateLimitPolicy` shape is accepted. See [Strategies](#strategies) for the available strategy types and their configuration fields.

## Opt-Out Pattern

To disable rate-limiting entirely on a route, set `rateLimit: false`. No type cast is needed — `RouteConfig.rateLimit` accepts `false` natively:

```ts
import { customApiHandler } from "@/lib/customApiHandler";

export const GET = customApiHandler(
  {
    GET: async (req) => {
      return { status: "ok" };
    },
  },
  {
    rateLimit: false,
  }
);
```

When `rateLimit: false` is set, `buildExtraModules` does not register the `rateLimitMiddleware` module at all. No counters are incremented, no headers are added, and no 429 responses are possible from that route.

Use this for:

- **Health-check endpoints** that monitoring systems poll at high frequency.
- **Internal tooling routes** that are not exposed to external traffic.
- **Routes already rate-limited by an upstream proxy** where double-counting would cause false rejections.

## API Reference

### `resolveRateLimitPolicy`

```ts
import { resolveRateLimitPolicy } from "@moix197/rate-limit/server";

function resolveRateLimitPolicy(
  rl?: RateLimitPolicy | false
): RateLimitPolicyOrOptOut;
```

Pure function that determines the effective rate-limit policy for a route. Used internally by `buildExtraModules` in `customApiHandler`, but exported for direct use and testing.

**Resolution order:**

| Input | Output | Meaning |
|---|---|---|
| `false` | `false` | Opt-out; no rate-limiting applied |
| `RateLimitPolicy` (explicit object) | Same object | Per-route override used as-is |
| `undefined` (absent) | `DEFAULT_RATE_LIMIT_POLICY` | Global default injected |

### `DEFAULT_RATE_LIMIT_POLICY`

```ts
import { DEFAULT_RATE_LIMIT_POLICY } from "@moix197/rate-limit/server";
```

The canonical default policy object (`{ strategy: "fixed-window", limit: 400, windowMs: 60_000, keyBy: ["ip"], noIpFallback: { byUser: true } }`). Importable from both `@moix197/rate-limit/server` (runtime) and `@moix197/rate-limit` (type-safe, client-safe barrel).

### `RateLimitPolicyOrOptOut`

```ts
import type { RateLimitPolicyOrOptOut } from "@moix197/rate-limit";
```

Union type: `RateLimitPolicy | false`. Represents either a valid policy or the opt-out sentinel. This is the type that `resolveRateLimitPolicy` returns and that `RouteConfig.rateLimit` accepts.

## Key Composition

Keys follow the canonical format:

```
rl:v1:<strategy>:<prefix>:<parts-joined-by-":">
```

Parts are sanitized before joining:

- `%` is encoded as `%25` first, then any `:` as `%3A` (URL-encoded), so a literal `"%3A"` can't collide with an encoded colon — prevents key-space collision attacks where a user-controlled field like `"other-user:bucket:999"` could be crafted to impersonate another bucket.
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
| `RATE_LIMIT_TRUSTED_PROXY` | — (0) | Number of trusted reverse proxies in front of the app that append to `X-Forwarded-For` (`"true"` = 1). Unset / `0` / `false`: forwarded headers are ignored. Not needed on Vercel (`VERCEL` set). See [IP extraction](#ip-extraction-and-the-trust-boundary). |
| `RATE_LIMIT_REQUIRE_CLIENT_IP` | — (false) | `"true"`: `checkClientIpConfiguration()` throws (startup fails) instead of logging an error when no client IP can be determined (no `VERCEL`, no valid hop count). Also checks outside production. |

### Per-route policy shape

```ts
interface RateLimitPolicyBase {
  strategy: "fixed-window" | "sliding-window" | "token-bucket";
  limit: number;           // max requests per window
  windowMs: number;        // window duration in milliseconds
  key?: string;            // explicit bucket key (skips keyBy derivation)
  keyBy?: Array<"userTenantId" | "tenantId" | "ip" | "apiKey" | "route">;
  prefix?: string;         // key prefix (default: "default"). Give every policy its own: two policies with the same
                           // strategy, prefix and keyBy share one counter (the global default is "default" + ip)
  observe?: boolean;       // log-only mode — never returns 429
  durable?: boolean;       // shared across instances, fails closed (fixed-window only; see Durable policies)
  pinDurableStore?: boolean; // with durable: count only in the durable store even when Redis is up (no flap double counting)
  noIpFallback?: {         // keyBy: ["ip"] without a client IP (default: skip the limit)
    byUser?: boolean;      //   key by the authenticated membership (userTenantId, key part "userTenant/<id>") instead;
                           //   authenticated requests without tenant context fall through
    siteWideLimit?: number; //  else count all no-IP requests in ONE shared bucket with this limit (not token-bucket:
                           //   RateLimitPolicyError when the route policy is resolved and on every rateLimit() call)
  };
}
```

## Durable policies (serverless)

Without Redis (e.g. Vercel serverless) the memory fallback is per process, so a limit is effectively not enforced across short-lived instances. Policies that must hold anyway set `durable: true`:

| Redis | Durable store registered | Store used |
|---|---|---|
| healthy | any | Redis; on `EVAL` failure the durable store (never memory) |
| unhealthy / absent | yes | the durable store |
| unhealthy / absent | no | none: `rateLimit` throws `RateLimitStoreUnavailableError` |

**Redis flaps and `pinDurableStore`.** Redis and the durable store keep separate counters, so each time Redis health flips the count restarts at 0 in the other store: up to 2x the limit per flap. Rule: limits that guard **money or outgoing email** set `pinDurableStore: true` and count **only in the durable store** while one is registered, Redis or not (Redis only when no durable store exists). They are low-volume, so one Mongo write per hit is cheap. High-volume durable limits (the per-IP auth limits) stay Redis-first and accept the flap overshoot.

Durable policies **fail closed**: if the store errors, the error propagates out of `rateLimit` (not a `RateLimitError`), so the caller refuses the work instead of allowing it unthrottled. Only `fixed-window` is supported (`RateLimitPolicyError` otherwise); sliding-window and token-bucket have no store abstraction.

The durable store is any `RateLimitStore`, registered once per process by the app (composition layer, so this package does not depend on `@moix197/db`):

```ts
import { setDurableRateLimitStore } from "@moix197/rate-limit/server";
import { createMongoRateLimitStore } from "@moix197/db/server";
import { getSystemTenantId } from "@moix197/db/utils/systemIds";
import { isObjectIdString } from "@moix197/helpers";
import RateLimitBucket from "@/data/models/RateLimitBucket.model";

export function setupDurableRateLimitStore(): void {
    const systemTenantId = getSystemTenantId();
    if (!systemTenantId) {
        // Unresolved: register nothing. Durable limits then need Redis up, else rateLimit throws.
        console.warn("[Setup] System tenant id unresolved: durable rate limits need Redis or will fail closed");
        return;
    }
    if (!isObjectIdString(systemTenantId)) {
        // Misconfigured: fail at startup rather than 500 every limited request.
        throw new Error("[Setup] SYSTEM_TENANT_ID must be the system tenant's 24-hex ObjectId");
    }
    setDurableRateLimitStore(
        createMongoRateLimitStore({ bucketModel: RateLimitBucket, tenantId: systemTenantId }),
    );
}
```

The registration is kept on `globalThis`, so registering from `instrumentation.ts` is visible to route bundles. base-app does this in `src/config/setupRateLimit.ts` (called from `instrumentation.ts` and `customApiHandler`). Tests can inject `deps.durableStore` instead.

Durable callers in base-app (pinned): the AI email LLM budget (`@moix197/ai-email` `consumeTenantLlmBudget`), the `rateLimit` lifecycle hook (AI draft regenerate), the magic-link per-email limits, the workspace-invite tenant/user limits. Durable, Redis-first: the per-IP limits on `send-magic-link`, `verify-otp`, `pwa-bridge/create`, `pwa-bridge/complete`, `pwa-bridge/poll`, `pwa-bridge/context` and `email/connect/gmail/claim` (`durableIpRateLimit`).

### Durable API (`@moix197/rate-limit/server`)

| Export | Description |
|---|---|
| `setDurableRateLimitStore(store \| null)` | Registers (or clears) the process-wide durable store. Idempotent. |
| `getDurableRateLimitStore()` | Returns the registered store or `undefined`. |
| `RateLimitStoreUnavailableError` | Thrown by durable policies when neither Redis nor a durable store is available. |
| `deps.durableStore` | Per-call override of the registered store (tests). |

## Redis Fallback

> **Degraded mode:** When Redis is unavailable, the package falls back to a per-instance in-memory FIFO store. In multi-instance deployments this means limits are not globally enforced during Redis downtime. This is intentional degraded behavior — the package fails open, not closed. Policies with `durable: true` are the exception (see [Durable policies](#durable-policies-serverless)).

The Redis store is provided by the `@moix197/queue` peer dependency, which manages the shared Redis singleton used by BullMQ. You must have `@moix197/queue` installed and its Redis connection configured for global rate-limiting to take effect.

### How the cached health check works

Before routing a request to the Redis store, `rateLimit()` calls `isRedisHealthy()` from `@moix197/queue/server`. The result is cached in-process with a **5-second TTL**: only the first call within each 5 s window pays the Redis round-trip; all subsequent calls within the same window reuse the cached result.

When the cached state is **healthy**, requests are counted via a Lua `EVAL` in Redis (atomic, globally consistent). When the cached state is **unhealthy**, or when a Redis `EVAL` fails at runtime, the call falls through to the in-process memory store inline — no second round-trip, no 429 cascade.

### Failure modes (all fail-open; durable policies use the durable store instead of memory)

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

The rate-limit package imports `getRedisConnection` and `isRedisHealthy` from `@moix197/queue/server` automatically. No extra wiring is required unless you want to inject a custom Redis client via `deps.getRedis` in tests. `deps.getRedis` returns a `RedisEvalClient` (`Pick<Redis, "eval">`, exported from `@moix197/rate-limit/server`): the store only calls `eval`, so a full ioredis client or a `{ eval }` stub both fit.

## Webhook Integration

Use `rateLimitWebhook` to throttle webhook routes by the key most appropriate for each provider.

```ts
// apps/base-app/src/app/api/webhooks/paypal/route.ts
import { rateLimitWebhook } from "@moix197/rate-limit/server";

export async function POST(req: NextRequest) {
  await rateLimitWebhook(req, { source: "paypal" });
  // ...handle webhook
}
```

### Per-source configuration

| Source | Key derivation strategy | Default policy |
|---|---|---|
| `paypal` | `paypal-transmission-id` header; falls back to first 16 chars of `paypal-auth-signature`; falls back to `"paypal:no-id"` | `fixed-window`, 300 req/min |
| `mercadopago` | `clientIpKey(req)` (IPv6 by /64) | `fixed-window`, 200 req/min |
| `gmail` | Constant `"gmail-push"` (single global bucket) | `fixed-window`, 60 req/min |
| `generic` | `clientIpKey(req)` (IPv6 by /64) | `fixed-window`, 100 req/min |

`WEBHOOK_CONFIGS` is a data-driven `Record<WebhookSource, WebhookRateLimitConfig>` — adding a new source is a one-line entry in the map.

### Overriding defaults per call

Pass a partial `policy` object to override any field from the default. Caller values win:

```ts
await rateLimitWebhook(req, {
  source: "paypal",
  policy: { limit: 50, windowMs: 30_000 },
});
```

### IP extraction and the trust boundary

`extractIp(req): string | null` is the single client-IP derivation: `keyBy: ["ip"]` policies (including the global default) and the `mercadopago` / `generic` webhook sources all use it. By default, `x-forwarded-for` and `x-real-ip` headers are **ignored** — a client cannot spoof a lower-rate IP by injecting these headers.

1. `VERCEL` set: Vercel's `x-real-ip` (Vercel overwrites it and `x-forwarded-for`), else the `x-forwarded-for` value. **Never set `VERCEL` on a self-hosted deployment**: the header is then trusted blindly and any client picks its own IP.
2. `RATE_LIMIT_TRUSTED_PROXY=N` (`"true"` = 1): the **N-th `x-forwarded-for` entry from the right**. Each trusted proxy appends the address it received the connection from, so entries further left are client-supplied and never used. Fewer entries than N means a proxy did not append: no IP (`null`), never the client-supplied leftmost entry. The `x-real-ip` fallback only applies when there is no `x-forwarded-for` at all, which self-hosted Next.js never produces (it fills `x-forwarded-for` from the socket), so **the proxy must append to `X-Forwarded-For`**: nginx `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`. A proxy that only sets `X-Real-IP` makes every client resolve to the proxy's own address (one shared bucket): `rateLimit` logs a warning once when the first 20 requests all resolve to the same private / loopback address while a hop count is set.
3. Otherwise only a runtime-provided `req.ip` (absent on Next.js 15+, so in practice none).

The result must be a syntactically valid IPv4/IPv6 address (port and IPv6 zone stripped, IPv6 canonicalised, IPv4-mapped IPv6 converted to IPv4), else `null`. Typical values: one nginx/Caddy/ALB in front → `1`; Cloudflare → nginx → app → `2`. With a hop count set, the app port must not be reachable directly (bind it to `127.0.0.1` or firewall it), or a direct client writes the rightmost entry itself.

**Limiter keys:** `ipRateLimitKey(ip)` keeps IPv4 as is and reduces IPv6 to its **/64** prefix (`2001:db8:1:2::/64`), since one subscriber usually controls a whole /64; `clientIpKey(req)` = `extractIp` + `ipRateLimitKey`. `keyBy: ["ip"]` and the webhook sources use the /64 key; `extractIp` keeps the full address for logs.

**No valid IP:** by default `keyBy: ["ip"]` policies **skip the limit** for that request (logged once per process) instead of putting every request in one shared bucket with the per-client limit, which would let one client block the endpoint for everyone. `noIpFallback.byUser` keys by the authenticated membership (`userTenantId`) instead (the global default does this; authenticated requests without tenant context are skipped); `noIpFallback.siteWideLimit` counts all no-IP requests in one shared bucket with its own, higher limit (base-app's unauthenticated email/write routes: `durableIpRateLimit(prefix, limit, { noIpLimit })`, one bucket per route prefix). Webhook sources fall back to one `"unknown"` key per source.

**Startup check:** `checkClientIpConfiguration(env?, logError?)` logs a multi-line ERROR when `NODE_ENV=production` and neither `VERCEL` nor a valid `RATE_LIMIT_TRUSTED_PROXY` is set (base-app calls it from `instrumentation.ts` on every boot, then repeats `describeClientIpConfigProblem()` at most hourly while it holds: `apps/base-app/src/lib/clientIpConfigReminder.ts`); with `RATE_LIMIT_REQUIRE_CLIENT_IP=true` it throws instead. `describeClientIpConfigProblem(env?)` returns the message or `null`.

**Bounded keys:** every key part (explicit `key`, `keyBy` values, route path) that is longer than 128 chars or contains characters outside `[A-Za-z0-9._:/@-]` is replaced by `#<sha256>`, so a client-controlled value can never produce an attacker-sized bucket key.

> **Security note for PayPal:** This rate limit guards request volume, not authenticity. A malicious client could rotate `paypal-transmission-id` values to get fresh windows. This is accepted because PayPal signature verification — performed separately in the webhook route itself — rejects any unauthenticated request regardless of the rate-limit key. The rate-limit here prevents a valid-but-misbehaving partner from flooding the route.

## Observability Integration

`@moix197/rate-limit` integrates with `@moix197/observability` as a **soft (optional) dependency**. The package works correctly whether or not `@moix197/observability` is installed — there is zero runtime cost when it is absent.

### How it works

On the first rate-limit log call, the logger performs a one-time dynamic import:

```ts
const obs = await import("@moix197/observability");
```

- **If the import succeeds** and `obs.logger.warn` is a function, all subsequent `warn` calls are delegated to the observability logger. The `requestId` is automatically enriched from `obs.getRequestContext()?.requestId` (an `AsyncLocalStorage`-backed context value) unless the caller already provided one in the log meta.
- **If the import fails** (package not installed) or the resolved module does not expose the expected shape, the logger falls back to writing structured JSON lines to `process.stderr`:

```json
{ "level": "warn", "msg": "rate limit exceeded", "key": "rl:v1:...", "requestId": "req-abc123", ... }
```

The resolution result is **cached** — the dynamic import fires at most once per process lifetime. Subsequent log calls pay no import cost.

### requestId correlation

When a route passes `deps.getRequestId` to `rateLimit()`, its return value is included in every limit-hit log entry:

```ts
await rateLimit(req, policy, {
  getRequestId: () => req.headers.get("x-request-id") ?? undefined,
});
```

The caller-provided `requestId` always takes priority over the one read from the observability `AsyncLocalStorage` context. This means correlation works correctly even if the request reaches the rate-limit check before the observability middleware has populated its context.

### Dependency declaration

`@moix197/observability` appears **only** in `peerDependenciesMeta` as an optional peer — it is never in `dependencies` or required `peerDependencies`:

```json
{
  "peerDependenciesMeta": {
    "@moix197/observability": { "optional": true }
  }
}
```

This guarantees the package can be installed and used without `@moix197/observability` present.

### DI override for tests

Passing `deps.logger` in tests bypasses the resolver entirely — the provided logger is used as-is, and `getLogger()` is never called:

```ts
const mockLogger = { warn: vi.fn() };
await rateLimit(req, policy, { store, logger: mockLogger });
expect(mockLogger.warn).toHaveBeenCalledWith("rate limit exceeded", expect.objectContaining({ key: "..." }));
```

## Active Rate-Limit Policies

The following routes have tailored rate-limit policies applied. All other routes behind `customApiHandler` use the global default (400 req/min, fixed-window, keyed by IP).

### Auth and invite routes

| Route | Strategy | Limit | Window | keyBy |
|---|---|---|---|---|
| `api/auth/send-magic-link` | fixed-window, durable | 5 (no IP: 30 site-wide) | 60s | `["ip"]` |
| `api/auth/verify-otp` | fixed-window, durable | 5 (no IP: 30 site-wide) | 60s | `["ip"]` |
| `api/auth/pwa-bridge/create` | fixed-window, durable | 10 (no IP: 60 site-wide) | 60s | `["ip"]` |
| `api/auth/pwa-bridge/complete` | fixed-window, durable | 20 (no IP: 120 site-wide) | 60s | `["ip"]` |
| `api/auth/pwa-bridge/poll` | fixed-window, durable | 120 (no IP: 600 site-wide) | 60s | `["ip"]` |
| `api/auth/pwa-bridge/context` | fixed-window, durable | 30 (no IP: 300 site-wide) | 60s | `["ip"]` |
| `api/email/connect/gmail/claim` | fixed-window, durable | 120 (no IP: 600 site-wide) | 60s | `["ip"]` |
| `api/acceptinvite` | sliding-window | 10 | 60s | `["ip"]` |
| `api/generateWorkspaceInvite` | fixed-window | 20 | 3600s | `["userTenantId"]` |

### Payment routes

| Route | Strategy | Limit / Burst | Window / Rate | keyBy |
|---|---|---|---|---|
| `api/payments/paypal/capture` | token-bucket | burst: 30 | rate: 1/s | `["userTenantId"]` |
| `api/payments/paypal/create-order` | fixed-window | 20 | 60s | `["userTenantId"]` |
| `api/payments/paypal/create-subscription` | fixed-window | 10 | 60s | `["userTenantId"]` |
| `api/payments/checkout` | token-bucket | burst: 20 | rate: 1/s | `["userTenantId"]` |

### Upload, import, and processing routes

| Route | Strategy | Limit / Burst | Window / Rate | keyBy |
|---|---|---|---|---|
| `api/upload` | token-bucket | burst: 5 | rate: 1/s | `["ip"]` |
| `api/import` | token-bucket | burst: 3 | rate: 1/s | `["userTenantId"]` |
| `api/pdf/extract-and-update` | fixed-window | 5 | 60s | `["userTenantId"]` |

### Webhook routes

Webhook routes use `rateLimitWebhook` instead of `routeConfig.rateLimit` because they are raw Next.js route handlers, not wrapped in `customApiHandler`.

| Route | Source | Default policy |
|---|---|---|
| `api/webhooks/paypal` | `paypal` | fixed-window, 300 req/min |
| `api/webhooks/mercadopago` | `mercadopago` | fixed-window, 200 req/min |
| `api/webhooks/gmail/push` | `gmail` | fixed-window, 60 req/min |

### Not rate-limited via `customApiHandler`

| Route | Reason |
|---|---|
| `api/auth/[...nextauth]` | Uses NextAuth `createAuth()` factory, not `customApiHandler`. Gets no automatic default. |

> When adding a new high-risk route, set an explicit `rateLimit` policy in `routeConfig` rather than relying on the global default. Start with `observe: true` for at least one week to validate limits against real traffic before switching to enforce mode.

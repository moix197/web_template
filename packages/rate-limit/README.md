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

## Quick Start (pending)

_Filled in Phase 2 — covers `routeConfig.rateLimit` configuration on a real route, `observe: true` mode, and `RATE_LIMIT_ENABLED=false` kill switch._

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

## Strategies (pending)

_Filled in Phases 2–5 — covers fixed-window, sliding-window, and token-bucket semantics, use cases, and configuration examples._

## Configuration

| Environment variable | Default | Description |
|---|---|---|
| `RATE_LIMIT_ENABLED` | `true` | Set to `"false"` to disable all rate-limit enforcement globally (kill switch). |
| `RATE_LIMIT_TRUSTED_PROXY` | `false` | Set to `"true"` to trust `x-forwarded-for` headers for IP extraction. Only enable when the platform sits behind a trusted reverse proxy. |

Additional configuration options are specified per-route via `routeConfig.rateLimit` — see Quick Start (pending, Phase 2).

## Redis Fallback (pending)

_Filled in Phase 3 — covers the fail-open fallback behavior, per-instance degraded mode, and multi-instance deployment implications._

> **Multi-instance note:** When Redis is unavailable, the package falls back to a per-instance in-memory FIFO store. In multi-instance deployments this means limits are not globally enforced during Redis downtime. This is intentional degraded behavior — the package fails open, not closed.

## Webhook Integration (pending)

_Filled in Phase 6 — covers `rateLimitWebhook`, per-source config table, trust-boundary callout for `extractIp`, and the PayPal volume-vs-authenticity trade-off._

## Observability Integration (pending)

_Filled in Phase 7 — covers soft dependency on `@moix197/observability`, dynamic import, and requestId correlation when the observability package is present._

## Planned Adoption (Phase 8)

_Filled in Phase 8 — canonical adoption table covering 15 routes with recommended strategy, key composition, and notes._

# @moix197/observability

Structured logging, PII sanitization, circuit breaker, and duration tracking for the monorepo.

## Install

This package is a private workspace package — available automatically via npm workspaces.

---

## Logger

Server-only. Import from `@moix197/observability/server`.

```ts
import { logger } from "@moix197/observability/server";

logger.info("User logged in", { userId: "u1", action: "login" });
logger.warn("Slow query", { durationMs: 1200 });
logger.error("Unhandled exception", { error: err.message });
logger.debug("Cache miss", { key: "plans:tenant-abc" });
```

### API

| Method | Signature |
|---|---|
| `logger.debug` | `(message: string, meta?: Record<string, unknown>) => void` |
| `logger.info`  | `(message: string, meta?: Record<string, unknown>) => void` |
| `logger.warn`  | `(message: string, meta?: Record<string, unknown>) => void` |
| `logger.error` | `(message: string, meta?: Record<string, unknown>) => void` |

### Env vars

| Variable | Default | Description |
|---|---|---|
| `LOG_LEVEL` | `"info"` | Minimum level to emit. Accepted values: `debug`, `info`, `warn`, `error`. |
| `NODE_ENV` | — | Set to `"development"` to switch to pretty (key=value) output. |

### Output formats

**JSON (default — production/test):**
```json
{"level":"info","message":"User logged in","timestamp":"2026-05-22T20:00:00.000Z","userId":"u1","action":"login"}
```

**Pretty (NODE_ENV=development):**
```
[INFO] User logged in userId=u1 action=login
```

### ALS context attachment

When a request is active, `logger` automatically attaches `requestId` and `tenantId` from the AsyncLocalStorage context (via `@moix197/next-server`'s `tryGetRequestContext()`). When no scope is active (BullMQ worker, test, unauthenticated route) these keys are omitted entirely from the log entry — they are never emitted as `undefined`.

---

## Sanitizers

Client-safe. Import from `@moix197/observability`.

```ts
import { sanitizeObject, sanitizeWebhookPayload, PII_STRIP_FIELDS } from "@moix197/observability";
```

### `PII_STRIP_FIELDS`

Default set of field names redacted recursively:

```
email, password, token, secret, ssn, phone, creditCard, cardNumber, cvv, pan
```

### `sanitizeObject(obj, extraFields?)`

Recursively walks `obj` and replaces any key whose name is in `[...PII_STRIP_FIELDS, ...extraFields]` with `"[REDACTED]"`. Non-mutating — always returns a new object.

```ts
sanitizeObject({ email: "a@b.com", name: "Alice" });
// → { email: "[REDACTED]", name: "Alice" }

sanitizeObject({ nested: { token: "abc" } });
// → { nested: { token: "[REDACTED]" } }

sanitizeObject({ customField: "x" }, ["customField"]);
// → { customField: "[REDACTED]" }
```

Special cases:
- `null` → returned as-is
- `Date` instance → returned as-is (not recursed)
- `Buffer` → `"[REDACTED]"`
- function → `"[FUNCTION]"`
- circular reference → `"[CIRCULAR]"`
- primitive → returned as-is

### `sanitizeWebhookPayload(payload)`

Runs `sanitizeObject` first, then additionally strips payment-sensitive fields:
- `amount.value`
- `resource.id`
- `billing_agreement_id`
- `billing_token`

```ts
sanitizeWebhookPayload({
  email: "user@example.com",
  amount: { value: "99.00", currency: "USD" },
  billing_agreement_id: "BA-123",
});
// → { email: "[REDACTED]", amount: { currency: "USD" }, billing_agreement_id: omitted }
```

---

## Circuit Breaker

Server-only. Import from `@moix197/observability/server`.

Wraps async fire-and-forget operations (e.g., telemetry writes) to prevent a failing external system from impacting the main request path.

```ts
import { circuitBreaker } from "@moix197/observability/server";

await circuitBreaker.execute(async () => {
  await writeMetricToExternalSystem(data);
});
```

### State machine

```
           N failures
  closed ─────────────→ open
    ↑                     │
    │  success           cooldown
    │                     │
    └──── half-open ←─────┘
           │
           └─── failure → open
```

| Transition | Condition |
|---|---|
| `closed → open` | `failureCount >= FAILURE_THRESHOLD` consecutive failures (any success resets the count) |
| `open → half-open` | Time since `lastTransitionAt >= COOLDOWN_MS` |
| `half-open → closed` | Next `execute()` call succeeds |
| `half-open → open` | Next `execute()` call fails |

### Env vars

| Variable | Default | Description |
|---|---|---|
| `CIRCUIT_BREAKER_FAILURE_THRESHOLD` | `5` | Consecutive failures before opening. |
| `CIRCUIT_BREAKER_COOLDOWN_MS` | `30000` | Milliseconds to wait before entering half-open. |
| `OBSERVABILITY_WRITE_TIMEOUT_MS` | `3000` | Per-call timeout in ms; a slow fn counts as failure. |
| `OBSERVABILITY_WRITES_ENABLED` | `"true"` | Kill switch: set to any value other than `"true"` to disable all writes without changing state. |

### API

#### `circuitBreaker.execute(fn: () => Promise<void>): Promise<void>`

Runs `fn` through the breaker. Throws `CircuitOpenError` when state is `"open"` and cooldown has not elapsed. A call that exceeds `OBSERVABILITY_WRITE_TIMEOUT_MS` counts as a failure.

**Kill switch:** if `OBSERVABILITY_WRITES_ENABLED !== "true"`, returns immediately without calling `fn` or changing state.

#### `getState(): { state, failureCount, lastTransitionAt }`

Pure read of current module state. Never throws. Use this in health endpoints.

```ts
import { getState } from "@moix197/observability/server";

const { state, failureCount, lastTransitionAt } = getState();
```

#### `resetForTesting(): void`

Resets all module-level state to initial values (`closed`, `failureCount=0`, `lastTransitionAt=null`). **Only call from tests** — do not use in production code.

#### `CircuitOpenError`

Thrown by `execute()` when the breaker is open. Has `name === "CircuitOpenError"`.

```ts
import { CircuitOpenError } from "@moix197/observability/server";

try {
  await circuitBreaker.execute(fn);
} catch (err) {
  if (err instanceof CircuitOpenError) {
    // breaker is open — skip this write
  }
}
```

---

## trackDuration

Server-only. Import from `@moix197/observability/server`.

Wraps an async function, measures wall-clock duration via `performance.now()`, and logs the result via the structured logger.

```ts
import { trackDuration } from "@moix197/observability/server";

const result = await trackDuration("db.findUser", async () => {
  return await db.users.findOne({ _id: userId });
});
```

### Signature

```ts
function trackDuration<T>(
  label: string,
  fn: () => Promise<T>,
  opts?: {
    timeoutMs?: number;               // Reject after this many ms
    meta?: Record<string, unknown>;   // Extra fields merged into the log entry
  },
): Promise<T>
```

### Behavior

| Outcome | Log level | Log shape |
|---|---|---|
| Success | `info` | `logger.info(label, { durationMs, ...meta })` |
| Error / timeout | `warn` | `logger.warn(label + " failed", { durationMs, error: err.message, ...meta })` |

- `durationMs` is rounded to 2 decimal places.
- On error, the original error is re-thrown after logging.
- If `opts.timeoutMs` is provided, `fn()` is raced against a timeout that rejects with a `TimeoutError`. The timeout counts as an error.

```ts
// With timeout and metadata
await trackDuration(
  "paypal.captureOrder",
  () => paypal.captureOrder(orderId),
  { timeoutMs: 5000, meta: { orderId, tenantId } },
);
```

---

## Types

`JobStatus` and `JobStatusValues` are defined in `@moix197/helpers`, not in this package.

```ts
import { JobStatus, JobStatusValues } from "@moix197/helpers";
```

See `packages/helpers/src/types/statusTypes.ts` for the full set of status enums and helper functions (`isTerminalStatus()`, `isActiveStatus()`, etc.).

## User activity records

Routes with `routeConfig.observability` store one `userActivity` record per request. `outcome` (`ActivityOutcomeValues` in `@moix197/helpers`) says how the write ended:

| `outcome` | When |
|---|---|
| `success` | 1xx-3xx answer |
| `partial` | the route set `ctx.state.set(ACTIVITY_OUTCOME_STATE_KEY, "partial")` (`/api/bulkCreate` with some failed items; all failed = `failed`) |
| `refused` | 4xx answer: permission or field check in the handler, validation, not found, rate limit |
| `failed` | 5xx answer |

Client events (`/api/analytics/track`) have none. `GET /api/admin/user-activity` filters with `?outcome=`. A request without a tenant (creating a first workspace, or one refused before its membership was resolved) is not recorded: the record needs a `tenantId`, and a write that can only fail would count against the shared circuit breaker.

## Client event ingestion (`/api/analytics/track`)

The app route stores client events with `writeUserActivity`. The body must carry `activeTenant._id`; tenant / membership / user ids come from the caller's verified membership, and it is rate limited (200 requests/min per membership). There is no client helper: the unused `apps/base-app/src/lib/trackEvent.ts` (it sent only `{ events }`) was removed. A new caller posts `{ activeTenant: { _id }, events }`.

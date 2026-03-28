# Observability Plan — Final (Architecture Review v2 Applied)

## Context

The system has zero structured observability. All logging is `console.log/error` (98+ files) with no levels, no correlation, no metrics export. The system is launching soon, so heavy infra is overkill. Two primary needs:

1. **Queue & webhook visibility** — fire-and-forget flows that fail silently and are hard to test
2. **User behavior insights** — what features users actually use and where they struggle

**Key architectural principles**:
- Queue management reads from **Redis** (live state). Observability writes to **MongoDB** (historical analysis)
- Each domain owns its own config category — no shared mega-collection
- **Observability must never cause the incident it's trying to observe** — all observability writes are non-blocking with circuit breakers
- **No PII in logs or events** — sanitize job data, error messages, and webhook payloads before logging or persisting. Store ObjectIds (not PII) and resolve to display names at read time when needed.
- **System owner only** — all observability admin features use `allowedSystemRoles: ["owner"]` with `tenantId: process.env.SYSTEM_TENANT_ID`
- **Deployment model**: persistent Next.js server (non-serverless). Fire-and-forget `void` writes are safe in this context.
- **`requestId` propagation**: Use `AsyncLocalStorage` to propagate `requestId` from `apiHandler` through lifecycle hooks, queue jobs, and all downstream calls — avoids threading `requestId` through every function signature. Safe for persistent Next.js server.

---

## Phase 1: `@moix197/observability` Package (Shared Utilities)

**Goal**: Create the shared toolkit that all observability features depend on. Logger, sanitizers, duration tracking, `requestId` generation, and circuit breaker utilities.

### 1a. Structured Logger (thin custom wrapper, zero dependencies)

```typescript
const logger = createLogger({ service: "base-app" });

logger.info("Job completed", { queue: "email", jobId: "123", duration: 450 });
logger.warn("Slow query", { collection: "invoices", duration: 2300 });
logger.error("Webhook failed", { provider: "paypal", status: 500, error });
```

- **Log levels**: `debug`, `info`, `warn`, `error` — controlled by `LOG_LEVEL` env var
- **Default to `info` in production** — if `NODE_ENV=production` and `LOG_LEVEL=debug`, log a single warning that debug was suppressed
- **Structured JSON output**: `{ timestamp, level, service, message, requestId?, tenantId?, ...metadata }`
- **Pretty mode for dev**: Human-readable colored output when `NODE_ENV=development`
- **Implementation**: Thin custom wrapper (~50 lines) around `JSON.stringify` + `process.stdout.write`. Zero external dependencies. Rationale: consistent behavior across Next.js API routes and Node worker processes, no async stream loss on process exit, no supply-chain risk (this package will be imported everywhere)

### 1b. `requestId` Generation & Propagation via `AsyncLocalStorage`

- Generate `requestId` (UUID) in `apiHandler` on every request — two lines of code
- **Critical**: Generate `requestId` BEFORE the try/catch block so it is available in both the success and error paths. If generated inside the try block, the catch block cannot log it.
- **Return `requestId` in response headers**: Add `X-Request-Id: <requestId>` header to all API responses — allows frontend errors to be correlated with backend logs by developers or support. One-line addition.
- **Propagation via `AsyncLocalStorage`**: Store `requestId` in an `AsyncLocalStorage` context created in `apiHandler`. All downstream code (lifecycle hooks via `runConfigActions`, queue job enqueue, etc.) reads `requestId` from the store automatically — no parameter threading needed. Safe for persistent Next.js server. Implementation: ~15 lines in a `requestContext.ts` utility within the observability package.
- Add `requestId` as an optional field in `BaseJobData` type so queue jobs carry the originating request's ID (read from `AsyncLocalStorage` at enqueue time)
- Pass `requestId` to logger context automatically — all logs from one user action share the same ID
- This is cheap to implement now and expensive to retrofit later

### 1c. Shared Utilities

- **PII sanitizer**: `sanitizeForLog(data, stripFields?)` — strips known PII fields and truncates large payloads. Also sanitizes `errorMessage` fields that may contain user data (emails, names). **The default strip list is an exported constant** (`PII_STRIP_FIELDS`) for auditability and testing: `["email", "to", "phone", "name", "firstName", "lastName", "password", "token", "secret", "authorization", "cardNumber", "cvv", "ssn", "magicLink", "html", "approveUrl"]`. Callers can extend via `stripFields` parameter.
- **Webhook payload sanitizer**: Strips financially sensitive fields (`amount.value`, `resource.id`, billing agreement IDs) from webhook log payloads
- **`trackDuration(fn, opts?)`** — wraps an async function, returns `{ result, durationMs }`. Accepts optional `timeoutMs`; if exceeded, records `{ durationMs, timedOut: true }` instead of hanging
- **Circuit breaker for observability writes**: `safeObservabilityWrite(writeFn)` — a proper **3-state machine** (not just a timeout wrapper):
  - **States**: `closed` (normal — writes go through) → `open` (failing — all writes rejected immediately, no 500ms wait) → `half-open` (probing — allow one write through to test recovery) → back to `closed` on success
  - **Transitions**: Opens after `CIRCUIT_BREAKER_FAILURE_THRESHOLD` failures (default 5) within a 10-second window. Stays open for `CIRCUIT_BREAKER_COOLDOWN_MS` (default 30 seconds). Then enters half-open: allows one probe write. If probe succeeds → closed. If probe fails → open again.
  - **Per-write timeout**: Each write in `closed` or `half-open` state has a **500ms timeout** (`OBSERVABILITY_WRITE_TIMEOUT_MS`). Timeouts count as failures toward the threshold.
  - **Implementation**: Module-level state machine (~60 lines, zero dependencies). State: `{ state: "closed" | "open" | "half-open", failureCount, lastFailureTime, openedAt }`. No library needed.
  - **`safeObservabilityWrite` never throws synchronously** — the entire function body is wrapped in try/catch internally. A bug in the circuit breaker must not propagate to the calling route handler.
  - Controlled by env vars (all tunable without deploy):
    - `OBSERVABILITY_WRITES_ENABLED` — kill switch, no deployment needed
    - `OBSERVABILITY_WRITE_TIMEOUT_MS` — per-write timeout (default 500ms)
    - `CIRCUIT_BREAKER_FAILURE_THRESHOLD` — failures before opening (default 5)
    - `CIRCUIT_BREAKER_COOLDOWN_MS` — how long to stay open before probing (default 30000ms)
  - **When `OBSERVABILITY_WRITES_ENABLED=false`**: Returns early immediately. Queue dashboard still works (reads Redis), structured logger still outputs to stdout. "Observability off" means "no MongoDB writes", not "no logging".
- **Observability status types** — add `JobStatusValues` to `statusTypes.ts` upfront: `["completed", "failed", "throttled"]` as `const`. Define the full enum now rather than adding to it in later phases.
- **Shared TypeScript types** for observability events

### 1d. Health Check Endpoint

A minimal `/api/health` endpoint — ~20 lines, ships with Phase 1:

```typescript
// Returns { status: "healthy" | "degraded" | "unhealthy", checks: { mongo, redis, logger } }
GET /api/health
```

- **MongoDB**: Ping check (`db.admin().ping()`)
- **Redis**: `isRedisHealthy()` (already exists in queue package)
- **Logger**: Verify stdout is writable
- **No auth required** — health checks must be callable by deployment targets (load balancers, container orchestrators) without a token
- **Response codes**: `200` for healthy, `503` for unhealthy (at least one critical check failed), `200` with `"degraded"` if non-critical checks fail (e.g., Redis down but MongoDB up)

This is required before launch for any deployment target that needs readiness/liveness probes.

### 1e. Migration (high-value areas only)

Replace `console.log` in these files during this phase:
- `packages/queue/src/QueueManager.ts` — replace with logger
- `packages/queue/src/connection.ts` — replace with logger
- `packages/mailer/src/workers/emailWorker.ts` — replace with logger AND **remove PII** (currently logs `jobData.to` email addresses). Log `jobId` and `jobType` only. **Also sanitize the job return value** — the worker currently returns `{ success, messageId, to: jobData.to }`, and BullMQ stores return values in Redis. The `to` field (email address) would be visible in the Phase 2 queue dashboard. Strip it from the return value.
- `packages/next-ui/src/api/handlers/handler.ts` — add request-scoped logging with `requestId`
- Webhook route handlers (PayPal, MercadoPago) — structured logs with sanitized payloads (no `amount.value`, no `resource.id`)

Other files migrate organically over time.

### Package structure

```
packages/observability/
├── package.json         # name: "@moix197/observability"
│                        # peerDependencies: { "@moix197/db": "*" }
├── index.ts             # Client-safe exports ONLY: types + trackEvent
├── server.ts            # Server exports: logger, sanitizers, circuit breaker, requestContext
└── src/
    ├── logger.ts        # createLogger, log levels, pretty/JSON modes
    ├── sanitize.ts      # sanitizeForLog, sanitizeWebhookPayload, PII_STRIP_FIELDS constant
    ├── duration.ts      # trackDuration
    ├── circuitBreaker.ts # safeObservabilityWrite (3-state machine)
    ├── requestContext.ts # AsyncLocalStorage-based requestId propagation (~15 lines)
    ├── types.ts         # Shared observability types
    ├── client/
    │   └── trackEvent.ts # Client-safe trackEvent utility (Phase 4)
    └── __tests__/       # Unit tests for logger, sanitizer, duration, circuit breaker, requestContext
```

**Client/server barrel safety**: `safeObservabilityWrite` imports `addItemToDb` from `@moix197/db` (which imports Mongoose). It MUST only be exported from `server.ts`, never from `index.ts`. Add a barrel test asserting that `index.ts` has no transitive imports of `@moix197/db`, `mongoose`, or any server-only package. Follow the same pattern as `@moix197/server-helpers`.

**Dependency declaration**: `@moix197/db` must be declared as a `peerDependency` in `package.json` (same pattern as `@moix197/queue` uses with `@moix197/helpers`). The app provides the model — the package does not import it directly.

### Files to modify
- New: `packages/observability/` (full package)
- New: `/api/health` endpoint (~20 lines)
- Modify: `packages/queue/src/QueueManager.ts` — replace console with logger
- Modify: `packages/queue/src/connection.ts` — replace console with logger
- Modify: `packages/mailer/src/workers/emailWorker.ts` — replace console with logger, remove PII from logs AND return values
- Modify: `packages/next-ui/src/api/handlers/handler.ts` — add `requestId` generation (before try/catch) via `AsyncLocalStorage`, add `X-Request-Id` response header, request-scoped logging
- Modify: Webhook route handlers — structured logs with sanitized payloads
- Modify: `packages/queue/src/types.ts` — add optional `requestId` to `BaseJobData`
- Modify: `packages/helpers/src/types/statusTypes.ts` — add `JobStatusValues` enum (`["completed", "failed", "throttled"]`)
- Modify: `.env.example` — document all new env vars: `LOG_LEVEL`, `OBSERVABILITY_WRITES_ENABLED`, `OBSERVABILITY_WRITE_TIMEOUT_MS`, `CIRCUIT_BREAKER_FAILURE_THRESHOLD`, `CIRCUIT_BREAKER_COOLDOWN_MS`
- New: ESLint rule — `no-console` error in migrated directories (`packages/queue/src/`, `packages/mailer/src/workers/`, `packages/next-ui/src/api/handlers/`, webhook route handlers). Enforces migration boundary without requiring all 98+ files to be touched at once. Add as an ESLint override in the root config.

### Verification
- Run existing tests — no behavior change
- `LOG_LEVEL=debug npm run dev` — colored pretty logs in terminal
- `NODE_ENV=production` — one JSON object per line on stdout, no PII in any log line
- Verify email worker logs show `jobId`/`jobType` but NOT email addresses
- Verify email worker return value does NOT contain `to` field
- Verify webhook logs show `event_type`/`tenantId` but NOT `amount.value`/`resource.id`
- Unit tests for: logger output format, sanitizer strips all `PII_STRIP_FIELDS`, `trackDuration` records timing, circuit breaker state transitions (closed→open→half-open→closed), `requestContext` AsyncLocalStorage propagation
- **Barrel test**: verify `index.ts` exports contain no `@moix197/db` or Mongoose imports
- **Health check**: `GET /api/health` returns `200` with `{ status: "healthy" }` when all services up
- **`X-Request-Id` header**: verify all API responses include the header and it matches the `requestId` in logs
- **ESLint**: verify `console.log` in migrated directories triggers lint error

---

## Phase 2: Queue Management Dashboard (in `@moix197/queue`)

**Goal**: Real-time view of workers, queues, and jobs using BullMQ's existing Redis data. Uses the Phase 1 logger from day one.

### What to build

A dashboard UI that reads live state directly from BullMQ/Redis:

- **Worker status**: Which workers are running, paused, or stopped
- **Queue overview**: Job counts by status (waiting, active, completed, failed, delayed)
- **Job inspection**: View individual job data (sanitized — no PII), errors, stack traces, attempt history. **Apply `sanitizeForLog` to job return values as well as job data** — BullMQ stores return values in Redis and they may contain PII.
- **Controls**: Retry failed jobs, pause/resume queues, clean completed jobs — **all destructive actions require confirmation dialogs**

### RBAC prerequisite

Before building admin routes, **update the RBAC registry** to add permissions for observability categories to the system owner role. Without this, `requireUserWithRole` will reject the system owner even with `allowedSystemRoles: ["owner"]` if `requiredPermissions` is specified.

Add to the system owner role:
- `queueJobHistory:*` (for Phase 3)
- `userActivity:*` (for Phase 4)

Do this once in Phase 2 to cover all subsequent phases.

### Auth pattern (canonical for all observability admin routes)

```typescript
const { userToken, userTenant } = await requireUserWithRole({
    req,
    allowedSystemRoles: ["owner"],  // system owner only
    models: basicModels,
    action: "read",                 // or "update" for control actions
    category: "userTenants",
    data: { tenantId: process.env.SYSTEM_TENANT_ID },
    secret: process.env.NEXTAUTH_SECRET!,
    populate: { path: "tenantId" },
});
```

### Multi-tenant visibility

The queue dashboard is **system-owner-only** and shows data across all tenants. This is intentional — the system owner needs full visibility. Job payloads AND return values are sanitized via the Phase 1 `sanitizeForLog` utility before being served through the API.

### API design

- `GET /api/admin/queues` — list all queues with job counts
- `GET /api/admin/queues/[queueName]/jobs` — paginated job list (use `Queue.getJobs(types, start, end)` with explicit page size, NOT unbounded fetches)
- `GET /api/admin/queues/[queueName]/jobs/[jobId]` — single job detail (sanitized — both job data and return value)
- `POST /api/admin/queues/[queueName]/retry/[jobId]` — retry single failed job
- `POST /api/admin/queues/[queueName]/pause` — pause queue (logs action with `{ action: "pause", queueName, performedBy: userTenant._id }`)
- `POST /api/admin/queues/[queueName]/resume` — resume queue
- `POST /api/admin/queues/[queueName]/clean` — clean completed jobs (requires confirmation)

**Input validation**: All routes that accept `[queueName]` must validate it against the list of known/registered queues before passing to BullMQ. Reject unknown queue names with 400. This prevents confused deputy issues even behind auth.

All control actions (pause, resume, retry, clean) are logged as structured events: `{ action, queueName, performedBy, tenantId }` for audit trail.

### Worker status improvement

Add in-memory active job counter to `QueueManager` via worker `active`/`completed`/`failed` event subscription. This fixes the current `processing: 0` gap where the dashboard would misleadingly show zero active jobs under load.

### Dashboard UI — custom polling hook, NOT `useDashboardData`

The queue dashboard reads **live Redis data** via BullMQ APIs — not MongoDB. `useDashboardData` is designed for config-driven MongoDB-backed categories and is not appropriate here. Use a custom polling hook that calls the `/api/admin/queues/*` endpoints directly with a ~5s `setInterval`. The "never raw fetch() for dashboard data" invariant applies to config-driven data fetching, not to admin-specific endpoints that have no corresponding config category. **The polling hook should pause when the tab is hidden** (use `visibilitychange` event) to avoid unnecessary Redis reads during idle admin sessions.

### Files to modify
- Modify: `packages/queue/src/QueueManager.ts` — add query methods with pagination, add active job counter, add job data AND return value sanitization
- Modify: RBAC registry — add `queueJobHistory:*` and `userActivity:*` to system owner role
- New: `/api/admin/queues/` route tree
- New: Admin UI page for queue dashboard (custom polling hook, ~5s refresh)

### Verification
- Queue a job — see it appear in dashboard
- Fail a job — see error details (sanitized, no PII), click retry
- Pause a queue — see status change, check audit log entry
- Verify admin routes reject non-owner users
- Verify job payloads AND return values in API responses contain no PII fields

---

## Phase 3: `queueJobHistory` Config (Historical Job Trends)

**Goal**: Persist queue job outcomes to MongoDB for historical trend analysis. Complements Phase 2's live Redis view with "what happened last week."

### Config-driven category with model injection

`queueJobHistory` is a **config category** (gets auto-generated read endpoints, validation, admin forms). The write path uses **dependency injection**: `QueueManager` receives the model at initialization via a new `models` parameter (same pattern as webhook handlers).

### Schema

```typescript
{
  tenantId: ObjectId,
  queue: string,           // e.g., "email", "subscription", "ai-pipeline"
  jobId: string,
  jobName: string,
  status: string,          // Uses JobStatusValues from statusTypes.ts: "completed" | "failed" | "throttled". NO "retrying" — record only terminal states (one record per job final outcome)
  duration: number,        // ms
  attempts: number,
  error: string | null,    // MUST be sanitized via sanitizeForLog() before write — payment/email processor errors contain PII (emails, partial card numbers, customer names)
  metadata: Record<string, unknown>,  // job-specific summary, sanitized (no PII). Expected fields vary by queue: e.g., { emailType, recipientCount } for email, { subscriptionId } for subscription
  requestId: string | null, // from originating API request (Phase 1)
  createdAt: Date,
  // TTL index: auto-delete after 14 days
}
```

**Key design decisions**:
- **One record per job terminal state** — a job retried 3x then failed produces ONE record with `status: "failed"`, `attempts: 3`. Not 4 separate records.
- **Status values from `statusTypes.ts`** — uses `JobStatusValues` added in Phase 1. Never invent strings.
- **TTL index**: Models are hand-written Mongoose schemas in `apps/base-app/src/data/models/`. TTL is a concrete Mongoose index declaration, not something to "verify":
  ```typescript
  QueueJobHistorySchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 14 }); // 14 days
  ```

### Indexes

- `{ tenantId: 1, queue: 1, createdAt: -1 }` — tenant-scoped queries
- `{ queue: 1, createdAt: -1 }` — system-owner cross-tenant queries (explicit invariant exception, documented)
- `{ requestId: 1 }` — **sparse index** for incident correlation queries (find all job history for a single request). Sparse because not all jobs originate from an API request.

### Write path (in `@moix197/queue`)

```
Job completes/fails
  → Worker completed/failed event handler in QueueManager
  → Calls safeObservabilityWrite() (Phase 1 circuit breaker)
    → addItemToDb({ category: "queueJobHistory", ... }) using injected model
    → On failure: logs to stdout, does NOT throw (job is not marked as failed)
```

- Model injection: Add `observabilityModels` parameter to `QueueManager.initialize()`. The app passes models during startup.
- Register the `queueJobHistory` model during `QueueManager.initialize()` BEFORE starting workers (avoids `ensureIndexes` race condition)
- Write failures are **silent** — logged to stdout but never thrown. A failed history write must not affect job processing.

### Admin view

- System-owner-only admin page: job success/failure rates over time, slowest jobs, most-failed queues
- Filter by queue, status, date range
- Uses the config-driven read endpoints (this is MongoDB-backed, so `useDashboardData` IS appropriate here, unlike Phase 2)

### Files to modify
- New: Config category for `queueJobHistory` in `apps/base-app/src/data/config/`
- New: Model file in `apps/base-app/src/data/models/` with explicit TTL index and compound indexes
- Modify: `packages/queue/src/QueueManager.ts` — add `observabilityModels` to `initialize()`, add worker event handlers that persist job outcomes via circuit breaker
- Modify: `packages/queue/src/types.ts` — add `observabilityModels` to config types
- New: Admin UI for historical queue trends

### Verification
- Run queue jobs — check `queueJobHistory` collection has entries with correct status/duration/attempts
- Fail a job — check error captured (sanitized, no PII) and `attempts` count is correct
- Verify one record per terminal state (not one per attempt)
- Simulate MongoDB write failure — verify job still completes successfully, failure logged to stdout
- Set `OBSERVABILITY_WRITES_ENABLED=false` — verify no writes happen, jobs unaffected
- Wait for TTL — verify old records auto-expire
- Verify admin route rejects non-owner users

---

## Phase 4: `userActivity` Config (User Behavior Tracking + Future Activity Log)

**Goal**: Understand what features users actually use and where they encounter errors. This single collection serves dual purposes: system-owner observability now, and tenant-facing activity logs in the future.

### Dual-purpose design (one collection, two read paths)

`userActivity` is a **single collection** that supports two access patterns:

1. **System owner read path** (observability) — cross-tenant, raw data, `allowedSystemRoles: ["owner"]` with `SYSTEM_TENANT_ID`. Available from day one.
2. **Tenant read path** (activity log) — same collection filtered by `tenantId`, with a display-friendly API that resolves ObjectIds to display names (populates `userTenantId` → user display name, resolves `category` + `metadata` into human-readable descriptions). Tenant-scoped RBAC. **Built later as an extension — no new collection needed.**

This avoids duplicating writes to separate collections. The data is identical; the difference is access control and presentation at the read layer.

**Key implication for schema design**: Store ObjectIds (not PII) in all fields. `userTenantId` is already an ObjectId. Record references in `metadata` should also be ObjectIds (e.g., `{ recordId: "ObjectId" }` not `{ recordName: "John's Invoice" }`). Resolve to display names at **read time** via population. This preserves the "no PII in observability data" rule while making the data usable for tenant-facing display later.

### Config-driven category

```typescript
{
  tenantId: ObjectId,
  userTenantId: ObjectId | null,  // null for system-level actions (system owner operating on system.X)
  source: string,                 // "server" | "client" — separates API-originated events from UI-originated events. Prevents analytical confusion when querying by action (server "create" vs client "filter_applied" have completely different semantics)
  category: string,               // which config category they interacted with
  action: string,                 // Server: "create" | "update" | "delete" | "error". Client: "validation_error" | "filter_applied" | "view_changed" | "sort_changed" | "switch_workspace"
  metadata: Record<string, unknown>,  // sanitized — ObjectIds for record refs, no PII. e.g., { recordId, page, duration, failedFields }
  requestId: string | null,       // from Phase 1 (always present for server events, null for client events)
  createdAt: Date,
  // TTL index: auto-delete after 90 days
}
```

**Key design decisions**:
- **No `"view"` action initially** — page view events are too high-volume for MongoDB documents. Defer to Redis counters or a future analytics solution. Track only CRUD actions, errors, and meaningful UI interactions.
- **`metadata` stores ObjectIds, not display names** — resolve at read time for the tenant-facing activity log. This keeps writes PII-free.
- **`metadata.errorMessage` is always sanitized** — apply `sanitizeForLog` before write to strip PII from error messages
- **Write amplification strategy**: Use **async fire-and-forget** (`safeObservabilityWrite` without `await`) — reduces latency impact on API responses. Accept that some records may be silently lost on process restart. This is acceptable for analytics data. (Safe because deployment is persistent server, not serverless.)
- **`userTenantId` is nullable** — system-level actions (system owner on `system.X` categories) use `SYSTEM_TENANT_ID` as `tenantId` and `null` for `userTenantId`

### Indexes

- `{ tenantId: 1, category: 1, createdAt: -1 }` — feature usage queries + tenant activity log
- `{ tenantId: 1, userTenantId: 1, createdAt: -1 }` — per-user activity queries + per-user activity log
- `{ tenantId: 1, action: 1, createdAt: -1 }` — error frequency queries
- `{ requestId: 1 }` — **sparse index** for incident correlation (find all activity for a single request). Sparse because client events have no `requestId`.

### Where to hook in

#### Backend instrumentation

**1. `apiHandler` — accepts optional `{ category, action }` context**

The `apiHandler` currently has no knowledge of which config category or business action a request targets. Add an optional options parameter:

```typescript
function apiHandler(handlers: Handlers, options?: { category?: string; action?: string }) {
    return async function (req: Request) {
        const requestId = generateRequestId(); // BEFORE try/catch
        const startTime = Date.now();
        try {
            const result = await handlers[method]!(req);
            // Fire-and-forget activity log
            if (options?.category) {
                void safeObservabilityWrite(() => logActivity({
                    category: options.category,
                    action: options.action || method,
                    duration: Date.now() - startTime,
                    requestId,
                }));
            }
            return NextResponse.json({ err: false, ...result });
        } catch (error) {
            void safeObservabilityWrite(() => logActivity({
                category: options?.category || req.url,
                action: "error",
                error: sanitizeForLog(error.message),
                requestId,
            }));
            // ... existing error handling ...
        }
    };
}
```

When `options` is not provided, default to `{ category: req.url, action: req.method }` — this logs something useful immediately. The 4 generic CRUD routes (`/api/create`, `/api/update`, `/api/getData`, `/api/delete`) are the high-value targets: they handle ALL config-driven CRUD. Instrument these first by passing `{ category }` extracted from the request body.

**2. `runConfigActions` — automatic lifecycle hook instrumentation**

Instead of adding observability hooks to every config, instrument `runConfigActions` in `packages/server-helpers/addValuesFromConfig.ts` itself. This function already processes ALL lifecycle hooks for ALL config-driven operations. Adding timing/tracking there gives automatic observability across every category with **zero config changes**:

```typescript
async function runConfigActions(options) {
    const startTime = Date.now();
    // ... existing hook execution logic ...
    // After all hooks execute:
    void safeObservabilityWrite(() => logActivity({
        category: options.mainOperation?.category,
        action: `hook:${hookPhase}`,  // e.g., "hook:afterNew"
        metadata: {
            hookCount: config.length,
            duration: Date.now() - startTime,
        },
    }));
    return { resultValues, sideEffects };
}
```

This answers: "Which categories have slow hooks?" "Which hooks fail most often?" — without touching any config.

#### Frontend instrumentation

**`trackEvent` client utility** — batched, fire-and-forget:

```typescript
// packages/observability/src/client/trackEvent.ts
let eventBuffer: TrackEventPayload[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;

export function trackEvent(category: string, action: string, metadata?: Record<string, unknown>) {
    eventBuffer.push({ category, action, metadata, timestamp: Date.now() });

    if (eventBuffer.length >= 10) {
        flushEvents();
    } else if (!flushTimer) {
        flushTimer = setTimeout(flushEvents, 5000);
    }
}

async function flushEvents() {
    if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
    if (eventBuffer.length === 0) return;
    const batch = [...eventBuffer];
    eventBuffer = [];
    // tenantId and userTenantId derived from session on the server
    fetch("/api/analytics/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ events: batch }),
        keepalive: true,  // survives page navigation
    }).catch(() => {}); // Silent failure — analytics data is expendable
}

// Flush on tab hide / page navigation — covers cases where 5s timer hasn't fired yet
if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
        if (document.hidden) flushEvents();
    });
}
```

**`/api/analytics/track` server-side validation**: The batch endpoint must validate that the `events` array length is bounded (**max 50 events per request**) and that each event matches the expected shape (`{ category: string, action: string, metadata?: object, timestamp: number }`). Reject malformed or oversized payloads with 400. This prevents write amplification from malformed or malicious clients.

**Concrete injection points:**

- **Form validation errors** — in `BasicForm.submitForm()` → `errorCb`:
  ```typescript
  trackEvent(category, "validation_error", { failedFields: errorObj.fields, operationType });
  ```
- **Dashboard filter/sort/view changes** — in `CategoryPage` callbacks:
  ```typescript
  trackEvent(category, "filter_applied", { filterFields: Object.keys(activeFilters) });
  trackEvent(category, "sort_changed", { field, order });
  trackEvent(category, "view_changed", { view });
  ```
- **Workspace switches** — in the workspace switcher callback in `layout.tsx`:
  ```typescript
  trackEvent("workspaces", "switch_workspace", { fromTenantId: activeTenant?._id });
  ```

**`/api/analytics/track` endpoint security**: Derives `tenantId` and `userTenantId` from the authenticated session token — **NEVER accepts these from the request body**. Requires a valid session (rejects unauthenticated requests). Accepts batched events. **Sets `source: "client"` on all events server-side** — never trust the client to set this. This is a dedicated write endpoint that bypasses `apiHandler` instrumentation to avoid double-counting (apiHandler would log its own `source: "server"` event for the batch request itself).

### Future extension: tenant-facing activity log

When needed, add without duplicating data:
- **New read endpoint**: `/api/activity-log` — same `userActivity` collection, filtered by `tenantId`, populates `userTenantId` → display name and resolves record ObjectIds in metadata to human-readable references
- **New RBAC permission**: `activityLog:read` added to tenant roles (e.g., `owner`, `projectDirector`)
- **New UI page**: tenant dashboard page showing "Recent activity" — uses the display-friendly read endpoint
- **No new collection, no new writes** — the observability write path (fire-and-forget via `apiHandler` and `runConfigActions`) already captures everything. The activity log is purely a read-path extension with population and formatting.

### Files to modify
- New: Config category for `userActivity` in `apps/base-app/src/data/config/`
- New: Model file in `apps/base-app/src/data/models/` with TTL index and compound indexes
- New: `trackEvent` client utility in `packages/observability/src/client/trackEvent.ts` (client-safe export via `index.ts`)
- New: `/api/analytics/track` endpoint (authenticated, derives IDs from session, accepts batched events)
- Modify: `packages/next-ui/src/api/handlers/handler.ts` — add optional `{ category, action }` parameter, add fire-and-forget activity logging
- Modify: `packages/server-helpers/src/addValuesFromConfig.ts` — instrument `runConfigActions` with automatic activity tracking
- New: Admin analytics page (system-owner-only)

### Verification
- Perform CRUD operations — check events recorded in `userActivity` with correct category/action
- Trigger an API error — check it appears with `action: "error"` and sanitized error message (no PII)
- Verify `/api/analytics/track` rejects unauthenticated requests
- Verify `/api/analytics/track` ignores `tenantId`/`userTenantId` from request body
- Verify batched events from `trackEvent` are all persisted
- Check admin page shows aggregated usage data
- Verify no PII in any tracked event's metadata — only ObjectIds for record references
- Simulate slow MongoDB — verify API response times are unaffected (fire-and-forget write)
- Verify admin route rejects non-owner users
- Verify `runConfigActions` instrumentation captures hook execution timing

---

## Phase 5: Future Enhancements (As Needed)

### 5a. Additional Domain Configs
- `emailEvents` — email send/delivery/bounce tracking
- `webhookEvents` — incoming/outgoing webhook transaction log
- `systemEvents` — infrastructure-level events (deployments, config changes). Uses `SYSTEM_TENANT_ID` as tenantId for all records.
- Each gets its own config category with appropriate schema, indexes, and TTL

### 5b. Full Request Correlation Propagation
- Pass `requestId` through queue jobs → webhook calls → downstream service calls
- All logs and events for one user action share the same `requestId`
- **When**: After Phases 1-4 are stable and you have production issues that are hard to trace
- Note: `requestId` generation already exists from Phase 1. This phase is about propagating it through the full call chain.

### 5c. Tenant Fairness Observability
- Log throttled jobs (where `acquireTenantSlot` returns `false`) as `"throttled"` events in `queueJobHistory`
- Gives visibility into backpressure per tenant

### 5d. External Monitoring
- **Sentry** — error alerting (~$26/mo)
- **Grafana Cloud free tier** — 50GB logs, 10k metrics
- **Uptime monitoring** — BetterUptime/UptimeRobot (free tier) for health check alerts
- **OpenTelemetry** — standard instrumentation, export to any backend
- **`pino` migration** — if log volume demands async write performance, consider migrating the thin wrapper to `pino`
- **When**: When you have paying users, need SLAs, or debugging becomes a recurring time sink

### 5e. Tenant-Scoped Queue Job History
- Allow tenant admins to see their own job history (e.g., debugging stuck subscription renewals or failed email notifications)
- The `queueJobHistory` schema already includes `tenantId` and the indexes support tenant-scoped queries
- Add `queueJobHistory:read` to tenant owner role in industry RBAC configs
- Add a tenant-scoped read route that filters by `tenantId: userTenant.tenantId._id`
- **When**: After Phase 3 is stable and tenants request visibility into their own job failures

### 5f. Tenant-Facing Activity Log (read-path extension of `userActivity`)
- Same `userActivity` collection — no new writes, no new collection
- New `/api/activity-log` endpoint: filters by `tenantId`, populates `userTenantId` → display name, resolves record ObjectIds in metadata to human-readable references
- **Security**: The read route MUST filter by `tenantId` derived from the authenticated user's `userTenant.tenantId` — never from a request parameter. This prevents cross-tenant data leakage.
- New RBAC permission: `activityLog:read` for tenant roles
- New tenant dashboard page: "Recent activity" view
- **When**: When tenants need audit trail visibility or "what happened" context

---

## Implementation Priority

| Phase | What | Effort | Value | When |
|-------|------|--------|-------|------|
| 1 | `@moix197/observability` package (logger + AsyncLocalStorage requestId + sanitizers + 3-state circuit breaker + health check + ESLint migration enforcement) | ~1 session | High — foundation for everything else | First |
| 2 | Queue Management Dashboard (Redis live state, custom polling hook with visibility pause, RBAC update, queue name validation) | ~1-2 sessions | High — immediate operational control | Second |
| 3 | `queueJobHistory` config (historical trends, 14-day TTL, sparse requestId index, explicit error sanitization) | ~1 session | High — answers "what failed last week" | Third |
| 4 | `userActivity` config (dual-purpose with `source` field, sparse requestId index, apiHandler + runConfigActions instrumentation + frontend trackEvent with visibilitychange flush + batch validation) | ~1-2 sessions | Medium — informs product decisions, enables future tenant activity log | After launch |
| 5 | Domain configs + correlation + tenant-scoped history + tenant activity log + external monitoring | Varies | Medium-High | As needed |

---

## Principles

- **No new infra until needed** — Redis (already there) + MongoDB + stdout are enough for launch
- **Redis for live, Mongo for historical** — clean separation, no redundant storage
- **Per-domain ownership** — each concern gets its own config category with appropriate schema, indexes, and TTL
- **Structured from day one** — JSON logs now means any future tool (Grafana, Datadog, ELK) can ingest without migration
- **Instrument the invisible** — queues and webhooks first, because those are the flows you can't see
- **No PII in logs or events** — sanitize everything: job data, error messages, webhook payloads, job return values. Store ObjectIds and resolve to display names at read time.
- **TTL everything** — observability data auto-expires to avoid unbounded storage growth
- **Shared toolkit, not a mega-model** — `@moix197/observability` provides utilities; each domain owns its data
- **Observability writes are expendable** — 3-state circuit breaker (closed→open→half-open) + kill switch + fire-and-forget. Never block business logic.
- **System owner only (initially)** — all admin observability routes use `allowedSystemRoles: ["owner"]` with `SYSTEM_TENANT_ID`. Tenant-scoped access added later as Phase 5 extensions.
- **Zero external dependencies in the observability package** — thin custom logger, no `pino` until needed
- **One collection, two read paths** — `userActivity` serves both system-owner observability and future tenant-facing activity logs. Avoid duplicating writes to separate collections; differentiate at the read layer.
- **Instrument infrastructure, not configs** — add observability to `apiHandler` and `runConfigActions` (which process all config-driven operations), not to individual config files. Zero per-config wiring needed.
- **Client/server barrel safety** — `index.ts` exports only client-safe code (types + `trackEvent`). Server-only code (logger, circuit breaker, DB writes) exports only from `server.ts`. Enforce with barrel tests.
- **`requestId` propagation via `AsyncLocalStorage`** — no parameter threading. `apiHandler` creates the context, all downstream code reads from it. `X-Request-Id` response header for frontend correlation.
- **Separate server and client event sources** — `source: "server" | "client"` in `userActivity` prevents analytical confusion between API operations and UI interactions.
- **Security boundaries are explicit** — PII strip list is an exported constant, queue name validation rejects unknowns, tenant-facing read paths always filter by authenticated `tenantId`.
- **Enforce migration boundaries** — ESLint `no-console` override in migrated directories prevents backsliding.

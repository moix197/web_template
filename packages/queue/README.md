# @moix197/queue

Domain-agnostic BullMQ infrastructure layer. This package provides reliable background job processing using **BullMQ** and **Redis** with zero business logic — consumer packages own their queue names, job data types, and worker processors.

> **Server-only package.** Import types from `@moix197/queue` (safe in client and server). Import runtime functions from `@moix197/queue/server` (server only).

---

## Exports

Two entry points:

| Import path | Use case |
|---|---|
| `@moix197/queue` | Types only — safe in client and server |
| `@moix197/queue/server` | QueueManager, connection management, convenience functions — **server only** |

---

## Quick Start

A consumer package integrates with the queue system in three steps:

**1. Define a local queue name constant** in your package's `src/constants.ts`:

```typescript
export const MY_QUEUE = "my_queue" as const;
```

Re-export from your package's `server.ts`:

```typescript
export { MY_QUEUE } from "./src/constants";
```

**2. Register a worker** to process jobs:

```typescript
import { QueueManager } from "@moix197/queue/server";
import type { QueueJob, GenericJobData } from "@moix197/queue";
import { MY_QUEUE } from "./constants";

// `job.data` is `unknown` by default; annotate the shape your queue carries.
QueueManager.registerWorker(MY_QUEUE, async (job: QueueJob<GenericJobData & { type: string }>) => {
    const { type, tenantId, ...data } = job.data;
    // Process job based on type
}, 5); // concurrency
```

**3. Enqueue jobs** — the queue is auto-registered on first `addJob()`:

```typescript
import { addJob } from "@moix197/queue/server";
import { MY_QUEUE } from "./constants";

await addJob(MY_QUEUE, "my-job-name", {
    type: "PROCESS_ITEM",
    tenantId: "abc123",
    itemId: "xyz789",
}, { delay: 2000 });
```

---

## Lazy Registration

Queues are created on first use — no upfront registration needed:

- `addJob()` and `addRecurringJob()` call `registerQueue()` internally before accessing the queue.
- `registerQueue()` is idempotent — calling it multiple times for the same queue name is safe.
- In dev mode (`NODE_ENV !== "production"`), a log line is emitted: `[Queue] Registered queue: "my_queue"`.

This means a package that only enqueues jobs (but doesn't process them) never needs to call `registerWorker()` — just call `addJob()` and the queue is created automatically.

---

## API / Available Methods & Components

### QueueManager (singleton)

The core class, accessed as a singleton via `import { QueueManager } from "@moix197/queue/server"`.

| Method | Description |
|---|---|
| `initialize(customConfig?)` | Set up Redis connection and default job options. Called once at app startup. |
| `registerQueue(queueName)` | Create a BullMQ Queue instance. Idempotent. |
| `registerWorker(queueName, processor, concurrency?)` | Create a BullMQ Worker for a queue. Pass concurrency as argument (default: 5). |
| `addJob(queueName, jobName, data, options?)` | Add a job to a queue. Auto-registers the queue if needed. |
| `addRecurringJob(queueName, jobName, data, cronPattern)` | Add a cron-based recurring job (cron evaluated in UTC). Auto-registers the queue. BullMQ: `upsertJobScheduler(jobName, { pattern, tz: "UTC" }, { name: jobName, data, opts })`, so calling it again for the same `jobName` updates the one scheduler instead of adding a duplicate. |
| `removeAllRepeatingJobs(queueName)` | Remove every job scheduler and legacy repeatable from a queue; returns the count. Used on startup for clean slate. |
| `getQueue(queueName)` | Get BullMQ Queue instance by name. |
| `getWorker(queueName)` | Get BullMQ Worker instance by name. |
| `getQueueMetrics(queueName)` | Get job counts (waiting, active, completed, failed, delayed, paused). |
| `getAllQueueMetrics()` | Get metrics for all registered queues. |
| `getWorkerStatus()` | Get running state and concurrency of all workers. |
| `shutdown()` | Gracefully close all workers, queues, and Redis connection. |
| `isInitialized()` | Check if the queue system has been initialized. Always `true` with the inline driver. |
| `getDriver()` | Active driver from `QUEUE_DRIVER`: `"bullmq"` (default) or `"inline"`. |
| `runDueRecurringJobs(now?, windowMinutes?)` | Inline only. For each stored recurring job, takes the latest cron occurrence in `(now - windowMinutes - 60s, now + 30s]` (default window 5). It claims that occurrence if a claim fn is set, then runs it. Returns `RecurringJobRunResult[]` (`completed` / `failed` / `skipped`, with `occurrence`). Throws in bullmq mode. Cron is evaluated in UTC, the same as the BullMQ schedulers. |
| `setRecurringRunClaim(fn \| null)` | Inline only. `fn(key, occurrence) => Promise<boolean>` atomically records the run (`key` = `queue:jobName`). A job runs only when the claim returns `true`; a claim that throws reports the job as `failed`. The app uses `claimRecurringJobRun` from `@moix197/db/server`. |
| `setInlineDefer(fn \| null)` | Inline only. Hook that defers job execution, e.g. next/server `after()`. `fn(task)` returns `false` when it can't defer and the job then runs awaited. |
| `getInlineRecurringJobs()` | Inline only. Stored recurring job definitions `{ queueName, jobName, data, cronPattern }`. |

**Recurring jobs (BullMQ driver).** Recurring jobs are BullMQ job schedulers keyed by `jobName`. Cron patterns run in UTC. Runs on bullmq 6 (ioredis 5 as its optional `ioredis >=5` peer). Older releases created legacy repeatables (`queue.add` with `repeat`, keyed by a hash or an old `name:jobId:...` key), which bullmq 6 no longer runs and its `getJobSchedulers()` rejects. The first `addRecurringJob()` or `removeAllRepeatingJobs()` call per queue and process removes them with `removeJobScheduler`, so they don't fire next to the new schedulers. Legacy and scheduler entries share BullMQ's `repeat` set: the sweep reads its raw ids (`queue.backend.getJobSchedulersRange`) and any id without scheduler metadata (`queue.backend.isJobScheduler` false) counts as legacy. The same sweep removes pending delayed jobs whose `repeatJobKey` is a removed legacy key (old `name:jobId:...` keys' next run), so no legacy run fires after it. A failed sweep is retried on the next call.

### Convenience Functions

Exported from `@moix197/queue/server` — these use dynamic imports internally:

| Function | Description |
|---|---|
| `initializeQueues(customConfig?)` | Calls `QueueManager.initialize()` |
| `shutdownQueues()` | Calls `QueueManager.shutdown()` |
| `addJob(queueName, jobName, data, options?)` | Calls `QueueManager.addJob()` |
| `addRecurringJob(queueName, jobName, data, cronPattern)` | Calls `QueueManager.addRecurringJob()` |
| `getQueueMetrics()` | Calls `QueueManager.getAllQueueMetrics()` |
| `getWorkerStatus()` | Calls `QueueManager.getWorkerStatus()` |

### Inline Driver (`QUEUE_DRIVER=inline`)

Serverless mode (e.g. Vercel) with no Redis and no persistent workers. The `QueueManager` API is unchanged:

- `initialize()` opens no connection. `registerQueue()` is a no-op.
- `registerWorker(queue, processor)` stores the processor (concurrency is ignored).
- `addJob()` runs the processor in-process with a job-shaped object (`id`, `name`, `data`, `queueName`, `opts`, `attemptsMade: 0`, no-op `updateProgress` / `log` / `moveToDelayed`). It throws if no processor is registered for the queue. Processor errors are logged (job id, name, attempt, error and stack; never `job.data`, which carries magic-link tokens, invite URLs and emails), not thrown, the same as a failed BullMQ job. A `jobId` that is already in flight in this process is skipped. `delay` is ignored, with a warning above 60s. There are no retries.
- Job data leaving the process goes through `sanitizeJobData` (`sanitizeObject` plus the shared `JOB_SECRET_FIELDS`: `to`/`cc`/`bcc`/`magicLink`/`approveUrl`/`html`): job history writes, the admin listing (`getJobsByQueue`) and `/api/admin/queue-history` (`redactJobHistoryRecord`, also covers older rows).
- Job data is JSON round-tripped at enqueue (`toSerializedJobData`), the same as BullMQ storing it in Redis: processors get ObjectIds and Dates as strings, `undefined` dropped, and no references shared with the caller. Write processors for plain JSON in both drivers.
- `addRecurringJob()` stores the definition and `removeAllRepeatingJobs()` clears a queue's definitions. Nothing runs until `runDueRecurringJobs()` is called (the app calls it from `/api/cron/tick`).
- Tenant fairness is bypassed: `getTenantFairnessRedis()` returns `null`, and `acquireTenantSlot(null, …)` always grants.

| Function | Description |
|---|---|
| `getQueueDriver()` / `isInlineQueueDriver()` | Read `QUEUE_DRIVER`. |

### Connection Utilities

| Function | Description |
|---|---|
| `getRedisConnection(options?)` | Get or create Redis connection (singleton). Defaults to `getQueueConfig().redis` when no options are passed. |
| `getRedisOptionsFromEnv()` | Redis options from `REDIS_URL` (`redis://` / `rediss://` with TLS, user, password, db) or `REDIS_HOST`/`REDIS_PORT`. |
| `closeRedisConnection()` | Gracefully close the Redis connection. |
| `getConnectionStatus()` | Returns current Redis connection status string. |
| `isRedisHealthy()` | Pings Redis and returns `true` if healthy. |

### Tenant Fairness

Lua-based per-tenant concurrency limiting. Prevents one burst tenant from starving others in a shared queue.

| Function | Description |
|---|---|
| `getTenantFairnessRedis()` | Shared Redis connection, or `null` with the inline driver. Pass the result to acquire/release. |
| `acquireTenantSlot(redis, queueName, tenantId, max, ttl)` | Atomically acquire a processing slot. Returns `true` if acquired, `false` if at max. `redis = null` always returns `true`. |
| `releaseTenantSlot(redis, queueName, tenantId)` | Release a processing slot. Must be called in a `finally` block. No-op when `redis` is `null`. |
| `getTenantSlotKey(queueName, tenantId)` | Returns the Redis key: `${queueName}:active:${tenantId}`. |

**Pattern:**

```typescript
const redis = getTenantFairnessRedis(); // null in inline mode → always acquired
const acquired = await acquireTenantSlot(redis, queueName, tenantId, max, ttl);
if (!acquired) {
    // Delay and retry — tenant is at max concurrency
    await job.moveToDelayed(Date.now() + delayMs);
    return;
}
try {
    // Process job
} finally {
    await releaseTenantSlot(redis, queueName, tenantId);
}
```

Both acquire and release use Lua scripts for atomicity (no TOCTOU race). Slots have a TTL that auto-releases on worker crash.

### Constants

| Constant | Description |
|---|---|
| `CRON_PATTERNS` | Pre-defined cron strings: `EVERY_1_MINUTES`, `EVERY_5_MINUTES`, `EVERY_15_MINUTES`, `HOURLY`, `DAILY`, `WEEKLY` |
| `DEFAULT_JOB_OPTIONS` | Default job options: 3 attempts, exponential backoff (5s), 24h completed retention, 7d failed retention |
| `TENANT_FAIRNESS_DEFAULTS` | Default fairness config: `maxConcurrentPerTenant: 1`, `delayWhenThrottled: 30000`, `ttlSeconds: 600` |

### Types

Exported from `@moix197/queue` (client-safe):

| Type | Description |
|---|---|
| `BaseJobData` | Base interface for job data: `{ tenantId, createdBy?, metadata? }` |
| `GenericJobData` | Extends `BaseJobData` with `category`, `itemId?`, `data` |
| `ScheduledJobData` | Extends `BaseJobData` with `jobType`, `jobName`, `data?` |
| `JobResult` | `{ success, message?, data?, error? }` |
| `QueueMetrics` | Job counts per queue |
| `AllQueueMetrics` | `Record<string, QueueMetrics>` |
| `WorkerStatus` | `{ name, running, processing, concurrency }` |
| `QueueConfig` | `{ redis, workers?, defaultJobOptions? }` |
| `WorkerConfig` | `{ concurrency?, limiter? }` |
| `AddJobOptions` | Extends BullMQ `JobsOptions` with `priority`, `delay`, `attempts`, `backoff` |
| `ScheduleJobHook` | Config hook type for scheduling jobs from lifecycle hooks |
| `TenantFairnessConfig` | `{ maxConcurrentPerTenant, delayWhenThrottled, ttlSeconds }` |

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `QUEUE_DRIVER` | `bullmq` | `bullmq` (Redis + workers) or `inline` (serverless, no Redis) |
| `REDIS_URL` | — | Full Redis URL; takes precedence over host/port. `rediss://` enables TLS (e.g. Upstash) |
| `REDIS_HOST` | `"redis"` | Redis hostname (use `localhost` for local dev without Docker) |
| `REDIS_PORT` | `6379` | Redis port |
| `ENABLE_QUEUE_WORKERS` | `false` | Master switch — set to `true` to start workers (ignored with `QUEUE_DRIVER=inline`, where processors always register) |
| `QUEUE_MAX_RETRIES` | `3` | Max retry attempts for failed jobs |
| `QUEUE_BACKOFF_DELAY` | `5000` | Base retry delay in ms (exponential backoff) |

---

## Consumer Pattern

The canonical pattern for a domain package integrating with the queue:

```
packages/my-domain/
├── src/
│   ├── constants.ts        ← MY_QUEUE = "my_queue" as const
│   ├── types.ts            ← MyJobData (extends BaseJobData)
│   ├── queueAdapter.ts     ← enqueueMyJob() — thin wrapper around addJob()
│   └── workers/
│       └── myWorker.ts     ← processor function + registerWorker() call
└── server.ts               ← re-exports MY_QUEUE from constants
```

**Key rules:**

- Each package defines its own queue name as an `as const` constant — never bare string literals.
- Job data types live in the consumer package, not in `@moix197/queue`. Extend `BaseJobData` from the queue package.
- Worker concurrency is passed as an argument to `registerWorker()`, not configured centrally.
- The app (`apps/base-app`) imports queue name constants from consumer packages — single source of truth per queue name.
- `PRODUCT_QUEUE` (`product_jobs`) is the queue of the jobs an app lists in `packages/product/server.ts`. It is always a valid name, and the dashboard lists it only when the app has jobs.
- `isValidCronPattern(pattern)` (`/server`) tells whether a schedule is a five-part cron pattern that both drivers can run. `W` in the day field (`LW`, the last weekday of the month) is refused: bullmq cannot read it.

---

## Testing

```bash
cd packages/queue
npm test
```

Tests live in `src/__tests__/`. All tests mock BullMQ and Redis — no real connections needed.

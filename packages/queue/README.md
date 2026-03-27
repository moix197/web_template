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
import { MY_QUEUE } from "./constants";

QueueManager.registerWorker(MY_QUEUE, async (job) => {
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
| `addRecurringJob(queueName, jobName, data, cronPattern)` | Add a cron-based recurring job. Auto-registers the queue. |
| `removeAllRepeatingJobs(queueName)` | Remove all repeatable jobs from a queue. Used on startup for clean slate. |
| `getQueue(queueName)` | Get BullMQ Queue instance by name. |
| `getWorker(queueName)` | Get BullMQ Worker instance by name. |
| `getQueueMetrics(queueName)` | Get job counts (waiting, active, completed, failed, delayed, paused). |
| `getAllQueueMetrics()` | Get metrics for all registered queues. |
| `getWorkerStatus()` | Get running state and concurrency of all workers. |
| `shutdown()` | Gracefully close all workers, queues, and Redis connection. |
| `isInitialized()` | Check if the queue system has been initialized. |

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

### Connection Utilities

| Function | Description |
|---|---|
| `getRedisConnection(options?)` | Get or create Redis connection (singleton). |
| `closeRedisConnection()` | Gracefully close the Redis connection. |
| `getConnectionStatus()` | Returns current Redis connection status string. |
| `isRedisHealthy()` | Pings Redis and returns `true` if healthy. |

### Tenant Fairness

Lua-based per-tenant concurrency limiting. Prevents one burst tenant from starving others in a shared queue.

| Function | Description |
|---|---|
| `acquireTenantSlot(redis, queueName, tenantId, max, ttl)` | Atomically acquire a processing slot. Returns `true` if acquired, `false` if at max. |
| `releaseTenantSlot(redis, queueName, tenantId)` | Release a processing slot. Must be called in a `finally` block. |
| `getTenantSlotKey(queueName, tenantId)` | Returns the Redis key: `${queueName}:active:${tenantId}`. |

**Pattern:**

```typescript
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
| `REDIS_HOST` | `"redis"` | Redis hostname (use `localhost` for local dev without Docker) |
| `REDIS_PORT` | `6379` | Redis port |
| `ENABLE_QUEUE_WORKERS` | `false` | Master switch — set to `true` to start workers |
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

---

## Testing

```bash
cd packages/queue
npm test
```

Tests live in `src/__tests__/`. All tests mock BullMQ and Redis — no real connections needed.

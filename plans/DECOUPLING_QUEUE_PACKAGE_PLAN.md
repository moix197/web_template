# Decouple Domain Logic from `@moix197/queue` Package

## Context

The queue package currently contains domain-specific types (`SubscriptionJobData`, `EmailJobData`, `NotificationJobData`, `EmailIngestJobData`, `GmailWatchRenewalJobData`, `AiPipelineJobData`), hardcoded queue names (`SUBSCRIPTION`, `EMAIL`, `NOTIFICATION`, `EMAIL_INGEST`, `AI_PIPELINE`, `CLEANUP`, `SCHEDULED`), and hardcoded worker config keys. Every new feature (like the AI pipeline) requires modifying the queue package — violating separation of concerns. The queue package should be pure BullMQ infrastructure with zero domain knowledge.

### Why now

The AI pipeline already proved the pain point — it added `AiPipelineJobData` and `AI_PIPELINE` to the queue package. Doing this before AI Email Phase 2 means Phase 2 is the first feature built without touching the queue package. Deferring means more domain contamination and more files to touch later.

### Guiding principles

- Every step must leave `turbo build` green — no intermediate broken states.
- Use `as const` local constants everywhere — never bare string literals for queue names.
- Runtime behavior stays identical — same Redis queue names, same job processing, same worker configs.
- In-flight jobs are unaffected — Redis keys don't change.

---

## Affected Files Summary

### Queue package (will be modified)
- `packages/queue/src/types.ts`
- `packages/queue/src/config.ts`
- `packages/queue/src/QueueManager.ts`
- `packages/queue/src/tenantFairness.ts`
- `packages/queue/src/workers/index.ts`
- `packages/queue/index.ts`
- `packages/queue/server.ts`

### Consumer packages (will be modified)
- `packages/ai-email/src/queueAdapter.ts`
- `packages/ai-email/src/workers/aiPipelineWorker.ts`
- `packages/ai-email/src/pipeline/pipelineOrchestrator.ts`
- `packages/ai-email/src/__tests__/pipelineOrchestrator.test.ts`
- `packages/ai-email/src/__tests__/queueAdapter.test.ts`
- `packages/payments/src/workers/subscriptionWorkers.ts`
- `packages/mailer/src/workers/emailWorker.ts`
- `packages/mailer/src/workers/scheduledJobWorker.ts`
- `packages/email-integrations/src/workers/emailIngestWorker.ts`
- `packages/email-integrations/src/queueAdapter.ts`
- `packages/email-integrations/src/__tests__/emailIngestWorker.test.ts`
- `apps/base-app/src/config/setupWorkers.ts`
- `apps/base-app/src/config/scheduledJobs.ts`

### Config hooks (use `QUEUE_NAMES` keys in hook definitions — verify no breakage)
- `apps/base-app/src/data/config/incomingEmails.ts` (afterNew → AI_CLASSIFY)
- `apps/base-app/src/data/config/aiEmailDrafts.ts` (afterUpdate → AI_SEND_REPLY, AI_GENERATE_DRAFT)
- `packages/server-helpers/addValuesFromConfig.ts` (resolves `QUEUE_NAMES` keys at runtime — note: file is at package root, not in `src/`)
- `packages/server-helpers/src/__tests__/scheduleJobHook.test.ts`

---

## Session 1 — Additive changes to queue package (no consumers touched) ✅ DONE

**Goal:** Add dynamic queue registration to `QueueManager` without removing anything. Everything still works exactly as before — this session only adds new capabilities.

### 1.1 Add `registerQueue()` method to `QueueManager.ts`

**Note:** `registerWorker()` already exists and creates queues + workers. `registerQueue()` is a new, separate method that only creates the BullMQ Queue instance — for cases where a package only enqueues jobs but doesn't process them.

Add a public `registerQueue(queueName: string)` method:
- Idempotent — if queue already exists in the registry, return early.
- Creates a new BullMQ `Queue` instance and stores it in the queues registry.
- Add a dev-mode log: `console.log([Queue] Registered queue: "${queueName}")` when `NODE_ENV !== "production"`.

### 1.2 Make `addJob()` and `addRecurringJob()` auto-register

Modify both methods:
- Before accessing `this.queues.get(queueName)`, call `this.registerQueue(queueName)`.
- This enables lazy registration — consumers can enqueue jobs without explicit initialization.
- Change `data` param type from `JobData` to `Record<string, unknown>`.

### 1.3 Add lazy-registration test

Add a test in `packages/queue/src/__tests__/queueManager.test.ts`:
- Verify that calling `addJob()` with an unregistered queue name auto-registers it.
- Verify that `registerQueue()` is idempotent (calling twice doesn't create duplicate queues).

### 1.4 Parameterize tenant fairness key prefix

In `packages/queue/src/tenantFairness.ts`:
- Change `getTenantSlotKey(tenantId)` to `getTenantSlotKey(queueName, tenantId)`.
- Key format: `${queueName}:active:${tenantId}` instead of hardcoded `ai_pipeline:active:${tenantId}`.
- Update `aiPipelineWorker.ts` to pass `"ai_pipeline"` as the queue name argument (behavior unchanged).
- Update `tenantFairness.test.ts` to pass the new argument.

### Verify Session 1

```bash
turbo build                    # no TypeScript errors
npm test -- --filter=queue     # new + existing tests pass
```

---

## Session 2 — Move domain types to consumer packages ✅ DONE

**Goal:** Each domain type moves to the package that owns it. The queue package still exports them (re-export or keep) — removal happens in Session 4. This session is about creating the local copies so consumers don't break.

### 2.1 Move `AiPipelineJobData` to `packages/ai-email/src/types.ts`

- Copy the full `AiPipelineJobData` discriminated union (all 5 members: AI_CLASSIFY, AI_BUILD_CONTEXT, AI_GENERATE_DRAFT, AI_VALIDATE, AI_SEND_REPLY) from `packages/queue/src/types.ts` into `packages/ai-email/src/types.ts`. The ai-email types file currently only *imports* this type from `@moix197/queue` — the definition does not exist there yet.
- Also import `BaseJobData` from `@moix197/queue` (infrastructure type, stays in queue package) since `AiPipelineJobData` extends it.
- Update imports in:
  - `packages/ai-email/src/queueAdapter.ts` → import from `../types` (or local path)
  - `packages/ai-email/src/workers/aiPipelineWorker.ts` → import from local types
  - `packages/ai-email/src/pipeline/pipelineOrchestrator.ts` → import from local types
  - `packages/ai-email/src/__tests__/pipelineOrchestrator.test.ts` → import from local types
  - `packages/ai-email/src/__tests__/queueAdapter.test.ts` → import from local types

### 2.2 Move `SubscriptionJobData` to `packages/payments/`

- Define in `packages/payments/src/types.ts` (or workers file if only used there).
- Update import in `packages/payments/src/workers/subscriptionWorkers.ts`.

### 2.3 `EmailJobData` — already local in mailer (confirmed)

- **Confirmed:** The mailer package defines its own `EmailJobData` in `packages/mailer/src/workers/emailWorker.ts` (discriminated union of "custom", "workspaceInvite", "verification"). It does NOT import from `@moix197/queue`.
- The queue package has a *different* `EmailJobData` interface (with recipientEmail, subject, body fields) — this is the one that will be removed in Session 4. No migration needed.
- **Note:** `packages/mailer/src/queueAdapter.ts` imports `EmailJobData` from `./workers/emailWorker` — already correct.

### 2.4 Move `EmailIngestJobData` and `GmailWatchRenewalJobData` to `packages/email-integrations/`

- Define in `packages/email-integrations/src/types.ts`.
- Update imports in:
  - `packages/email-integrations/src/queueAdapter.ts`
  - `packages/email-integrations/src/workers/emailIngestWorker.ts`

### 2.5 `NotificationJobData` — confirmed unused, skip

- **Confirmed:** Zero consumer imports. Only referenced in `packages/queue/src/types.ts` (definition) and `packages/queue/index.ts` (export). Will be deleted in Session 4 with no migration needed.

### 2.6 `ScheduledJobData` — resolve type duplication

- **Issue:** Two different `ScheduledJobData` types exist with different shapes:
  - Queue package (`packages/queue/src/types.ts`): extends `BaseJobData` with `jobType`, `jobName`, `tenantId`
  - Mailer package (`packages/mailer/src/workers/scheduledJobWorker.ts`): has `jobType`, `jobName`, optional `data`
- The queue package's `ScheduledJobData` is infrastructure (generic base for scheduled jobs) — it stays.
- The mailer's version is domain-specific — rename it to `ScheduledEmailJobData` to avoid confusion, and update its usages within the mailer package.

### Verify Session 2

```bash
turbo build                    # all consumer imports now point to local types
npm test                       # full test suite passes
```

---

## Session 3 — Replace `QUEUE_NAMES` imports with local constants ✅ DONE

**Goal:** Each consumer defines its own queue name as an `as const` local constant. `QUEUE_NAMES` still exists in the queue package — removal happens in Session 4.

### 3.1 Add local queue name constants — one per package, exported via `server.ts`

Each queue name string is defined **once** in the owning package's `src/constants.ts`, then re-exported from its `server.ts` entry point. The app imports from consumer packages — **no duplicate string literals**.

**Step A — Create `src/constants.ts` in each consumer package:**

| Constant file | Constant |
|---|---|
| `packages/payments/src/constants.ts` | `SUBSCRIPTION_QUEUE = "subscriptions" as const` |
| `packages/mailer/src/constants.ts` | `EMAIL_QUEUE = "emails" as const`, `SCHEDULED_QUEUE = "scheduled" as const` |
| `packages/email-integrations/src/constants.ts` | `EMAIL_INGEST_QUEUE = "email_ingest" as const` |
| `packages/ai-email/src/constants.ts` | `AI_PIPELINE_QUEUE = "ai_pipeline" as const` |

**Step B — Re-export from each package's `server.ts`:**

| Package `server.ts` | Add export |
|---|---|
| `packages/payments/server.ts` | `export { SUBSCRIPTION_QUEUE } from "./src/constants"` |
| `packages/mailer/server.ts` | `export { EMAIL_QUEUE, SCHEDULED_QUEUE } from "./src/constants"` |
| `packages/email-integrations/server.ts` | `export { EMAIL_INGEST_QUEUE } from "./src/constants"` |
| `packages/ai-email/server.ts` | `export { AI_PIPELINE_QUEUE } from "./src/constants"` |

**Step C — Internal consumers import from their own `src/constants.ts`:**

| File | Import from |
|---|---|
| `packages/payments/src/workers/subscriptionWorkers.ts` | `../constants` |
| `packages/mailer/src/workers/emailWorker.ts` | `../constants` |
| `packages/mailer/src/workers/scheduledJobWorker.ts` | `../constants` |
| `packages/email-integrations/src/workers/emailIngestWorker.ts` | `../constants` |
| `packages/email-integrations/src/queueAdapter.ts` | `./constants` (replace hardcoded `"email_ingest"` string) |
| `packages/ai-email/src/queueAdapter.ts` | `./constants` |
| `packages/ai-email/src/workers/aiPipelineWorker.ts` | `../constants` |

**Note:** `CRON_PATTERNS` stays in the queue package (it's infrastructure, not domain). `scheduledJobs.ts` will continue importing it from `@moix197/queue/server`. Same for `TENANT_FAIRNESS_DEFAULTS` used by `aiPipelineWorker.ts`.

### 3.2 Replace `QUEUE_NAMES.X` references — packages and app

**In each consumer package file from 3.1 Step C:**
- Replace all `QUEUE_NAMES.SUBSCRIPTION` → `SUBSCRIPTION_QUEUE`, etc.
- Remove the `QUEUE_NAMES` import from `@moix197/queue/server`.
- If the file still imports other things from `@moix197/queue/server`, keep the import line but remove `QUEUE_NAMES` from it.

**In `apps/base-app/src/config/setupWorkers.ts`:**
- Remove `QUEUE_NAMES` from the `@moix197/queue/server` import.
- Add `SCHEDULED_QUEUE` to the existing `@moix197/mailer/server` import (already imports `initializeEmailWorkers`, `initializeScheduledJobWorkers`).
- Replace `QUEUE_NAMES.SCHEDULED` → `SCHEDULED_QUEUE` (2 occurrences).

**In `apps/base-app/src/config/scheduledJobs.ts`:**
- Change `import { CRON_PATTERNS, QUEUE_NAMES } from "@moix197/queue/server"` → `import { CRON_PATTERNS } from "@moix197/queue/server"`.
- Add: `import { EMAIL_INGEST_QUEUE } from "@moix197/email-integrations/server"`
- Add: `import { AI_PIPELINE_QUEUE } from "@moix197/ai-email/server"`
- Add: `import { SCHEDULED_QUEUE } from "@moix197/mailer/server"`
- Replace `QUEUE_NAMES.EMAIL_INGEST` → `EMAIL_INGEST_QUEUE`, `QUEUE_NAMES.AI_PIPELINE` → `AI_PIPELINE_QUEUE`, `QUEUE_NAMES.SCHEDULED` → `SCHEDULED_QUEUE`.

**Do NOT create `apps/base-app/src/config/queueNames.ts`** — the app imports directly from consumer packages, ensuring a single source of truth per queue name.

### 3.3 Handle config hook queue name resolution

**Critical:** The `ScheduleJobHook` system in config files (`incomingEmails.ts`, `aiEmailDrafts.ts`) uses `queueName: "AI_PIPELINE"` as a string key that gets resolved to the actual Redis queue name at runtime via `QUEUE_NAMES[hook.queueName]` in `packages/server-helpers/addValuesFromConfig.ts` (line 453: `QUEUE_NAMES[key] ?? key`).

**Decision: Use Option A** — change hook configs to use the actual Redis queue name directly:
- In `apps/base-app/src/data/config/incomingEmails.ts`: change `queueName: "AI_PIPELINE"` → `queueName: "ai_pipeline"`
- In `apps/base-app/src/data/config/aiEmailDrafts.ts`: change `queueName: "AI_PIPELINE"` → `queueName: "ai_pipeline"`
- In `packages/server-helpers/addValuesFromConfig.ts`: this file uses a **dynamic import** (`const { QueueManager, QUEUE_NAMES } = await import("@moix197/queue/server")`). Remove `QUEUE_NAMES` from the destructure and replace `QUEUE_NAMES[key] ?? key` with just `sideEffect.queueName` (pass-through).
- This works because the existing fallback (`?? sideEffect.queueName`) already handles literal queue names — so configs can be migrated one at a time if needed.
- Update `packages/server-helpers/src/__tests__/scheduleJobHook.test.ts`: remove `QUEUE_NAMES` mock, update test fixtures to use `"ai_pipeline"` instead of `"AI_PIPELINE"`.

### 3.4 Update test mocks

- `packages/email-integrations/src/__tests__/emailIngestWorker.test.ts` — update mock to not reference `QUEUE_NAMES`.
- `packages/ai-email/src/__tests__/queueAdapter.test.ts` — update if it imports `QUEUE_NAMES`.

### Verify Session 3

```bash
turbo build
npm test
# Grep verification — no consumer should import QUEUE_NAMES from @moix197/queue:
grep -r "QUEUE_NAMES" --include="*.ts" packages/ apps/ | grep -v "node_modules" | grep -v "packages/queue/"
# Expected: zero results (or only local constant definitions, not imports)
```

---

## Session 4 — Clean up the queue package ✅ DONE

**Goal:** Remove all domain knowledge from the queue package. After this session, the package is pure BullMQ infrastructure.

### 4.1 Remove domain types from `packages/queue/src/types.ts`

Remove:
- `SubscriptionJobData`
- `EmailJobData`
- `NotificationJobData`
- `EmailIngestJobData`
- `GmailWatchRenewalJobData`
- `AiPipelineJobData`
- `JobData` union type

Keep:
- `BaseJobData`, `GenericJobData`, `ScheduledJobData`
- `JobResult`, `QueueMetrics`, `AllQueueMetrics`, `WorkerStatus`
- `QueueRegistry`, `WorkerRegistry`, `AddJobOptions`, `ScheduleJobHook`, `WorkerConfig`
- `TenantFairnessConfig`

### 4.2 Genericize `QueueConfig.workers`

Change from hardcoded worker keys to:
```typescript
export interface QueueConfig {
    redis: RedisOptions;
    workers?: Record<string, WorkerConfig>;
    defaultJobOptions?: JobsOptions;
}
```

### 4.3 Remove `QUEUE_NAMES` and `QueueName` from `packages/queue/src/config.ts`

- Delete the `QUEUE_NAMES` constant and `QueueName` type.
- Remove the 4 hardcoded domain worker configs from `getQueueConfig()`:
  - `subscription: { concurrency: 5 }`
  - `email: { concurrency: 10, limiter: { max: 100, duration: 60000 } }`
  - `notification: { concurrency: 10 }`
  - `scheduled: { concurrency: 5 }`
- These configs move to each consumer's `registerWorker()` call — pass concurrency and options as arguments there instead. Specifically:
  - `packages/payments/src/workers/subscriptionWorkers.ts` → `registerWorker(SUBSCRIPTION_QUEUE, processor, 5)`
  - `packages/mailer/src/workers/emailWorker.ts` → `registerWorker(EMAIL_QUEUE, processor, 10)` (rate limiter handled via `addJob` options or worker-level limiter)
  - `packages/mailer/src/workers/scheduledJobWorker.ts` → `registerWorker(SCHEDULED_QUEUE, processor, 5)`
  - For `notification` — config stays unused since no worker implementation exists yet (placeholder in `workers/index.ts`)
- Keep: `DEFAULT_JOB_OPTIONS`, `CRON_PATTERNS`, `getQueueConfig()` (redis config only).

### 4.4 Clean up `QueueManager.ts` `initialize()`

- Remove the `Object.values(QUEUE_NAMES).forEach(...)` loop.
- `initialize()` now only sets up the Redis connection and default job options. Queues are registered lazily.

### 4.5 Remove domain exports from `packages/queue/index.ts`

Remove: `JobData`, `SubscriptionJobData`, `EmailJobData`, `NotificationJobData`, `AiPipelineJobData`, and any other domain type exports.

### 4.6 Remove `QUEUE_NAMES` from `packages/queue/server.ts`

- Remove `QUEUE_NAMES` from the config export line.
- Update `addJob`/`addRecurringJob` convenience function signatures — `data` param type is `Record<string, unknown>`.

### 4.7 Clean up `packages/queue/src/workers/index.ts`

- Remove domain-specific placeholder comments (subscription, email, notification references).
- Keep the generic `initializeWorkers()` placeholder if needed.

### Verify Session 4

```bash
turbo build                    # must pass clean — TypeScript catches any missed references
npm test                       # full suite

# Final verification — no domain knowledge in queue package:
grep -rE "subscription|email|notification|gmail|ai.pipeline|AI_PIPELINE|EMAIL_INGEST" \
  --include="*.ts" packages/queue/src/ | grep -v "node_modules" | grep -v "__tests__"
# Expected: zero results

# QUEUE_NAMES should not exist anywhere as an import from @moix197/queue:
grep -r "QUEUE_NAMES" --include="*.ts" packages/ apps/ | grep -v "node_modules" | grep -v "packages/queue/"
# Expected: zero results
```

---

## Session 5 — Final validation and documentation ✅ DONE

**Goal:** End-to-end confidence that nothing broke.

### 5.1 Full build and test

```bash
turbo build
npm test
```

### 5.2 Dev server smoke test

- Start dev server with `ENABLE_QUEUE_WORKERS=true`.
- Verify queue system initializes (queues created lazily on first job).
- Check logs for `[Queue] Registered queue: "..."` messages in dev mode.

### 5.3 Grep audit

Run the verification greps from Session 4 one final time. Confirm:
- Zero domain references in `packages/queue/`.
- Zero `QUEUE_NAMES` imports from `@moix197/queue` in consumers.
- All consumer files use `as const` local constants.

---

## Session 6 — Documentation updates ✅ DONE

**Goal:** Update all READMEs that reference queue imports, `QUEUE_NAMES`, or worker initialization patterns so documentation matches the new architecture.

### 6.1 Create `packages/queue/README.md` (does not exist)

Create a full README for the queue package covering:
- **Overview** — domain-agnostic BullMQ infrastructure layer. Zero business logic.
- **Installation** — peer dependency on `@moix197/helpers`.
- **Quick start** — how a consumer package integrates:
  1. Define a local `as const` queue name constant.
  2. Call `registerWorker(queueName, processor, concurrency)` to start processing.
  3. Call `addJob(queueName, jobName, data, options)` to enqueue — auto-registers the queue.
- **API / Available Methods & Components** — public interface:
  - `QueueManager` singleton: `initialize()`, `registerQueue()`, `registerWorker()`, `addJob()`, `addRecurringJob()`, `removeAllRepeatingJobs()`, `getQueueMetrics()`, `getAllQueueMetrics()`, `getWorkerStatus()`, `shutdown()`
  - Convenience functions: `initializeQueues()`, `shutdownQueues()`, `addJob()`, `addRecurringJob()`, `getQueueMetrics()`, `getWorkerStatus()`
  - Connection utilities: `getRedisConnection()`, `closeRedisConnection()`, `getConnectionStatus()`, `isRedisHealthy()`
  - Tenant fairness: `acquireTenantSlot(redis, queueName, tenantId, max, ttl)`, `releaseTenantSlot(redis, queueName, tenantId)`, `getTenantSlotKey(queueName, tenantId)`
  - Constants: `CRON_PATTERNS`, `DEFAULT_JOB_OPTIONS`
  - Types: `BaseJobData`, `GenericJobData`, `ScheduledJobData`, `JobResult`, `QueueMetrics`, `AddJobOptions`, `ScheduleJobHook`, `WorkerConfig`, `TenantFairnessConfig`
- **Lazy registration** — queues are created on first `addJob()` or `registerWorker()` call; no upfront registration needed.
- **Tenant fairness** — Lua-based per-tenant concurrency limiting. Explain the slot acquisition/release pattern and TTL auto-release.
- **Environment variables** — `REDIS_HOST`, `REDIS_PORT`, `ENABLE_QUEUE_WORKERS`, `QUEUE_MAX_RETRIES`, `QUEUE_BACKOFF_DELAY`, concurrency overrides.
- **Consumer pattern** — canonical example showing a domain package defining its own queue name, job data type, worker processor, and queue adapter.

### 6.2 Update `packages/ai-email/README.md`

Sections to update:
- Pipeline overview — update any references to queue types being imported from `@moix197/queue`. They now live in local `types.ts`.
- Queue adapter section — note that `AI_PIPELINE_QUEUE` is a local constant, not imported from queue package.
- Cleanup job scheduling — update if it references `QUEUE_NAMES.AI_PIPELINE`.
- Test coverage — update references if test imports changed.

### 6.3 Update `packages/email-integrations/README.md`

Sections to update:
- Queue adapter implementation — `EMAIL_INGEST_QUEUE` is now a local constant.
- Worker initialization — no longer imports `QUEUE_NAMES` from queue package.
- Scheduled job registration — queue name comes from local constant.
- Provider extension guide (Steps 6-8) — update instructions for how new providers integrate with the queue. Should reference the local constant pattern instead of adding to `QUEUE_NAMES`.

### 6.4 Update `packages/payments/README.md`

Sections to update:
- Subscription lifecycle job references — `SUBSCRIPTION_QUEUE` is now a local constant.
- State machine diagrams — update any `QUEUE_NAMES.SUBSCRIPTION` references.
- Worker initialization — no longer imports from queue package config.

### 6.5 Update root `README.md`

The root README has an extensive "Queue System (BullMQ + Redis)" section (approx. lines 1234-1566). Update:
- Architecture overview — queue package is now domain-agnostic; consumers own their queue names and job types.
- Worker initialization documentation — workers register themselves via `registerWorker()` with local constants.
- Remove any references to `QUEUE_NAMES` as a centralized constant.
- Update the pattern for adding new queues: define a local constant + queue adapter in your domain package, not modify the queue package.
- Environment variable section — keep as-is (env vars didn't change).
- Scheduled jobs section — update if it references `QUEUE_NAMES` imports.

### Verify Session 6

```bash
# No code changes, just docs — but verify no accidental edits:
turbo build
# Grep READMEs for stale references:
grep -r "QUEUE_NAMES" --include="README.md" packages/ apps/ .
# Expected: zero results (or only in historical context explaining the migration)
```

---

## Risk Mitigation

| Risk | Mitigation |
|---|---|
| Queue name typo across packages | `as const` constants + dev-mode log in `registerQueue()` makes new names visible |
| In-flight jobs during deployment | Redis queue names stay identical — no jobs are lost or orphaned |
| Config hooks break (`ScheduleJobHook`) | Session 3.3 explicitly handles this; test coverage in `scheduleJobHook.test.ts` |
| Tenant fairness breaks | Session 1.4 parameterizes the key prefix; existing tests updated |
| Missed import reference | TypeScript compiler errors on any reference to removed types/constants |
| Two packages accidentally use same queue name | Dev-mode warning log surfaces this immediately |

## What stays in the queue package after all sessions

- `BaseJobData`, `GenericJobData`, `ScheduledJobData` (generic base types)
- `JobResult`, `QueueMetrics`, `AllQueueMetrics`, `WorkerStatus` (infrastructure types)
- `QueueRegistry`, `WorkerRegistry`, `AddJobOptions`, `ScheduleJobHook`, `WorkerConfig` (infrastructure types)
- `TenantFairnessConfig` (generic fairness system)
- `QueueManager` singleton with `registerQueue()`, `addJob()`, `addRecurringJob()`, `registerWorker()`
- `CRON_PATTERNS`, `DEFAULT_JOB_OPTIONS`, `getQueueConfig()` (redis config)
- Redis connection management
- Tenant fairness Lua scripts (parameterized by queue name)

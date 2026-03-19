# Decouple Domain Logic from `@moix197/queue` Package

## Context

The queue package currently contains domain-specific types (`SubscriptionJobData`, `EmailJobData`, `NotificationJobData`, `EmailIngestJobData`, `GmailWatchRenewalJobData`), hardcoded queue names (`SUBSCRIPTION`, `EMAIL`, `NOTIFICATION`, `EMAIL_INGEST`), and hardcoded worker config keys. Every new feature (like the AI pipeline) requires modifying the queue package — violating separation of concerns. The queue package should be pure BullMQ infrastructure with zero domain knowledge.

---

## Changes

### 1. `packages/queue/src/types.ts` — Remove domain types, genericize config

**Remove:**
- `SubscriptionJobData` (lines 38-49)
- `EmailJobData` (lines 52-59) — mailer already has its own copy
- `NotificationJobData` (lines 62-72)
- `EmailIngestJobData` (lines 89-93)
- `GmailWatchRenewalJobData` (lines 96-99)
- `JobData` union type (lines 101-108)

**Modify `QueueConfig.workers`** from hardcoded keys to generic record:
```typescript
export interface QueueConfig {
    redis: RedisOptions;
    workers?: Record<string, WorkerConfig>;
    defaultJobOptions?: JobsOptions;
}
```

**Keep as-is:** `BaseJobData`, `GenericJobData`, `ScheduledJobData`, `JobResult`, `QueueMetrics`, `AllQueueMetrics`, `WorkerStatus`, `QueueRegistry`, `WorkerRegistry`, `AddJobOptions`, `ScheduleJobHook`, `WorkerConfig`

### 2. `packages/queue/src/config.ts` — Remove hardcoded queue names

**Remove:** `QUEUE_NAMES` constant and `QueueName` type, domain worker configs from `getQueueConfig()`

**Keep:** `DEFAULT_JOB_OPTIONS`, `CRON_PATTERNS`, `getQueueConfig()` (redis + defaultJobOptions only)

### 3. `packages/queue/src/QueueManager.ts` — Dynamic queue registration

**Add `registerQueue(queueName)` method** — idempotent, creates a BullMQ Queue on first call

**Modify `initialize()`** — remove `Object.values(QUEUE_NAMES).forEach(...)` loop. Queues start empty, registered by consumers.

**Modify `addJob()` / `addRecurringJob()`:**
- Change `data` param from `JobData` to `Record<string, any>`
- Auto-call `registerQueue(queueName)` if queue doesn't exist (lazy registration for backwards compat)

### 4. `packages/queue/index.ts` — Remove domain type exports

Remove: `JobData`, `SubscriptionJobData`, `EmailJobData`, `NotificationJobData`

### 5. `packages/queue/server.ts` — Remove `QUEUE_NAMES` export

- Remove `QUEUE_NAMES` from config export line
- Update `addJob`/`addRecurringJob` data param type to `Record<string, any>`

### 6. Consumer updates — Replace `QUEUE_NAMES` with local constants

Each consumer defines its own queue name string:

| Consumer file | Replace | With |
|---|---|---|
| `packages/payments/src/workers/subscriptionWorkers.ts` | `QUEUE_NAMES.SUBSCRIPTION` | `const SUBSCRIPTION_QUEUE = "subscriptions"` |
| `packages/mailer/src/workers/emailWorker.ts` | `QUEUE_NAMES.EMAIL` | `const EMAIL_QUEUE = "emails"` |
| `packages/mailer/src/workers/scheduledJobWorker.ts` | `QUEUE_NAMES.SCHEDULED` | `const SCHEDULED_QUEUE = "scheduled"` |
| `packages/email-integrations/src/workers/emailIngestWorker.ts` | `QUEUE_NAMES.EMAIL_INGEST` | `const EMAIL_INGEST_QUEUE = "email_ingest"` |
| `apps/base-app/src/config/setupWorkers.ts` | `QUEUE_NAMES.SCHEDULED` | `const SCHEDULED_QUEUE = "scheduled"` |
| `apps/base-app/src/config/scheduledJobs.ts` | `QUEUE_NAMES.EMAIL_INGEST` | string literal `"email_ingest"` |

Domain types (`SubscriptionJobData`, `EmailIngestJobData`, etc.) move to the files that use them. Most are documentation-only (workers use `job: any`), so they can be added to the consumer when the worker actually types its jobs.

### 7. Test updates

- `packages/email-integrations/src/__tests__/emailIngestWorker.test.ts` — update mock to remove `QUEUE_NAMES`

### 8. `packages/queue/src/workers/index.ts` — Update placeholder comments

Remove domain-specific references (subscription, email, notification).

---

## Impact on AI Email Automation Phase 2 (Session 1.1)

After this refactoring, Session 1.1 changes to the queue package are **zero**:
- `AI_PIPELINE` queue name → defined in `packages/ai-email/src/config.ts`
- `AiPipelineJobData` type → defined in `packages/ai-email/src/types.ts`
- Worker config → passed at registration time in `setupWorkers.ts`
- The AI pipeline calls `QueueManager.addJob("ai_pipeline", ...)` which auto-registers

---

## Verification

1. `turbo build` — no TypeScript errors across monorepo
2. Confirm no file in `packages/queue/` references subscriptions, emails, notifications, gmail, or AI
3. Grep for `QUEUE_NAMES` — should only appear in consumer files as local constants, not imported from queue
4. Dev server starts and queue system initializes (queues created lazily on first job)

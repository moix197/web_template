# AI Email Draft Regeneration Fix Plan

## Context

When a user triggers "Regenerate" on an AI email draft, it works the first time but gets **permanently stuck in "regenerating" status** on subsequent attempts. The root cause is **BullMQ duplicate job ID silently rejecting the second job**.

### Root Cause

The `afterUpdate` hook in `aiEmailDrafts.ts` (line 270) uses a **static jobId per draft**:

```
jobId: "ai_regenerate_draft_{_id}"   →  resolves to e.g. "ai_regenerate_draft_abc123"
```

BullMQ with `removeOnComplete: { age: 86400 }` keeps completed jobs in Redis for 24 hours. On the second regeneration, the hook tries to add a job with the **same ID** as the completed one — BullMQ silently ignores it, no worker runs, draft is stuck forever.

The stalled recovery (`pipelineOrchestrator.ts` line 701) would rescue it after 10 minutes, but that's not acceptable UX.

### Same bug in `ai_send_reply_{_id}`

The "sending" hook (line 250) uses `jobId: "ai_send_reply_{_id}"` — same static pattern. If a send fails and the user retries, the same silent drop occurs.

---

## Fix Plan

### 1. Remove static `jobId` from regeneration and sending hooks

**File:** `apps/base-app/src/data/config/aiEmailDrafts.ts`

Remove `jobId` from both hooks. BullMQ will auto-generate unique IDs per enqueue, matching what `enqueueAiGenerateDraft` in `queueAdapter.ts` already does with `Date.now()`.

```diff
  // Sending hook (line 250)
  {
    type: "scheduleJob",
    triggerFields: ["status"],
    condition: { path: "status", equals: "sending" },
    queueName: "AI_PIPELINE",
    jobName: "AI_SEND_REPLY",
-   jobId: "ai_send_reply_{_id}",
    data: { ... },
  }

  // Regeneration hook (line 270)
  {
    type: "scheduleJob",
    triggerFields: ["status"],
    condition: { path: "status", equals: "regenerating" },
    queueName: "AI_PIPELINE",
    jobName: "AI_GENERATE_DRAFT",
-   jobId: "ai_regenerate_draft_{_id}",
    data: { ... },
  }
```

### 2. Add optimistic lock on `regenerating → generating` transition

**File:** `packages/ai-email/src/pipeline/pipelineOrchestrator.ts` — `runDraftGeneration` (~line 424)

Without the static `jobId` acting as a dedup key, two rapid "Regenerate" clicks can enqueue two jobs. Both read `status === "regenerating"`, both pass the guard (line 399-403), both call the LLM — one overwrites the other.

Fix: replace the unconditional status write at line 424 with an atomic conditional update using `findOneAndUpdateInDb` (already exists in `packages/db/server/crud.ts:257`, exported from `@moix197/db`):

```typescript
// Replace line 424:
//   await updateDraftStatusAndLog(draftId, "generating", {}, "Starting draft generation", { updateItemFromDb, models });
// With:
const claimed = await deps.findOneAndUpdateInDb({
    category: "aiEmailDrafts",
    filter: { _id: draftId, status: { $in: ["regenerating", "building_context"] } },
    update: { status: "generating" },
    models: deps.models,
});
if (!claimed) {
    console.log(`[PipelineOrchestrator] Draft ${draftId} already claimed by another job, skipping`);
    return;
}
// Then log the audit entry separately after claiming
```

**Required:** Add `findOneAndUpdateInDb` to the `OrchestratorDeps` interface (line 20-26):

```typescript
export interface OrchestratorDeps {
    getDataFromDb: (args: any) => Promise<any>;
    addItemToDb: (args: any) => Promise<any>;
    updateItemFromDb: (args: any) => Promise<any>;
    findOneAndUpdateInDb: (args: any) => Promise<any>;  // NEW
    models: any;
    pipelineConfig: AiEmailPipelineConfig;
}
```

Also wire it in wherever `OrchestratorDeps` is constructed (the worker that calls `runDraftGeneration`).

### 3. Add atomic guard on `sentMessageId` in `runSendReply`

**File:** `packages/ai-email/src/pipeline/pipelineOrchestrator.ts` — `runSendReply` (~line 554-564)

Same concurrent execution risk but worse — duplicate email sends. The existing read-then-check on `sentMessageId` (line 555) and `status` (line 561) is not atomic.

Fix: replace the two guards with a single atomic claim before sending:

```typescript
// Replace lines 554-564 with:
const claimed = await deps.findOneAndUpdateInDb({
    category: "aiEmailDrafts",
    filter: { _id: draftId, status: "sending", sentMessageId: { $exists: false } },
    update: { status: "sending_in_progress" },
    models: deps.models,
});
if (!claimed) {
    console.log(`[PipelineOrchestrator] Draft ${draftId} already claimed or sent, skipping`);
    return;
}
```

### 4. Enable "Regenerate" button from `"failed"` status

**File:** `apps/base-app/src/data/config/incomingEmails.ts` (~line 281)

Currently the Regenerate button has `showWhen: { field: "status", equals: "ready" }` — hidden when status is `"failed"`. If regeneration fails at the LLM call, the user is permanently stranded.

```diff
- showWhen: { field: "status", equals: "ready" },
+ showWhen: { field: "status", in: ["ready", "failed"] },
```

### 5. Update and add tests

**File:** `packages/ai-email/src/__tests__/pipelineOrchestrator.test.ts`

- Add mock for `findOneAndUpdateInDb` in the deps setup
- Add regression test: `runDraftGeneration` with `status === "regenerating"` proceeds through generation (does not skip)
- Add concurrency test: `runDraftGeneration` called twice for same draft — second call returns early after first claims the transition (mock `findOneAndUpdateInDb` to return `null` on second call)
- Add test: `runSendReply` does not proceed when `findOneAndUpdateInDb` returns `null` (already sent/claimed)

**File:** `packages/ai-email/src/__tests__/aiEmailDraftsHooks.test.ts` (if exists)

- Remove assertions checking `jobId` on regeneration and sending hooks

---

## Files to Modify

| File | Change |
|------|--------|
| `apps/base-app/src/data/config/aiEmailDrafts.ts` | Remove `jobId` from regeneration and sending hooks |
| `packages/ai-email/src/pipeline/pipelineOrchestrator.ts` | Add `findOneAndUpdateInDb` to `OrchestratorDeps`; use it for optimistic lock in `runDraftGeneration` and atomic guard in `runSendReply` |
| `apps/base-app/src/data/config/incomingEmails.ts` | Change Regenerate button `showWhen` to include `"failed"` |
| `packages/ai-email/src/__tests__/pipelineOrchestrator.test.ts` | Add `findOneAndUpdateInDb` mock + regression/concurrency tests |
| Worker file that constructs `OrchestratorDeps` | Wire `findOneAndUpdateInDb` into deps |

## Files NOT to Modify

| File | Reason |
|------|--------|
| `packages/ai-email/src/queueAdapter.ts` | Already uses `Date.now()` for generate; not in the hook path |
| `packages/queue/src/QueueManager.ts` | No queue infrastructure changes needed |
| `packages/queue/src/config.ts` | `removeOnComplete` stays at 24h (observability preserved) |
| `packages/db/server/crud.ts` | `findOneAndUpdateInDb` already exists |
| `packages/server-helpers/addValuesFromConfig.ts` | Hook engine unchanged |

---

## Verification

1. `cd packages/ai-email && npx vitest run` — all tests pass
2. `cd packages/server-helpers && npx vitest run` — hook tests pass
3. **Manual tests:**
   - Regenerate a draft → completes (status → "ready")
   - Regenerate same draft again → completes again (not stuck)
   - Double-click Regenerate rapidly → only one generation runs, no corruption
   - Send a reply → verify only one email sent even under rapid double-click
   - Simulate LLM failure → draft shows "failed" → Regenerate button visible → retry works
4. **Redis check:** `bull:ai_pipeline:*` keys — no stale completed jobs blocking new ones

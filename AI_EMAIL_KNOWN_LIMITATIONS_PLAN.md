# Plan: Address Known Limitations from AI Email Automation Phase 2

## Context

Phase 2 of the AI Email Automation is complete. Six known limitations were documented. This plan addresses them in small, independently testable phases. Phase 6 (attachment analysis) is deferred.

**Backend architect review identified 3 pre-existing bugs** that interact with the planned phases and must be fixed first as Phase 0.

---

## Phase 0: Fix Pre-Existing Bugs (Prerequisite) [DONE]

**Package:** `packages/ai-email`, `packages/helpers`
**Risk:** Low — all are targeted fixes with clear scope

### Bug 0A: `sending_in_progress` is not a valid status

**Location:** `packages/ai-email/src/pipeline/pipelineOrchestrator.ts:571`

`runSendReply()` atomically claims a draft with `update: { status: "sending_in_progress" }`, but `"sending_in_progress"` is NOT in `AiDraftStatusValues` (`packages/helpers/src/types/aiEmailTypes.ts:13-28`). Mongoose enum validation silently rejects this, meaning the claim always fails and drafts in `"sending"` status can never actually be sent.

**Fix:** Change `update: { status: "sending_in_progress" }` to `update: { status: "sending" }`. This is a no-op value-wise (already `"sending"`) but satisfies the non-empty update requirement. The `sentMessageId: null` in the filter is the real atomicity guard — if another worker already claimed and sent this draft, `sentMessageId` will no longer be `null` and the filter won't match.

**Files:**
- `packages/ai-email/src/pipeline/pipelineOrchestrator.ts:571` — Change update to `{ status: "sending" }`

**Test:** Existing `runSendReply` tests + add: "claim guard uses sentMessageId: null, not status transition"

### Bug 0B: Centralize all status guards using helper functions

**Location:** Multiple locations in `packages/ai-email/src/pipeline/pipelineOrchestrator.ts`

The orchestrator has 5 locations with hardcoded status arrays for pipeline stage guards. Three of these are incomplete — they miss statuses like `approved`, `sending`, `sent`, `rejected`, `failed`. Stalled recovery could re-enqueue a job for a draft already past that stage, overwriting data (e.g., `contextSnapshot`).

Meanwhile, `packages/helpers/src/types/aiEmailTypes.ts:60-79` already defines `isAiDraftTerminal()`, `isAiDraftIntermediate()`, and `isAiDraftActionable()` — **none of which are used** in the orchestrator.

**Fix — Step 1:** Add pipeline-stage helpers to `packages/helpers/src/types/aiEmailTypes.ts`:

```typescript
/** Draft has progressed past classification — should not be re-classified */
export function isAiDraftPastClassification(status: AiDraftStatus): boolean {
    // "regenerating" excluded — it's a valid re-entry point
    return !["pending", "classifying", "failed", "regenerating"].includes(status);
}

/** Draft has progressed past context build — should not rebuild context */
export function isAiDraftPastContextBuild(status: AiDraftStatus): boolean {
    return ["generating", "validating", "ready", "approved", "sending", "sent", "rejected", "failed", "skipped"].includes(status);
}

/** Draft has progressed past generation — should not regenerate */
export function isAiDraftPastGeneration(status: AiDraftStatus): boolean {
    return ["validating", "ready", "approved", "sending", "sent", "rejected", "failed", "skipped"].includes(status);
}

/** Draft has progressed past validation — should not revalidate */
export function isAiDraftPastValidation(status: AiDraftStatus): boolean {
    return ["ready", "approved", "sending", "sent", "rejected", "failed", "skipped"].includes(status);
}
```

**Fix — Step 2:** Refactor all orchestrator guards to use the helpers:

| Location | Replace with |
|----------|-------------|
| Lines 159-170 (runClassification guard, 10 hardcoded statuses) | `isAiDraftPastClassification(draft.status)` |
| Lines 287-292 (runContextBuild guard, 4 statuses — incomplete) | `isAiDraftPastContextBuild(draft.status)` |
| Line 403 (runDraftGeneration guard, 3 statuses — incomplete) | `isAiDraftPastGeneration(draft.status)` |
| Line 516 (runValidation guard, 2 statuses — incomplete) | `isAiDraftPastValidation(draft.status)` |

**Fix — Step 3:** Replace the `INTERMEDIATE_STATUSES` constant (line 658) with the existing `isAiDraftIntermediate` helper:

```typescript
import { AiDraftStatusValues, isAiDraftIntermediate } from "@moix197/helpers";
const INTERMEDIATE_STATUSES = AiDraftStatusValues.filter(isAiDraftIntermediate);
```

This ensures adding a new status to `aiEmailTypes.ts` automatically updates all guards — no more manual array maintenance.

**Files:**
- `packages/helpers/src/types/aiEmailTypes.ts` — Add 4 new `isAiDraftPast*` helper functions
- `packages/ai-email/src/pipeline/pipelineOrchestrator.ts` — Refactor all 5 locations

**Tests:**
- `packages/helpers`: unit tests for each new helper — cover every status value
- `pipelineOrchestrator.test.ts`: "skips context build for draft in approved/sent/rejected/failed status", same pattern for generation and validation guards

### Bug 0C: `Date.now()` in job IDs defeats deduplication

**Location:** `packages/ai-email/src/queueAdapter.ts:68,91`

`enqueueAiGenerateDraft` and `enqueueAiValidate` use `Date.now()` in `jobId`, making every enqueue unique. Stalled recovery can create duplicate generate/validate jobs for the same email. Other queue functions (classify, build_context) already use stable IDs.

`removeOnComplete: true` is already configured in `QueueManager.ts:157`, so stable IDs won't cause permanent dedup after a job completes.

**Fix:** Use stable IDs matching the pattern of classify/context jobs:
- `enqueueAiGenerateDraft`: `jobId: ai_generate_draft_${incomingEmailId}` (stable)
- `enqueueAiValidate`: `jobId: ai_validate_${incomingEmailId}` (stable)
- For regeneration specifically: the `afterUpdate` hook that enqueues on `status === "regenerating"` should use `jobId: ai_regen_draft_${incomingEmailId}_${Date.now()}` (intentionally unique, only fires on explicit user action)

**Files:**
- `packages/ai-email/src/queueAdapter.ts:68,91` — Remove `Date.now()` from default job IDs

**Test:** "same incomingEmailId produces same jobId (dedup)" + "regeneration uses unique jobId"

### Phase 0 Verification
- `cd packages/helpers && npx vitest run` — new helper function tests pass
- `cd packages/ai-email && npx vitest run` — all existing + new tests pass
- Manual: trigger stalled recovery on a draft in `approved` status — should skip, not re-process

---

## Phase 1: Fix Draft Generation Token Tracking Bug [DONE]

**Package:** `packages/ai-email`
**Risk:** Very low

**Problem:** `generateDraftWithDeepSeek()` returns `tokensUsed` but `draftGenerator.ts` strips it when mapping to `DraftResult`. The orchestrator never persists draft-stage tokens.

**Files to modify:**
- `packages/ai-email/src/types.ts` — Add `tokensUsed?: number` to `DraftResult`
- `packages/ai-email/src/pipeline/draftGenerator.ts` — Pass through `tokensUsed` from raw response to return value
- `packages/ai-email/src/pipeline/pipelineOrchestrator.ts` — In `runDraftGeneration()` (~line 469), use `$inc` for atomic token addition (same pattern as `retryCount` at line 706):
  ```
  customUpdateField: {
      $set: { draftReply, summary, suggestedActions, confidenceScore, ... },
      $inc: { llmTokensUsed: draftResult.tokensUsed ?? 0 },
      $push: { auditLog: ... }
  }
  ```
  **Do NOT use read-modify-write** (`draft.llmTokensUsed + new`) — race condition with concurrent workers.

**Tests:**
- `draftGenerator.test.ts`: "returns tokensUsed from raw response", "returns 0 on error"
- `pipelineOrchestrator.test.ts`: "uses $inc for llmTokensUsed (atomic)", "does not clobber classification tokens"

**Verify:** `cd packages/ai-email && npx vitest run`

---

## Phase 2: Per-Tenant Queue Fairness [DONE]

**Package:** `packages/queue` (primary), `packages/ai-email` (consumer)
**Risk:** Medium

**Problem:** All tenants share AI_PIPELINE queue (concurrency 2). One burst tenant can starve others.

**Approach:** Atomic Redis Lua script for per-tenant slot acquisition. The naive INCR/check/DECR has a TOCTOU race condition — two workers can both INCR to 1 and both pass the check. A Lua script makes check-and-increment atomic.

**Files to create:**
- `packages/queue/src/tenantFairness.ts` — Functions:
  - `acquireTenantSlot(redis, tenantId, maxConcurrent, ttlSeconds)` — Executes Lua script atomically: GET current count, if >= max return 0, else INCR + EXPIRE + return 1
  - `releaseTenantSlot(redis, tenantId)` — Lua script: DECR, if < 0 then SET 0 (floor)
  - `getTenantSlotKey(tenantId)` — Returns `ai_pipeline:active:{tenantId}`
- `packages/queue/src/lua/acquireSlot.lua` — The atomic Lua script (or inline string)

**Files to modify:**
- `packages/queue/src/types.ts` — Add `TenantFairnessConfig { maxConcurrentPerTenant: number; delayWhenThrottled: number; ttlSeconds: number }`
- `packages/queue/src/config.ts` — Add defaults: `maxConcurrentPerTenant: 1`, `delayWhenThrottled: 30000`, `ttlSeconds: 600`
- `packages/queue/server.ts` — Export fairness functions
- `packages/ai-email/src/workers/aiPipelineWorker.ts` — Wrap processor:
  ```
  const acquired = await acquireTenantSlot(redis, tenantId, max, ttl);
  if (!acquired) {
      await job.moveToDelayed(Date.now() + delay);
      return;  // job re-appears after delay
  }
  try { await processJob(job); }
  finally { await releaseTenantSlot(redis, tenantId); }
  ```

**Thundering herd mitigation:** Add jitter to the delay: `delay + Math.random() * 5000`. This spreads out retries for throttled jobs instead of all hitting at the same 30s mark.

**Verify `job.moveToDelayed`:** Check BullMQ 5.0.0 API. Fallback if unavailable: throw `DelayedError` from `bullmq` which BullMQ handles natively to move the job to delayed.

**Slot release on crash/stalled recovery:**
- **Normal completion:** `finally` block releases slot immediately
- **Worker crash (process dies):** TTL of 600s auto-releases the Redis key. This matches `STALLED_TIMEOUT_MS` (10 min), so by the time stalled recovery runs, the slot is freed.
- **Stalled recovery:** In `recoverStalledDrafts()`, call `releaseTenantSlot(redis, draft.tenantId)` for each recovered draft before re-enqueuing. This avoids the re-enqueued job waiting up to 10 min for TTL expiry to acquire the slot.

**What NOT to do:**
- No separate queues per tenant
- No new Redis connections — reuse `getRedisConnection()`
- Don't change global concurrency of 2

**Tests:**
- `packages/queue/src/__tests__/tenantFairness.test.ts`:
  - "acquires slot when count below max (Lua returns 1)"
  - "rejects slot when count at max (Lua returns 0)"
  - "release decrements, floors at 0"
  - "TTL is set on acquire"
  - Mock Redis `eval` for Lua script testing
- `packages/ai-email` worker tests: "delays job when tenant slot unavailable", "releases slot on success", "releases slot on failure"

**Verify:** `cd packages/queue && npx vitest run` + `cd packages/ai-email && npx vitest run`

---

## Phase 3: Aggregate Token/Cost Tracking [DONE]

**Package:** `packages/ai-email`, `apps/base-app`
**Risk:** Low
**Depends on:** Phase 1

**Problem:** No per-stage token breakdown, no aggregate view.

**Approach:** Add `llmClassificationTokens` and `llmDraftTokens` to AiEmailDraft model. `llmTokensUsed` stays as cumulative total (sum of both). Query-time aggregation via new API route.

**Files to modify:**
- `apps/base-app/src/data/models/AiEmailDraft.model.ts`:
  - Add `llmClassificationTokens: { type: Number, default: 0 }`
  - Add `llmDraftTokens: { type: Number, default: 0 }`
  - Add index: `{ tenantId: 1, createdAt: -1 }` — serves all three aggregation groupBy modes (intent, model, day) because all queries filter on `tenantId` + `createdAt` range first, then `$group` operates on matched documents in memory
- `apps/base-app/src/data/config/aiEmailDrafts.ts`:
  - Add `llmClassificationTokens` and `llmDraftTokens` to `readFull` form (admin view)
  - Add fields to validation config (CLAUDE.md invariant: model changes require config + validation updates)
- `packages/ai-email/src/pipeline/pipelineOrchestrator.ts`:
  - `runClassification()` (~line 250): add `llmClassificationTokens: result.tokensUsed` to the `$set`
  - `runDraftGeneration()` (~line 469): add `llmDraftTokens: draftResult.tokensUsed` to the `$set` (alongside the `$inc` for cumulative `llmTokensUsed` from Phase 1)

**Files to create:**
- `apps/base-app/src/app/api/v1/[tenantSlug]/ai-token-usage/route.ts`:
  - GET handler with `requireUserWithRole` — owner-only, `category: "userTenants"`
  - Query params: `startDate`, `endDate`, `groupBy` (intent | model | day)
  - MongoDB aggregation on AiEmailDraft: `$match` by `tenantId` + date range, `$group` by requested dimension
  - Day grouping uses UTC (document this — timezone-aware grouping deferred)

**What NOT to do:**
- No new model/collection
- No dashboard UI yet
- No timezone conversion in day grouping (keep it UTC, document the limitation)

**Tests:**
- `pipelineOrchestrator.test.ts`: assert `llmClassificationTokens` set in classification, `llmDraftTokens` set in generation

**Verify:** `npx vitest run` + test API route with curl

---

## Phase 4: Status Sync Hardening

**Package:** `packages/ai-email`
**Risk:** Low-medium
**Depends on:** Phase 0 (Bug 0A — `sending_in_progress` must be fixed first, otherwise reconciliation hits unknown state)

**Problem:** `syncEmailAiStatus()` can fail independently, causing `IncomingEmail.aiDraftStatus` to diverge.

**Approach:** (1) Retry wrapper with total timeout cap. (2) Non-blocking on failure. (3) Separate reconciliation function on a lower-frequency schedule.

**Files to modify:**
- `packages/ai-email/src/pipeline/pipelineOrchestrator.ts`:
  - Add `syncEmailAiStatusWithRetry()`: 3 retries, 500ms * attempt backoff, **2 second total timeout**. On final failure: log warning, don't throw. Draft status is source of truth.
  - Replace all `syncEmailAiStatus()` calls with retry variant
  - Add `reconcileDivergedStatuses(deps)` function:
    - Query AiEmailDrafts in terminal/stable statuses (`sent`, `rejected`, `skipped`, `failed`, `ready`, `approved`) with **no time window restriction** — terminal drafts are bounded (they stop accumulating in the active set), so querying all of them is safe and avoids missing mismatches from extended outages
    - Use MongoDB `$lookup` to join with IncomingEmail in a single aggregation (avoids N+1)
    - Filter where `aiEmailDraft.status !== incomingEmail.aiDraftStatus`
    - Fix mismatches by updating `IncomingEmail.aiDraftStatus`
    - **Skip intermediate statuses** — they are actively being processed
    - Use the existing `isAiDraftTerminal` helper plus `ready`, `approved`, `failed` for the status filter

**Reconciliation scheduling:**
- Do NOT add to the 5-minute stalled recovery cron — separate concerns
- Add as its own scheduled job: run every 15 minutes, lower priority than stalled recovery
- Register in `apps/base-app/src/config/scheduledJobs.ts`

**What NOT to do:**
- No MongoDB transactions
- Don't make sync failure block the pipeline
- Don't reconcile intermediate statuses (actively processing)
- Don't add reconciliation to the stalled recovery function (separate concerns)

**Tests:**
- "continues pipeline when sync fails after retries"
- "retries sync up to 3 times, respects 2s total timeout"
- "reconcileDivergedStatuses fixes mismatched terminal records"
- "reconciliation skips intermediate statuses"
- "reconciliation uses $lookup, not N+1 queries"

**Verify:** `cd packages/ai-email && npx vitest run`

---

## Phase 5: Per-Tenant Context Category Overrides

**Package:** `packages/ai-email` (consumer), `apps/base-app` (model + config)
**Risk:** Low

**Problem:** All tenants in same industry share `contextCategories`. No per-tenant customization.

**Approach:** Add `aiContextCategoryOverrides` to Tenant model with schema validation. Merge happens in orchestrator (not contextBuilder — keep contextBuilder a pure function). Full replace per intent, not union.

**Files to modify:**
- Tenant Mongoose model — Add field with validation:
  ```
  aiContextCategoryOverrides: {
      type: Schema.Types.Mixed,
      default: null,
      validate: {
          validator: (v) => v === null || isValidContextOverride(v),
          message: "Invalid context category override"
      }
  }
  ```
  Where `isValidContextOverride` checks: object with string keys (AiIntent values), array of strings as values.
- Tenant config — Add `aiContextCategoryOverrides` to config and validation (CLAUDE.md invariant)
- `packages/ai-email/src/pipeline/pipelineOrchestrator.ts` — In `runContextBuild()`, after loading tenant (~line 317):
  ```typescript
  const tenantOverrides = tenant.aiContextCategoryOverrides ?? {};
  const mergedCategories = { ...pipelineConfig.contextCategories };
  if (Object.keys(tenantOverrides).length > 0) {
      // Clone the industry level to avoid mutating the shared singleton config
      mergedCategories[industry] = { ...mergedCategories[industry] };
      for (const [intent, categories] of Object.entries(tenantOverrides)) {
          mergedCategories[industry][intent as AiIntent] = categories; // full replace
      }
  }
  // Pass mergedCategories to buildContext()
  ```
  **Important:** The two-level spread is required. `{ ...pipelineConfig.contextCategories }` is a shallow copy — nested objects (industry -> intent -> categories) are still references to the shared singleton. Without cloning the industry level, assigning to `mergedCategories[industry][intent]` would mutate the shared config for ALL tenants in that industry. The leaf values (string arrays) are replaced wholesale, so no deeper cloning is needed.
- `packages/ai-email/src/pipeline/contextBuilder.ts` — **No changes** (receives merged config, stays pure)

**What NOT to do:**
- No new model/collection
- No UI — owner sets via direct DB update or API
- Don't merge inside contextBuilder (keep it pure)
- Don't validate category names against registry yet (defer to keep scope small)
- Don't use `structuredClone` or `JSON.parse(JSON.stringify(...))` — the two-level spread is sufficient

**RBAC:** Setting this field requires tenant `owner` role (not just admin). Document that overrides can expand context access scope.

**Tests:**
- `pipelineOrchestrator.test.ts`: "merges tenant overrides before passing to buildContext"
- `pipelineOrchestrator.test.ts`: "does not mutate original pipelineConfig.contextCategories when overrides are applied" — call for two different tenants with different overrides and assert the original config is unmodified
- `contextBuilder.test.ts`: unchanged (it just receives config, doesn't know about overrides)

**Verify:** `cd packages/ai-email && npx vitest run`

---

## Phase 6: Attachment Content Analysis — DEFERRED

Defer to a future phase. Current behavior (noting attachments in prompt) is adequate. If implemented later: plain text + PDF only, max 10KB per attachment, max 3 attachments, non-blocking.

---

## Execution Order & Dependencies

```
Phase 0 (pre-existing bugs) ──> ALL other phases depend on this
Phase 1 (token bug fix) ──────> Phase 3 (aggregate tracking)
Phase 2 (queue fairness) ─────> independent
Phase 4 (status sync) ────────> depends on Phase 0 (Bug 0A)
Phase 5 (tenant overrides) ───> independent
Phase 6 ──────────────────────> deferred
```

**Recommended execution order:** 0 → 1 → 3 → 4 → 2 → 5

Rationale: Phase 0 is prerequisite. Phase 1→3 are a natural chain. Phase 4 depends on 0A fix. Phase 2 is medium-risk and can be deferred if tenant starvation is not an active problem. Phase 5 is lowest priority.

---

## Critical Files Reference

| File | Phases |
|------|--------|
| `packages/helpers/src/types/aiEmailTypes.ts` | 0B (new helpers + used in all guards) |
| `packages/ai-email/src/pipeline/pipelineOrchestrator.ts` | 0A, 0B, 1, 2, 3, 4, 5 |
| `packages/ai-email/src/queueAdapter.ts` | 0C |
| `packages/ai-email/src/pipeline/draftGenerator.ts` | 1 |
| `packages/ai-email/src/types.ts` | 1 |
| `packages/ai-email/src/workers/aiPipelineWorker.ts` | 2 |
| `packages/queue/src/tenantFairness.ts` (new) | 2 |
| `packages/queue/src/config.ts` | 2 |
| `packages/queue/src/types.ts` | 2 |
| `apps/base-app/src/data/models/AiEmailDraft.model.ts` | 3 |
| `apps/base-app/src/data/config/aiEmailDrafts.ts` | 3 |
| `apps/base-app/src/config/scheduledJobs.ts` | 4 |
| Tenant model + config | 5 |

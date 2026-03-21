# Fix: AI Email Draft Regeneration Gets Stuck or Reverts to "classified"

## Context

When a user clicks "Regenerate" on an AI email draft (status → "regenerating"), the pipeline re-runs classification and context build successfully, but then **sets the status back to "classified"** instead of continuing to draft generation. This happens because `runContextBuild` has a gate at line 350 that pauses the pipeline for non-auto-draft intents — but during regeneration, the user has already reviewed the email and explicitly wants a new draft generated.

There's also a secondary issue: the regeneration hook doesn't pass `draftId` in the job data, forcing the classification step to recover the draft via duplicate-key error handling instead of loading it directly.

## Root Cause

**Primary bug** — `pipelineOrchestrator.ts:350-361`: After context build, if the intent is NOT in `autoDraftIntents`, the pipeline sets status back to `"classified"` and stops. This is correct for first-time processing (Stage 2 pauses for human review), but wrong for regeneration where the user already reviewed and explicitly triggered a re-run.

**Secondary issue** — `aiEmailDrafts.ts:275-279`: The regeneration `scheduleJob` hook doesn't include `draftId: "_id"` in `insertedItemValues`, so `runClassification` can't load the draft directly and falls back to the duplicate-key error path.

## Plan

### 1. Add `isRegeneration` flag to `AiPipelineJobData`

**File:** `packages/queue/src/types.ts` (line 103-109)

Add `isRegeneration?: boolean` to the type:

```typescript
export interface AiPipelineJobData {
    type: "AI_CLASSIFY" | "AI_BUILD_CONTEXT" | "AI_GENERATE_DRAFT" | "AI_VALIDATE" | "AI_SEND_REPLY";
    incomingEmailId: string;
    tenantId: string;
    integrationId: string;
    draftId?: string;
    isRegeneration?: boolean;  // ← add
}
```

### 2. Pass `draftId` and `isRegeneration` in the regeneration config hook

**File:** `apps/base-app/src/data/config/aiEmailDrafts.ts` (lines 271-279)

Update the regeneration `scheduleJob` hook data:

```typescript
data: {
    staticValues: {
        type: "AI_CLASSIFY",
        isRegeneration: true,       // ← add
    },
    insertedItemValues: {
        incomingEmailId: "incomingEmailId",
        tenantId: "tenantId",
        integrationId: "integrationId",
        draftId: "_id",             // ← add
    },
},
```

### 3. Forward `isRegeneration` through the pipeline

**File:** `packages/ai-email/src/pipeline/pipelineOrchestrator.ts`

**In `runClassification` (line 257):** Pass `isRegeneration` when enqueueing context build:

```typescript
await enqueueAiBuildContext({
    incomingEmailId, tenantId, integrationId, draftId,
    isRegeneration: jobData.isRegeneration,
});
```

**In `runContextBuild` (line 266):** Extract `isRegeneration` from jobData:

```typescript
const { incomingEmailId, tenantId, integrationId, draftId: jobDraftId, isRegeneration } = jobData;
```

**In `runContextBuild` (line 350):** Bypass the auto-draft gate when regenerating:

```typescript
if (!isRegeneration && !pipelineConfig.autoDraftIntents.includes(draft.intent)) {
    // ... existing pause logic
}
```

### 4. Update `enqueueAiBuildContext` to accept `isRegeneration`

**File:** `packages/ai-email/src/queueAdapter.ts` (line 29-49)

Add `isRegeneration?: boolean` to the params and spread it into jobData.

### 5. Update existing tests

**File:** `packages/ai-email/src/__tests__/pipelineOrchestrator.test.ts`

- Update the regeneration test case to pass `isRegeneration: true`
- Add a test: "regeneration bypasses auto-draft gate in context build"

**File:** `packages/ai-email/src/__tests__/aiEmailDraftsHooks.test.ts`

- Update expectations to include `draftId` and `isRegeneration` in the enqueued job data

## Files to Modify

1. `packages/queue/src/types.ts` — add `isRegeneration` to `AiPipelineJobData`
2. `apps/base-app/src/data/config/aiEmailDrafts.ts` — add `draftId` + `isRegeneration` to regeneration hook
3. `packages/ai-email/src/queueAdapter.ts` — accept `isRegeneration` in `enqueueAiBuildContext`
4. `packages/ai-email/src/pipeline/pipelineOrchestrator.ts` — forward flag + bypass auto-draft gate
5. `packages/ai-email/src/__tests__/pipelineOrchestrator.test.ts` — update tests
6. `packages/ai-email/src/__tests__/aiEmailDraftsHooks.test.ts` — update test expectations

## Verification

1. Run existing tests: `npx vitest run packages/ai-email`
2. Manual test: trigger "Regenerate" on a draft with status "ready" and verify the pipeline progresses through classifying → classified → building_context → generating → validating → ready (not stopping at "classified")
3. Verify first-time processing still pauses at "classified" for non-auto-draft intents (no regression)

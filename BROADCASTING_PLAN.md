# Plan: Add Real-time Broadcasting to Email Ingestion & AI Draft Pipeline — DONE ✅

## Context

The email ingestion and AI draft pipeline write data to MongoDB through background workers and custom endpoints, but never call `secureBroadcast`. The standard `create/route.ts` and `update/route.ts` broadcast after every DB write at the route-handler level, which causes the frontend to refetch and show updated data. Because the custom email endpoints skip this step, users must manually refresh to see new emails or draft status changes.

## Product Decision

The end user does not need to see every intermediate pipeline state. The frontend should show simplified status transitions:
- Email inbox: new email appears → shows "processing" (any active pipeline state) → "ready" / "sent" / "failed" / "skipped"
- AI drafts: "generating" → "ready"

The backend can have all the intermediate statuses for reliability/debugging, but broadcasts are only needed at **user-visible transitions**. The UI handles the display mapping (e.g. `classifying`, `building_context`, `generating` all display as "Processing...").

## Principle

**Broadcasts belong at the entry-point level only** — route handlers or worker job processors. Never inside shared utility/helper functions. `pipelineOrchestrator.ts` is NOT modified.

## Broadcasting Pattern

```typescript
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
await secureBroadcast({ event: "category:itemCreated" | "category:itemUpdated", category, itemId, tenantId }).catch(() => {});
```

None of the affected categories (`emailIntegrations`, `incomingEmails`, `aiEmailDrafts`) have `scopeField` in their configs → `secureBroadcast` (tenant-wide) is correct for all.

`secureBroadcast` is a plain HTTP POST to the realtime server (not a direct Socket.io connection), so it works safely from any Node.js context including BullMQ workers running inside the Next.js process.

---

## Files to Modify

| File | Change |
|---|---|
| `packages/ai-email/src/workers/aiPipelineWorker.ts` | Import + 2 sets + `broadcastPipelineJobResult` helper + broadcast inside both `finally` blocks |
| `packages/email-integrations/src/workers/emailIngestWorker.ts` | Import + 1 broadcast after insert |
| `apps/base-app/src/app/api/email/integrations/[id]/route.ts` | Import + 1 broadcast after disconnect |
| `apps/base-app/src/app/api/email/callback/gmail/route.ts` | Import + 2 broadcasts (connect + reconnect); capture `addItemToDb` return |
| `packages/email-integrations/src/__tests__/emailIngestWorker.test.ts` | Add hoisted mock + `vi.mock` |
| `packages/ai-email/src/__tests__/aiPipelineWorker.test.ts` (if exists) | Add `vi.mock` |

`pipelineOrchestrator.ts` is **not modified**.

---

## Phase 1 — Gmail Integration Route Broadcasting

**Goal:** Users see integration status updates (connect / reconnect / disconnect) in real time without page reload.

### 1a. `apps/base-app/src/app/api/email/integrations/[id]/route.ts`

Broadcast after `updateItemFromDb` (disconnect):

```typescript
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";

await secureBroadcast({ event: "category:itemUpdated", category: "emailIntegrations", itemId: id, tenantId }).catch(() => {});
```

### 1b. `apps/base-app/src/app/api/email/callback/gmail/route.ts`

This is a redirect route — all broadcasts use `.catch(() => {})` to never block the redirect.

**Reconnect path** (after `updateItemFromDb`):
```typescript
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";

await secureBroadcast({ event: "category:itemUpdated", category: "emailIntegrations", itemId: existing[0]._id.toString(), tenantId }).catch(() => {});
```

**New connect path** — capture the doc returned by `addItemToDb`:
```typescript
const created = await addItemToDb({ category: "emailIntegrations", data: { ... }, models: basicModels });
if (created) {
    await secureBroadcast({ event: "category:itemCreated", category: "emailIntegrations", itemId: created._id.toString(), tenantId }).catch(() => {});
}
```

### Phase 1 — Verification

1. Connect a Gmail account → `emailIntegrations` list refreshes without page reload
2. Reconnect a Gmail account → integration status updates without page reload
3. Disconnect integration → status updates to `disconnected` without page reload

---

## Phase 2 — Email Ingest Worker Broadcasting

**Goal:** New emails appear in the inbox in real time without page reload.

### 2. `packages/email-integrations/src/workers/emailIngestWorker.ts`

Broadcast once per inserted email, right after `addItemToDb` returns, before `afterNewHooks`. Duplicate emails hit the `catch (err.code === 11000)` branch and are never broadcast.

```typescript
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";

// After: const inserted = await addItemToDb({ category: "incomingEmails", ... });
if (inserted && afterNewHooks) {
    await secureBroadcast({
        event: "category:itemCreated",
        category: "incomingEmails",
        itemId: inserted._id.toString(),
        tenantId,
    }).catch(() => {});
    // ... existing afterNewHooks code unchanged
}
```

### Phase 2 — Test Mocks

**`packages/email-integrations/src/__tests__/emailIngestWorker.test.ts`:**
```typescript
const mockSecureBroadcast = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock("@moix197/helpers/src/secureBroadcast", () => ({
    secureBroadcast: mockSecureBroadcast,
}));
```

### Phase 2 — Verification

1. Receive an email → new row appears in inbox without page reload
2. Run `vitest` in `packages/email-integrations` — all tests pass

---

## Phase 3 — AI Pipeline Worker Broadcasting

**Goal:** AI draft status transitions (`generating` → `ready` → `sent` / `failed`) are reflected in real time on both the inbox and the draft detail view.

**Broadcast strategy:**
- `incomingEmails`: only at `AI_VALIDATE` (draft ready → inbox shows "ready") and `AI_SEND_REPLY` (terminal). Not on every pipeline step.
- `aiEmailDrafts`: at `AI_GENERATE_DRAFT` (user sees AI is writing), `AI_VALIDATE` (draft ready), `AI_SEND_REPLY` (terminal).
- `AI_CLASSIFY` and `AI_BUILD_CONTEXT` are internal stages — no broadcasts.

### 3. `packages/ai-email/src/workers/aiPipelineWorker.ts`

Add a `broadcastPipelineJobResult` helper and call it inside **both** `finally` blocks so it fires even when `processJob` throws (ensures the UI sees "failed" state rather than freezing on "processing").

```typescript
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";

const INBOX_BROADCAST_JOB_TYPES = new Set(["AI_VALIDATE", "AI_SEND_REPLY"]);
const DRAFT_BROADCAST_JOB_TYPES = new Set(["AI_GENERATE_DRAFT", "AI_VALIDATE", "AI_SEND_REPLY"]);

async function broadcastPipelineJobResult(jobType: string, jobData: AiPipelineJobData): Promise<void> {
    if (SYSTEM_JOB_TYPES.has(jobType) || !jobData.tenantId || !jobData.incomingEmailId) return;
    const { tenantId, incomingEmailId, draftId } = jobData;
    if (INBOX_BROADCAST_JOB_TYPES.has(jobType)) {
        await secureBroadcast({ event: "category:itemUpdated", category: "incomingEmails", itemId: incomingEmailId, tenantId }).catch(() => {});
    }
    if (draftId && DRAFT_BROADCAST_JOB_TYPES.has(jobType)) {
        await secureBroadcast({ event: "category:itemUpdated", category: "aiEmailDrafts", itemId: draftId, tenantId }).catch(() => {});
    }
}
```

Call it inside `finally` in **both** code paths:

```typescript
// Non-fairness path (system jobs and missing tenantId):
if (SYSTEM_JOB_TYPES.has(jobType) || !jobData.tenantId) {
    try {
        await processJob(jobType, jobData, config);
    } finally {
        await broadcastPipelineJobResult(jobType, jobData);
    }
    return;
}

// Fairness path:
try {
    await processJob(jobType, jobData, config);
} finally {
    await releaseTenantSlot(redis, jobData.tenantId);
    await broadcastPipelineJobResult(jobType, jobData);
}
```

### Phase 3 — Test Mocks

**`packages/ai-email/src/__tests__/aiPipelineWorker.test.ts`** (if it exists):
```typescript
vi.mock("@moix197/helpers/src/secureBroadcast", () => ({
    secureBroadcast: vi.fn().mockResolvedValue(undefined),
}));
```

`pipelineOrchestrator.test.ts` — **no change needed** (orchestrator is not modified).

### Phase 3 — Verification

1. Watch AI pipeline → inbox `aiDraftStatus` column updates to "ready" when done (no intermediate flickers)
2. Open draft detail → draft status updates to `generating` then `ready` without page reload
3. Approve and send → draft status updates to `sent` without page reload
4. Simulate `processJob` failure → inbox and draft update to `failed` state without page reload
5. Run `vitest` in `packages/ai-email` — all tests pass

# Plan: Discarded Mailbox for Non-Actionable Emails

**Status: COMPLETED** — All 3 phases done (2026-03-25)

## Context

The AI email pipeline marks non-actionable emails with `aiDraftStatus: "skipped"` but leaves them in the main inbox. Two-layer fix:
- **Layer 1** (ingestion): Clear newsletters (List-*/noreply signals) are never stored — `continue` and skip the DB entirely.
- **Layer 2** (AI-classified): Uncertain emails that pass ingestion and get classified by the AI as non-actionable are routed to a "Discarded" mailbox instead of the main inbox. Users can review them manually for false positives. Nightly cleanup physically deletes discarded records older than 24 hours (configurable).

**Backend architect review completed** — all HIGH/MEDIUM concerns addressed below.

---

## Execution Phases

| Phase | Scope | Risk | Independently Deployable |
|---|---|---|---|
| **Phase 1** | Ingestion pre-filter (Layer 1) | Low — no model/config changes, pure function + worker integration | Yes |
| **Phase 2** | Discarded mailbox routing (Layer 2) — model, pipeline, config, getData route | Medium — model change, new config, security-sensitive route change | Yes (requires Phase 1 deployed first) |
| **Phase 3** | Nightly cleanup job | Low — background job, no user-facing changes | Yes (requires Phase 2 deployed first) |

---

# PHASE 1 — Ingestion Pre-Filter (Layer 1) ✅ DONE

> **Goal**: Clear newsletters (List-*/noreply signals) are never stored in the DB.
> **Risk**: Low — pure function + worker integration, no model or config changes.
> **Deliverables**: `isAutomatedEmail()` helper, worker integration, unit + integration tests.

## 1.1 Detection Helper

**File:** `packages/email-integrations/src/helpers/isAutomatedEmail.ts` (NEW)

Extract detection to a named helper function `isAutomatedSender` for testability:

```typescript
// New helper: packages/email-integrations/src/helpers/isAutomatedSender.ts
const DEFAULT_PATTERN = /^no-?reply@|^notifications?@|^mailer@|^do-not-reply@|^bounce@/i;

export function isAutomatedEmail(normalized: {
    rawMetadata: { listUnsubscribe?: string; listId?: string };
    from?: { email?: string };
}): { automated: boolean; reason?: string } {
    if (normalized.rawMetadata.listUnsubscribe) return { automated: true, reason: "listUnsubscribe" };
    if (normalized.rawMetadata.listId) return { automated: true, reason: "listId" };
    if (DEFAULT_PATTERN.test(normalized.from?.email ?? "")) return { automated: true, reason: "automatedSender" };
    return { automated: false };
}
```

## 1.2 Worker Integration

**File:** `packages/email-integrations/src/workers/emailIngestWorker.ts`

In `processEmailIngest`, after `normalizeMessage()` and before `addItemToDb()`:

```typescript
const automatedCheck = isAutomatedEmail(normalized);
if (automatedCheck.automated) {
    console.log(`[EmailIngestWorker] Discarding automated email ${messageId} — reason: ${automatedCheck.reason}, from: ${normalized.from?.email}`);
    continue;
}
```

**Structured logging** includes `messageId`, `from`, and `reason` for diagnosability (architect concern L2).

**Note on idempotency**: Re-delivered Gmail messages hit the same header check and are skipped again. No DB state needed.

## 1.3 Tests — Phase 1

All tests use DI mocks (`vi.fn()`) — no real DB, LLM, or network calls.

### `packages/email-integrations/src/__tests__/isAutomatedEmail.test.ts` (NEW)

Pure function tests for the Layer 1 detection helper:

| Test case | Input | Expected |
|---|---|---|
| `listUnsubscribe` header present | `{ rawMetadata: { listUnsubscribe: "<mailto:unsub@x>" }, from: { email: "info@co.com" } }` | `{ automated: true, reason: "listUnsubscribe" }` |
| `listId` header present | `{ rawMetadata: { listId: "<list.co.com>" }, from: { email: "info@co.com" } }` | `{ automated: true, reason: "listId" }` |
| `noreply@` sender | `{ rawMetadata: {}, from: { email: "noreply@company.com" } }` | `{ automated: true, reason: "automatedSender" }` |
| `no-reply@` sender (hyphenated) | `{ rawMetadata: {}, from: { email: "no-reply@company.com" } }` | `{ automated: true, reason: "automatedSender" }` |
| `do-not-reply@` sender | `{ rawMetadata: {}, from: { email: "do-not-reply@company.com" } }` | `{ automated: true, reason: "automatedSender" }` |
| `notifications@` sender | `{ rawMetadata: {}, from: { email: "notifications@company.com" } }` | `{ automated: true, reason: "automatedSender" }` |
| `mailer@` sender | `{ rawMetadata: {}, from: { email: "mailer@company.com" } }` | `{ automated: true, reason: "automatedSender" }` |
| `bounce@` sender | `{ rawMetadata: {}, from: { email: "bounce@company.com" } }` | `{ automated: true, reason: "automatedSender" }` |
| Normal sender, no list headers | `{ rawMetadata: {}, from: { email: "john@client.com" } }` | `{ automated: false }` |
| Missing `from` field | `{ rawMetadata: {} }` | `{ automated: false }` |
| Priority: `listUnsubscribe` wins over sender match | `{ rawMetadata: { listUnsubscribe: "..." }, from: { email: "noreply@x.com" } }` | `reason: "listUnsubscribe"` (not `"automatedSender"`) |

### `packages/email-integrations/src/__tests__/emailIngestWorker.test.ts` (ADD to existing)

Add test cases for the Layer 1 pre-filter integration:

- **Automated email skipped**: email with `listUnsubscribe` in `rawMetadata` → `addItemToDb` NOT called, no afterNew hooks fired
- **Automated email skipped (noreply sender)**: email from `noreply@company.com` → `addItemToDb` NOT called
- **Non-automated email stored**: email from `john@client.com` with no list headers → `addItemToDb` IS called, afterNew hooks fire
- **Mixed batch**: 3 messages (1 automated, 2 normal) → only 2 calls to `addItemToDb`

## 1.4 Files Summary — Phase 1

| File | Change |
|---|---|
| `packages/email-integrations/src/helpers/isAutomatedEmail.ts` | NEW — Layer 1 detection helper (extracted for testability) |
| `packages/email-integrations/src/workers/emailIngestWorker.ts` | Layer 1: skip storage using `isAutomatedEmail()` |

## 1.5 Verification — Phase 1

1. Send email with `List-Unsubscribe` header → verify it is **never stored** in `incomingEmails`
2. Send email from `noreply@` address → verify same
3. Send a real client inquiry → verify it IS stored normally (no regression)
4. Run tests: `pnpm vitest packages/email-integrations`

## 1.6 Documentation — Phase 1

### `packages/email-integrations/README.md` — Updates

**1. Update "Ingest Pipeline" section** — Add Layer 1 pre-filter step to the data flow diagram:

```
   BullMQ job enqueued (EMAIL_INGEST, 2s delay, deduplicated by jobId)
        ↓ emailIngestWorker picks up job
   refreshToken if needed
   fetchHistorySince(startHistoryId) with pagination
   gmail.users.messages.get() for each INBOX message
   normalizeMessage()
   ▶ isAutomatedEmail() check — List-*/noreply signals → skip, never stored   ◀ NEW
   addItemToDb("incomingEmails")
   advance historyId in emailIntegrations doc
```

**2. Add new section: "Ingestion Pre-Filter (Layer 1)"** after the Ingest Pipeline section:

Document:
- What `isAutomatedEmail()` checks (List-Unsubscribe, List-Id, automated sender patterns)
- Which patterns are matched (the regex)
- That filtered emails are never stored — no DB record, no AI processing
- Structured logging with `messageId`, `from`, and `reason` for diagnosability
- Idempotency: re-delivered emails hit the same header check
- File location: `src/helpers/isAutomatedEmail.ts`

**3. Update "Package Structure"** — Add `isAutomatedEmail.ts` to the helpers directory listing:

```
    ├── helpers/
    │   ├── token.ts                   ← needsRefresh(), isPermanentOAuthError()
    │   ├── emailAddress.ts            ← parseEmailAddress()
    │   ├── pubsub.ts                  ← decodePubSubPayload()
    │   ├── isAutomatedEmail.ts        ← isAutomatedEmail() — Layer 1 pre-filter   ◀ NEW
    │   └── index.ts                   ← barrel re-export
```

**4. Update "Testing" table** — Add new test file entry:

```
| `isAutomatedEmail.test.ts` | Pure fn: listUnsubscribe, listId, noreply sender, do-not-reply, mailer, bounce, normal sender, missing from, priority order |
```

### Phase 1 Acceptance Criteria

- [x] `isAutomatedEmail()` helper implemented and exported
- [x] Worker skips automated emails before `addItemToDb`
- [x] All unit tests pass for `isAutomatedEmail`
- [x] All integration tests pass for `emailIngestWorker`
- [x] Manual verification: newsletter with `List-Unsubscribe` is never stored
- [x] Manual verification: real client email is stored normally
- [x] Documentation updated in `packages/email-integrations/README.md`

---

# PHASE 2 — Discarded Mailbox Routing (Layer 2)

> **Goal**: Emails that pass Layer 1 but are AI-classified as non-actionable are routed to a "Discarded" mailbox instead of the main inbox. Users can review them via a separate UI view.
> **Risk**: Medium — model change, new config category, security-sensitive getData route change.
> **Depends on**: Phase 1 deployed.
> **Deliverables**: Model change, pipeline routing, `defaultFilters` in getData, `discardedEmails` config, RBAC, tests.

## 2.1 Model Change

**File:** `apps/base-app/src/data/models/IncomingEmail.model.ts`

```typescript
mailboxFolder: {
    type: String,
    enum: ["inbox", "discarded"],
    default: "inbox",
},
```

Add indexes:
```typescript
// Primary query index (tenant inbox view)
IncomingEmailSchema.index({ tenantId: 1, mailboxFolder: 1, receivedAt: -1 });
// Cleanup job index (cross-tenant, no tenantId prefix)
IncomingEmailSchema.index({ mailboxFolder: 1, aiDraftStatus: 1, receivedAt: 1 });
```

**Legacy docs**: Existing records have no `mailboxFolder` field. The inbox filter `{ $ne: "discarded" }` correctly matches documents where the field is `undefined`, so **no migration needed**.

## 2.2 Pipeline: Move to Discarded on Skip

**File:** `packages/ai-email/src/pipeline/pipelineOrchestrator.ts`

In **two existing skip paths**, after `syncEmailAiStatus("skipped")`, add one `updateItemFromDb` call:

```typescript
await deps.updateItemFromDb({
    id: incomingEmailId,
    category: "incomingEmails",
    data: { mailboxFolder: "discarded" },
    models: deps.models,
});
```

**Path A — `runClassification`, pre-classifier skip (lines ~213–216):**
```typescript
await syncEmailAiStatus(incomingEmailId, "skipped", { updateItemFromDb, models });
await updateItemFromDb({ id: incomingEmailId, category: "incomingEmails", data: { mailboxFolder: "discarded" }, models });
console.log(`[PipelineOrchestrator] Draft ${draftId} pre-classified ... — LLM skipped`);
return;
```

**Path B — `runContextBuild`, skipIntents check (lines ~290–299):**
```typescript
await syncEmailAiStatus(incomingEmailId, "skipped", { updateItemFromDb, models });
await updateItemFromDb({ id: incomingEmailId, category: "incomingEmails", data: { mailboxFolder: "discarded" }, models });
return;
```

No changes to `OrchestratorDeps` for this part. Uses already-injected `updateItemFromDb`.

**Pipeline stage ordering confirmed**: Classification → Context Build → Generation → Validation → Send. Both skip paths (pre-classifier in Classification, skipIntents in Context Build) occur BEFORE draft generation, so no orphaned drafts are created.

## 2.3 Config: Update incomingEmails (Main Inbox)

**File:** `apps/base-app/src/data/config/incomingEmails.ts`

Add `defaultFilters` at the config root level and `mailboxFolder` to forms:

```typescript
defaultFilters: { mailboxFolder: { $ne: "discarded" } },
itemsTable: {
    values: [ ... ]  // unchanged
},
forms: {
    read: {
        values: [
            // ... existing fields ...
            {
                name: "mailboxFolder",
                label: "Mailbox",
                type: "select",
                validation: "text",
                options: [
                    { value: "inbox", name: "Inbox" },
                    { value: "discarded", name: "Discarded" },
                ],
            },
        ]
    },
    update: { /* same addition */ }
}
```

## 2.4 New Config: Discarded Mailbox View

**File:** `apps/base-app/src/data/config/discardedEmails.ts` (new file)

Multi-config single-model pattern — same `incomingEmails` collection, different default filter:

```typescript
import { FaTrashAlt } from "@react-icons/all-files/fa/FaTrashAlt";

const discardedEmails = {
    data: {
        name: "incomingEmails",        // same MongoDB collection
        configName: "discardedEmails", // unique config key
        singularName: "Discarded Email",
        pluralName: "Discarded",
        icon: FaTrashAlt,
    },
    defaultFilters: { mailboxFolder: "discarded" },
    itemsTable: {
        values: [
            { key: "from", value: "from.email" },
            { key: "subject", value: "subject" },
            { key: "aiDraftStatus", value: "aiDraftStatus", className: "sm:justify-center" },
            { key: "receivedAt", value: "receivedAt", className: "sm:justify-center" },
            { key: "actions", value: "actions", type: "quickMenu", className: "sm:justify-center" },
        ],
    },
    forms: {
        read: { /* same fields as incomingEmails read form */ },
    },
};

export default discardedEmails;
```

Register in the configs index file. **RBAC**: Check with `get_rbac` before implementation to determine if `discardedEmails` needs explicit permission entries in the roles registry.

## 2.5 getData Route: Add `defaultFilters` Support (SECURITY-HARDENED)

**File:** `apps/base-app/src/app/api/getData/route.ts`

In `fetchDefault`, enforce config-level default filters using `$and` to prevent client bypass:

```typescript
const defaultFilters = cfgForCat?.defaultFilters ?? {};
const hasDefaults = Object.keys(defaultFilters).length > 0;

// Use $and to enforce defaults — client filters CANNOT override them
const finalFilter = hasDefaults
    ? { $and: [defaultFilters, filterQuery] }
    : filterQuery;
// Use finalFilter instead of filterQuery in getDataFromDb call
```

**Why `$and` instead of spread**: `{ ...defaultFilters, ...filterQuery }` would let a client override `mailboxFolder: { $ne: "discarded" }` by sending `{ mailboxFolder: "something" }`. The `$and` pattern enforces both constraints. (Architect concern H3 — rated HIGH security).

**Scope**: This only affects the `getData` API route. Background jobs (`loadEmail`, `buildContext` in pipeline) call `getDataFromDb` directly with their own filters — confirmed NOT affected.

## 2.6 Tests — Phase 2

All tests use DI mocks (`vi.fn()`) — no real DB, LLM, or network calls.

### `packages/ai-email/src/__tests__/pipelineOrchestrator.test.ts` (ADD to existing)

Add test cases for `mailboxFolder: "discarded"` routing:

- **`runClassification` pre-classifier skip → discarded**: when pre-classifier returns a `skipIntents` match → `updateItemFromDb` called with `{ mailboxFolder: "discarded" }` on `incomingEmails` category, using `expect.objectContaining()`
- **`runContextBuild` skipIntents match → discarded**: when LLM classifies intent in `skipIntents` → `updateItemFromDb` called with `{ mailboxFolder: "discarded" }` on `incomingEmails` category
- **Non-skip intent → NOT discarded**: when LLM classifies as `inquiry` → `updateItemFromDb` NOT called with `mailboxFolder` key
- **`mailboxFolder` update happens AFTER `syncEmailAiStatus`**: verify call order using mock call indices

## 2.7 Files Summary — Phase 2

| File | Change |
|---|---|
| `apps/base-app/src/data/models/IncomingEmail.model.ts` | Add `mailboxFolder` field + 2 indexes |
| `packages/ai-email/src/pipeline/pipelineOrchestrator.ts` | `mailboxFolder: "discarded"` in 2 skip paths |
| `apps/base-app/src/app/api/getData/route.ts` | Add `defaultFilters` merge with `$and` enforcement |
| `apps/base-app/src/data/config/incomingEmails.ts` | Add `defaultFilters` to config root + `mailboxFolder` to forms |
| `apps/base-app/src/data/config/discardedEmails.ts` | NEW — discarded mailbox view config |
| Configs index file | Register `discardedEmails` config |

## 2.8 Verification — Phase 2

1. Send newsletter with no obvious headers → verify it IS stored, AI classifies it, then it moves to Discarded mailbox
2. Send a real client inquiry → verify it stays in main inbox with an active draft
3. Discarded mailbox shows only `mailboxFolder: "discarded"` emails
4. Main inbox does NOT show discarded emails (including legacy docs without `mailboxFolder`)
5. Verify a client cannot bypass `defaultFilters` by sending `mailboxFolder` in filter params
6. Run tests: `pnpm vitest packages/ai-email`

## 2.9 Documentation — Phase 2

### `packages/email-integrations/README.md` — Updates

**1. Update `incomingEmails` data model table** — Add `mailboxFolder` field:

```
| `mailboxFolder` | `"inbox"` \| `"discarded"` | Default `"inbox"`. Set to `"discarded"` by AI pipeline when classified as non-actionable |
```

And add the new indexes:

```
Indexes: { tenantId, messageId } unique · { tenantId, mailboxFolder, receivedAt: -1 } · { mailboxFolder, aiDraftStatus, receivedAt: 1 } (cleanup)
```

### `packages/ai-email/README.md` — Updates

**1. Update "Pipeline Overview"** — Add discarded mailbox routing to the skip paths:

```
1. **Pre-classify** (deterministic, no LLM) — ... If matched and intent is in `skipIntents`,
   the draft is written as `skipped`, the email is moved to the Discarded mailbox
   (`mailboxFolder: "discarded"`), and no further jobs are enqueued.
2. **Classify** — ... If intent is in `skipIntents`, the email is moved to Discarded and stops here.
```

**2. Add new section: "Discarded Mailbox (Layer 2)"** after the Gmail Label Filtering section:

Document:
- What it does: emails classified as non-actionable by the AI are moved to `mailboxFolder: "discarded"` instead of staying in the main inbox
- Two skip paths that trigger it: pre-classifier skip in `runClassification` and `skipIntents` check in `runContextBuild`
- Users can review discarded emails via the `discardedEmails` config (multi-config single-model pattern, same `incomingEmails` collection)
- The main inbox filters out discarded emails via `defaultFilters: { mailboxFolder: { $ne: "discarded" } }`
- Legacy documents (no `mailboxFolder` field) correctly appear in inbox (`$ne: "discarded"` matches `undefined`)

**3. Update "Testing" table** — Add new test file entries:

```
| `pipelineOrchestrator.test.ts` | (existing + new) Pre-classifier skip → discarded, skipIntents → discarded, non-skip → NOT discarded |
```

### Phase 2 Acceptance Criteria

- [x] `mailboxFolder` field added to IncomingEmail model with indexes
- [x] Pipeline orchestrator routes skipped emails to `mailboxFolder: "discarded"` in both skip paths
- [x] `defaultFilters` enforced via `$and` in getData route (security-hardened)
- [x] `incomingEmails` config updated with `defaultFilters` and `mailboxFolder` form field
- [x] `discardedEmails` config created and registered
- [x] RBAC checked and updated if needed
- [x] All pipeline orchestrator tests pass
- [x] Manual verification: AI-classified non-actionable email appears in Discarded, not in inbox
- [x] Manual verification: client cannot bypass `defaultFilters`
- [x] Documentation updated in `packages/ai-email/README.md` and `packages/email-integrations/README.md`

---

# PHASE 3 — Nightly Cleanup

> **Goal**: Physically delete old discarded emails and their AI drafts on a configurable schedule.
> **Risk**: Low — background job, no user-facing changes. Can run without this phase for weeks while validating Phase 2.
> **Depends on**: Phase 2 deployed.
> **Deliverables**: Cleanup function, worker integration, scheduled job, env var config, tests.

## 3.1 Cleanup Function

**File:** `packages/ai-email/src/cleanup/discardedEmailCleanup.ts` (NEW — separate module per architect concern M4)

```typescript
export interface DiscardedEmailCleanupDeps {
    getDataFromDb: (args: any) => Promise<any>;
    deleteItemFromDb: (args: any) => Promise<any>;
    models: any;
}

export async function discardedEmailCleanup(deps: DiscardedEmailCleanupDeps): Promise<void> {
    const retentionDays = parseInt(process.env.DISCARD_EMAIL_RETENTION_DAYS ?? "1", 10);
    const batchSize = parseInt(process.env.DISCARD_CLEANUP_BATCH_SIZE ?? "100", 10);
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);

    // Cross-tenant query — intentional for system-level cleanup.
    // Uses dedicated index: { mailboxFolder: 1, aiDraftStatus: 1, receivedAt: 1 }
    // Only deletes emails with terminal aiDraftStatus to avoid race with active pipeline (H4).
    const oldEmails: any[] = (await deps.getDataFromDb({
        category: "incomingEmails",
        data: {
            mailboxFolder: "discarded",
            aiDraftStatus: { $in: ["skipped", "completed", "failed"] },
            receivedAt: { $lt: cutoff },
        },
        models: deps.models,
        limit: batchSize,
        sort: { receivedAt: 1 },  // Oldest first for consistent forward progress (M6)
    })) ?? [];

    if (!oldEmails.length) {
        console.log("[DiscardedEmailCleanup] No old discarded emails to clean up");
        return;
    }

    console.log(`[DiscardedEmailCleanup] Cleaning up ${oldEmails.length} discarded email(s), retention: ${retentionDays}d`);

    for (const email of oldEmails) {
        const emailId = email._id.toString();
        try {
            // Delete child drafts first
            const drafts: any[] = (await deps.getDataFromDb({
                category: "aiEmailDrafts",
                data: { incomingEmailId: emailId, tenantId: email.tenantId },
                models: deps.models,
            })) ?? [];

            let allDraftsDeleted = true;
            for (const draft of drafts) {
                try {
                    await deps.deleteItemFromDb({ id: draft._id.toString(), category: "aiEmailDrafts", models: deps.models });
                } catch (draftErr: any) {
                    console.warn(`[DiscardedEmailCleanup] Failed to delete draft ${draft._id} for email ${emailId}: ${draftErr?.message}`);
                    allDraftsDeleted = false;
                }
            }

            // Only delete parent email if ALL child drafts were deleted (M5 — no orphaned refs)
            if (allDraftsDeleted) {
                await deps.deleteItemFromDb({ id: emailId, category: "incomingEmails", models: deps.models });
            } else {
                console.warn(`[DiscardedEmailCleanup] Skipping email ${emailId} deletion — some drafts failed to delete`);
            }
        } catch (err: any) {
            console.warn(`[DiscardedEmailCleanup] Cleanup failed for email ${emailId}: ${err?.message}`);
        }
    }
}
```

**Key safeguards**:
- `aiDraftStatus: { $in: ["skipped", "completed", "failed"] }` — never deletes emails with active pipeline (H4)
- `sort: { receivedAt: 1 }` — oldest first, consistent forward progress across runs (M6)
- Draft deletion failure → skip parent email deletion → retry next run (M5)
- Cross-tenant query uses dedicated index `{ mailboxFolder: 1, aiDraftStatus: 1, receivedAt: 1 }` (H2)

**Known limitation (H1)**: Physical deletion removes the `(tenantId, messageId)` dedup index guard. Re-ingestion after deletion could recreate the email. Accepted risk — re-ingested emails would be re-classified correctly by the pipeline.

## 3.2 Worker Integration

**File:** `packages/ai-email/src/workers/aiPipelineWorker.ts`

```typescript
import { discardedEmailCleanup } from "../cleanup/discardedEmailCleanup";

// Add to SYSTEM_JOB_TYPES:
const SYSTEM_JOB_TYPES = new Set(["ai-stalled-recovery", "ai-email-cleanup"]);

// In processJob:
} else if (jobType === "ai-email-cleanup") {
    await discardedEmailCleanup({
        getDataFromDb: config.getDataFromDb,
        deleteItemFromDb: config.deleteItemFromDb,
        models: config.models,
    });
}
```

## 3.3 Worker Config + Scheduled Job Registration

**File:** `packages/ai-email/src/workers/aiPipelineWorker.ts` — Add `deleteItemFromDb` to `AiPipelineWorkerConfig` interface.

**File:** `apps/base-app/src/config/setupWorkers.ts`

```typescript
import { getDataFromDb, addItemToDb, updateItemFromDb, findOneAndUpdateInDb, deleteItemFromDb } from "@moix197/db/server";

initializeAiPipelineWorker({
    getDataFromDb,
    updateItemFromDb,
    addItemToDb,
    findOneAndUpdateInDb,
    deleteItemFromDb,   // ADD
    models: basicModels,
    pipelineConfig: aiEmailConfig,
});
```

## 3.4 Scheduled Job — Follow Existing Pattern

**File:** `apps/base-app/src/config/scheduledJobs.ts`

Add new job entry following the established pattern with env var overrides:

```typescript
{
    name: "ai-email-cleanup",
    description: "Delete old discarded emails and their AI drafts",
    jobType: "ai-email-cleanup",
    queueName: QUEUE_NAMES.AI_PIPELINE,
    schedule: "0 3 * * *",                              // Default: 3am daily
    scheduleEnvVar: "DISCARD_CLEANUP_CRON",              // Override via env
    enabledEnvVar: "ENABLE_DISCARD_EMAIL_CLEANUP",       // Toggle via env
},
```

This uses the existing `getJobSchedule()` and `isJobEnabled()` helpers — **no hardcoded cron in setupWorkers.ts**.

## 3.5 Environment Variables (Phase 3)

| Variable | Default | Purpose |
|---|---|---|
| `DISCARD_EMAIL_RETENTION_DAYS` | `1` | Days to keep discarded emails before physical deletion |
| `DISCARD_CLEANUP_BATCH_SIZE` | `100` | Max emails processed per cleanup run |
| `DISCARD_CLEANUP_CRON` | `0 3 * * *` | Cron schedule override for cleanup job |
| `ENABLE_DISCARD_EMAIL_CLEANUP` | `true` | Toggle cleanup job on/off |

## 3.6 Tests — Phase 3

All tests use DI mocks (`vi.fn()`) — no real DB, LLM, or network calls. Use `vi.useFakeTimers()` where time-dependent logic is tested.

### `packages/ai-email/src/__tests__/discardedEmailCleanup.test.ts` (NEW)

Full test suite for the cleanup function:

| Test case | Setup | Assertion |
|---|---|---|
| No old emails | `getDataFromDb` returns `[]` | Logs "No old discarded emails", `deleteItemFromDb` NOT called |
| Deletes emails + drafts | `getDataFromDb` returns 2 emails, each with 1 draft | `deleteItemFromDb` called 4 times (2 drafts + 2 emails), drafts deleted before parents |
| Draft deletion failure → skip parent | Draft `deleteItemFromDb` throws | Parent email NOT deleted, warning logged, loop continues to next email |
| Email deletion failure → continues | Email `deleteItemFromDb` throws | Warning logged, loop continues to next email |
| Respects `DISCARD_EMAIL_RETENTION_DAYS` | Set env to `"7"`, use `vi.useFakeTimers()` | Cutoff date is 7 days ago, passed correctly in query |
| Respects `DISCARD_CLEANUP_BATCH_SIZE` | Set env to `"50"` | `getDataFromDb` called with `limit: 50` |
| Default retention is 1 day | No env var set | Cutoff is 24h ago |
| Sort order is oldest first | — | `getDataFromDb` called with `sort: { receivedAt: 1 }` |
| Only targets terminal statuses | — | `getDataFromDb` called with `aiDraftStatus: { $in: ["skipped", "completed", "failed"] }` |
| Cross-tenant query | Emails have different `tenantId` values | All processed correctly, no `tenantId` in cleanup query |

## 3.7 Files Summary — Phase 3

| File | Change |
|---|---|
| `packages/ai-email/src/cleanup/discardedEmailCleanup.ts` | NEW — cleanup function (separate module) |
| `packages/ai-email/src/workers/aiPipelineWorker.ts` | Add `"ai-email-cleanup"` job type + `deleteItemFromDb` to config interface |
| `apps/base-app/src/config/scheduledJobs.ts` | Add `ai-email-cleanup` job entry |
| `apps/base-app/src/config/setupWorkers.ts` | Import + pass `deleteItemFromDb` to AI pipeline worker |

## 3.8 Verification — Phase 3

1. Manually trigger cleanup → verify only terminal-status emails + their drafts are deleted
2. Verify cleanup does NOT delete emails with active pipeline status
3. Verify draft deletion failure skips parent email (retry on next run)
4. Run tests: `pnpm vitest packages/ai-email`

## 3.9 Documentation — Phase 3

### `packages/ai-email/README.md` — Updates

**1. Add new section: "Discarded Email Cleanup"** after the Discarded Mailbox section:

Document:
- Purpose: physically deletes old discarded emails and their AI drafts
- Function location: `src/cleanup/discardedEmailCleanup.ts`
- Scheduled via BullMQ recurring job `ai-email-cleanup` (configured in `scheduledJobs.ts`)
- Environment variables table:

```
| Variable | Default | Description |
|---|---|---|
| `DISCARD_EMAIL_RETENTION_DAYS` | `1` | Days before discarded emails are physically deleted |
| `DISCARD_CLEANUP_BATCH_SIZE` | `100` | Max emails processed per cleanup run |
| `DISCARD_CLEANUP_CRON` | `0 3 * * *` | Cron schedule (overridable) |
| `ENABLE_DISCARD_EMAIL_CLEANUP` | `true` | Toggle on/off |
```

- Safety mechanisms:
  - Only deletes emails with terminal `aiDraftStatus` (`skipped`, `completed`, `failed`) — never touches active pipeline
  - Deletes child drafts before parent email — if any draft deletion fails, parent is skipped (retried next run)
  - Processes oldest first (`receivedAt: 1`) for consistent forward progress
  - Cross-tenant (system-level job) — uses dedicated index `{ mailboxFolder, aiDraftStatus, receivedAt }`
- Known limitation: physical deletion removes `(tenantId, messageId)` dedup guard

**2. Update "Testing" table** — Add new test file entries:

```
| `discardedEmailCleanup.test.ts` | Cleanup: no-op when empty, deletes drafts+emails, draft failure skips parent, env var overrides, sort order, terminal status guard |
```

### Phase 3 Acceptance Criteria

- [x] `discardedEmailCleanup` function implemented with DI
- [x] Worker integration: `ai-email-cleanup` job type registered
- [x] `deleteItemFromDb` added to `AiPipelineWorkerConfig` and passed from `setupWorkers.ts`
- [x] Scheduled job registered in `scheduledJobs.ts` with env var overrides
- [x] All cleanup tests pass (10/10)
- [x] Manual verification: cleanup deletes only terminal-status discarded emails + their drafts
- [x] Manual verification: active pipeline emails are NOT touched
- [x] Documentation updated in `packages/ai-email/README.md`

---

# Cross-Phase Reference

## All Files to Modify / Create

| File | Phase | Change |
|---|---|---|
| `packages/email-integrations/src/helpers/isAutomatedEmail.ts` | 1 | NEW — Layer 1 detection helper (extracted for testability) |
| `packages/email-integrations/src/workers/emailIngestWorker.ts` | 1 | Layer 1: skip storage using `isAutomatedEmail()` |
| `apps/base-app/src/data/models/IncomingEmail.model.ts` | 2 | Add `mailboxFolder` field + 2 indexes |
| `packages/ai-email/src/pipeline/pipelineOrchestrator.ts` | 2 | `mailboxFolder: "discarded"` in 2 skip paths |
| `apps/base-app/src/app/api/getData/route.ts` | 2 | Add `defaultFilters` merge with `$and` enforcement |
| `apps/base-app/src/data/config/incomingEmails.ts` | 2 | Add `defaultFilters` to config root + `mailboxFolder` to forms |
| `apps/base-app/src/data/config/discardedEmails.ts` | 2 | NEW — discarded mailbox view config |
| Configs index file | 2 | Register `discardedEmails` config |
| `packages/ai-email/src/cleanup/discardedEmailCleanup.ts` | 3 | NEW — cleanup function (separate module) |
| `packages/ai-email/src/workers/aiPipelineWorker.ts` | 3 | Add `"ai-email-cleanup"` job type + `deleteItemFromDb` to config interface |
| `apps/base-app/src/config/scheduledJobs.ts` | 3 | Add `ai-email-cleanup` job entry |
| `apps/base-app/src/config/setupWorkers.ts` | 3 | Import + pass `deleteItemFromDb` to AI pipeline worker |

## What Does NOT Change

- Pre-classifier rules, LLM classification prompt, or classification logic
- Draft creation or status transitions in the hot path
- `syncEmailAiStatus` signature — only adds one extra `updateItemFromDb` call after it in skip paths
- Pipeline stage ordering (classify → context → generate → validate → send)
- Background jobs querying `incomingEmails` directly (not affected by `defaultFilters` — only the getData API route is)

## Architect Concerns — Resolution Summary

| ID | Severity | Concern | Resolution | Phase |
|---|---|---|---|---|
| H1 | HIGH | Physical deletion removes dedup guard | Accepted risk — 24h retention. Re-ingested emails re-classified correctly | 3 |
| H2 | HIGH | Cross-tenant cleanup query + index | Dedicated index `{ mailboxFolder, aiDraftStatus, receivedAt }` + documented intent | 2 (index), 3 (query) |
| H3 | HIGH | `defaultFilters` merge allows bypass | `$and` enforcement in getData route — client cannot override | 2 |
| H4 | HIGH | Cleanup races with active pipeline | Terminal `aiDraftStatus` guard in cleanup query | 3 |
| H5 | HIGH | Layer 1/2 authority divergence | Documented: Layer 1 = header-based hard filter, Layer 2 = AI soft classification | 1, 2 |
| M1 | MED | `defaultFilters` affects bg jobs | Confirmed safe — bg jobs call `getDataFromDb` directly, not through route | 2 |
| M2 | MED | `OrchestratorDeps` interface change | `deleteItemFromDb` added to `AiPipelineWorkerConfig`, NOT `OrchestratorDeps`. Cleanup has its own deps interface | 3 |
| M3 | MED | Legacy docs lack `mailboxFolder` | `$ne: "discarded"` correctly matches `undefined`. No migration needed | 2 |
| M4 | MED | Cleanup in wrong module | Moved to `packages/ai-email/src/cleanup/discardedEmailCleanup.ts` | 3 |
| M5 | MED | Draft failure → orphaned refs | Skip parent deletion if any draft fails. Retry next run | 3 |
| M6 | MED | No sort in cleanup batch | `sort: { receivedAt: 1 }` for consistent forward progress | 3 |
| L1 | LOW | Regex not testable | Extracted to `isAutomatedEmail()` helper | 1 |
| L2 | LOW | No structured logging | Structured log with `messageId`, `from`, `reason` | 1 |
| L3 | LOW | RBAC for new category | Check `get_rbac` during implementation | 2 |

## Full Verification Checklist (All Phases)

1. Send email with `List-Unsubscribe` header → verify it is **never stored** in `incomingEmails` _(Phase 1)_
2. Send email from `noreply@` address → verify same _(Phase 1)_
3. Send newsletter with no obvious headers → verify it IS stored, AI classifies it, then it moves to Discarded mailbox _(Phase 2)_
4. Send a real client inquiry → verify it stays in main inbox with an active draft _(Phase 1 + 2)_
5. Discarded mailbox shows only `mailboxFolder: "discarded"` emails _(Phase 2)_
6. Main inbox does NOT show discarded emails (including legacy docs without `mailboxFolder`) _(Phase 2)_
7. Verify a client cannot bypass `defaultFilters` by sending `mailboxFolder` in filter params _(Phase 2)_
8. Manually trigger cleanup → verify only terminal-status emails + their drafts are deleted _(Phase 3)_
9. Run tests: `pnpm vitest packages/ai-email` and `pnpm vitest packages/email-integrations` _(All phases)_

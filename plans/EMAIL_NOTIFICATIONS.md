# Plan: Add Notifications for Incoming Emails & AI Draft Ready — Testable Phases

## Context

Email integrations and AI draft generation are working, but no in-app notifications are dispatched when:
1. A new email arrives (incoming email ingested)
2. An AI draft finishes generation and is ready for review

Users have no way to know these events happened without manually checking.

---

## Key Findings

- **Incoming emails**: Created via `addItemToDb` in `emailIngestWorker.ts`. **afterNew config hooks fire** — adding a `sendNotification` to the config works, BUT the worker does not pass `cb`, `transactionCb`, or `broadcastCb` to `runConfigActions`, so the `sendNotification` hook would silently skip (the hook checks `if (!cb || !models)` and warns/continues, and without `transactionCb` the notification `dbOperations` entries are dropped). **Fix required in worker — all three callbacks needed.**
- **AI drafts → "ready"**: Set by `updateDraftStatusAndLog()` in `pipelineOrchestrator.ts` via `updateItemFromDb` which does **NOT** trigger afterUpdate config hooks. Notification must be dispatched from the pipeline code.
- **Existing notification infrastructure**: `sendNotification` hook logic lives inline in `addValuesFromConfig.ts` (L787-892). It uses `resolveNotificationRecipients` (deprecated wrapper) + `getUserDisplay` from `recipientHelpers.ts`, interpolates strings, builds notification objects, and pushes to `dbOperations`.
- **Problem**: The notification-building logic is embedded in the hook executor — not reusable from outside config hooks.
- **Recipient resolution gap**: `resolveRecipients` for `type: "roles"` queries `UserTenantModel.find({ tenantId, role: { $in: roles } })` with **no status filter** and **no `tenantId` ObjectId cast** — returns inactive/suspended/invited users and risks silent zero-match on string/ObjectId mismatch.
- **No real-time push**: Neither the ingest worker nor the pipeline broadcasts to WebSocket after inserting notifications. Users only see them on page refresh.
- **Stalled draft recovery risk**: `recoverStalledDrafts` can re-enqueue jobs that re-enter `runValidation`, meaning notifications can fire more than once per draft without an idempotency guard.

---

## Approach: Extract a Reusable Helper, Organized in Testable Phases

Extract the core "build + insert notifications" logic from the `sendNotification` hook into a standalone function in `@moix197/server-helpers`. Both the config hook and the pipeline can then use it.

---

## Phase 1: Extract `buildNotifications` helper + fix active filter + unit tests ✅ COMPLETED

**Goal**: Create the reusable core and prove it works in isolation — no integration yet.

### Step 1.1 — Create `buildNotifications` helper in `notificationHelpers.ts`

**File**: `packages/server-helpers/notificationHelpers.ts`

Add a new exported function that:
1. Resolves recipients via `resolveRecipients` directly (replace deprecated `resolveNotificationRecipients` wrapper)
2. **Filters out non-active recipients** — add `status: "active"` to the roles query, or filter after resolution
3. Gets display info for each recipient via `getUserDisplay` — **parallelize with `Promise.all`** instead of sequential loop
4. Builds typed notification data objects (title, message, type, priority, relatedItem, deduplicationKey)
5. Returns the built objects — callers decide how to persist (dbOperations batch or direct insert)

```typescript
interface NotificationRecord {
    recipientId: string;
    recipientDisplay: { name?: string; email?: string };
    senderId: string | null;
    senderDisplay: { name?: string; email?: string } | null;
    title: string;
    message: string;
    type: "info" | "success" | "warning" | "error";
    priority: "low" | "normal" | "high";
    relatedItem: { category: string; itemId: string; itemTitle?: string };
    deduplicationKey?: string;
    tenantId: Types.ObjectId;
}

interface BuildNotificationsArgs {
    recipients: RecipientsConfig;
    notification: {
        title: string;
        message: string;
        type?: "info" | "success" | "warning" | "error";
        priority?: "low" | "normal" | "high";
        linkTo: { category: string; itemId: string };
    };
    itemValues: Record<string, any>;   // the record that triggered the notification
    sender?: { id?: string | null; display?: { name?: string; email?: string } | null };
    deduplicationKey?: string;
    models: any;
    getDataFromDb?: (args: any) => Promise<any>;  // needed for member/relation resolution
}
```

**Key design notes:**
- `itemValues` serves two purposes: string interpolation context (`{from.email}`, `{subject}`) and `linkTo.itemId` resolution. Callers must include both template variables and the ID field referenced by `linkTo.itemId`.
- `sender` is optional — pipeline notifications are system-generated. When omitted, `senderId: null` and `senderDisplay: null` are set explicitly (not `undefined`) to distinguish "system notification" from "bug."
- `getDataFromDb` is optional — needed for `"members"` and `"relatedMembers"` recipient types, not for `"roles"`.
- `deduplicationKey` is optional — when provided, it is included in each built notification for idempotency (see Phase 1.4).
- Returns `NotificationRecord[]` (typed, not `any[]`) or empty array on failure.
- **Remove the deprecated `resolveNotificationRecipients` wrapper** — use `resolveRecipients` directly. Verify no external callers import the deprecated wrapper before removing the export from `index.ts`.
- `getUserDisplay` calls are parallelized via `Promise.all` to avoid N sequential DB queries for large recipient sets.

### Step 1.2 — Fix `resolveRecipients` to filter active users and cast tenantId

**File**: `packages/server-helpers/recipientHelpers.ts` (~L107)

Two fixes in the `"roles"` recipient type query:

```typescript
// Before:
await UserTenantModel.find({ tenantId, role: { $in: roles } })

// After:
await UserTenantModel.find({
    tenantId: new Types.ObjectId(tenantId),
    role: { $in: roles },
    status: "active",
})
```

**Note**: Verified that `"active"` is a valid `LifecycleStatus` in `packages/helpers/src/types/statusTypes.ts`. The `ObjectId` cast prevents silent zero-match when `tenantId` is passed as a string (common in worker/pipeline contexts).

### Step 1.3 — Add `deduplicationKey` support to notifications

Add a sparse unique compound index on the `notifications` collection:

```typescript
// In notifications model/config
{ recipientId: 1, deduplicationKey: 1 }, { unique: true, sparse: true }
```

This allows callers to pass a key like `"incomingEmail:${emailId}"` or `"aiDraft:ready:${draftId}"` to prevent duplicate notifications from stall recovery or worker retries. The sparse index means notifications without a key are unaffected. Adding this index now prevents a painful migration later.

### Step 1.4 — Write unit tests

**File**: `packages/server-helpers/src/__tests__/buildNotifications.test.ts`

Follow existing DI pattern: inject `models` with `vi.fn()` mocks. Follow fixture factory pattern (`makeRecipientConfig`, `makeNotificationConfig`).

Test cases:
- Happy path: roles-based recipients → returns correct `NotificationRecord[]` objects
- String interpolation: `{from.email}` and `{subject}` replaced correctly
- Missing interpolation values: `{subject}` on email with no subject → fallback to `"(no subject)"` or equivalent
- Active filter: inactive/suspended users excluded from results
- `tenantId` passed as string → still matches (ObjectId cast works)
- Empty recipients: returns empty array (no crash)
- No sender (pipeline case): `senderId: null` and `senderDisplay: null` set explicitly
- specificUsers recipient type works (for comments parity)
- `deduplicationKey` included in returned objects when provided
- `getUserDisplay` called in parallel (mock timing or call order assertion)

### Phase 1 Verification
```bash
cd packages/server-helpers && npx vitest run src/__tests__/buildNotifications.test.ts
```
All tests pass. No other test files break: `npx vitest run`.

---

## Phase 2: Refactor `sendNotification` hook to use `buildNotifications` + regression tests ✅ COMPLETED

**Goal**: Replace inline logic with the new helper — zero behavior change.

### Step 2.1 — Refactor the `sendNotification` hook to use the new helper

**File**: `packages/server-helpers/addValuesFromConfig.ts` (L787-892)

Replace the inline notification logic with a call to `buildNotifications`. The hook pushes the returned objects to `dbOperations` as before. This is a pure refactor — behavior is identical.

**Also**: Replace the dynamic import (`await import("./notificationHelpers")`) with a static import at the top of the file — the dynamic import is no longer needed once the function is properly extracted.

### Step 2.2 — Write regression tests

**File**: `packages/server-helpers/src/__tests__/sendNotificationHook.test.ts`

- Call `runConfigActions` with a `sendNotification` config entry
- Assert `dbOperations` contains correct notification inserts
- Assert recipient resolution uses active filter
- Assert string interpolation in title/message
- Test with `user` context (has sender) and without (no sender → `senderId: null`)

### Phase 2 Verification
```bash
cd packages/server-helpers && npx vitest run
```
All existing tests pass + new regression tests pass. The refactor is behavior-identical.

---

## Phase 3: Fix `emailIngestWorker` + add `sendNotification` to `incomingEmails` config + tests ✅ COMPLETED

**Implementation note (deviation from original plan):** Phase 2 migrated the
notification path to a BullMQ queue. In the new architecture, `runConfigActions`
sees `type: "sendNotification"` and pushes it to the `sideEffects` array
without touching `cb` / `transactionCb` / `broadcastCb`. `executeSideEffects`
then enqueues a `SEND_NOTIFICATION` job via `QueueManager.addJob` directly.
The worker therefore does NOT need the callback fix Step 3.1 described — the
existing call (`runConfigActions` + `executeSideEffects`) already routes the
hook correctly.

Phase 3 in current architecture is a one-line config addition:
- `apps/base-app/src/data/config/incomingEmails.ts` — added the
  `sendNotification` block to `afterNew` (after the existing `AI_CLASSIFY`
  scheduleJob). Recipients: roles `["owner", "admin"]`. Message:
  `"New email from {from.email}: {subject}"`. `linkTo`: `incomingEmails/_id`.

No worker changes, no test changes — the existing 19 emailIngestWorker tests
still pass. Sender resolves to system (`null`) because the worker doesn't pass
a `user` context to `executeSideEffects`, which is the correct behavior for an
automated background ingest.

**Known cosmetic issue:** if an email has no subject, the interpolated message
ends with a trailing colon (`"New email from x@y.com: "`). The
`buildNotifications` helper uses an empty-string fallback for unresolved
template vars, not `"(no subject)"`. Phase 4's pipeline path supplies the
fallback explicitly via `itemValues`; doing the same here would require either
normalizing the email document before insert or adding a default-value feature
to the hook. Left as-is for v1.


**Goal**: Incoming emails now produce notifications.

### Step 3.1 — Fix `emailIngestWorker` to pass all required callbacks to `runConfigActions`

**File**: `packages/email-integrations/src/workers/emailIngestWorker.ts` (L170-175)

**Critical fix**: The current call to `runConfigActions` does not pass `cb`, `transactionCb`, or `broadcastCb`. Without all three, `sendNotification` hooks silently skip (missing `cb` triggers a `console.warn`) and notification `dbOperations` entries are dropped (missing `transactionCb` means the batch insert path is unreachable).

```typescript
const hookResult = await runConfigActions({
    config: afterNewHooks,
    values: inserted,
    getCb: getDataFromDb as (args: any) => Promise<any>,
    cb: addItemToDb,           // write callback for single operations
    transactionCb: addItemToDb, // batch insert path for dbOperations
    broadcastCb: secureBroadcast, // real-time push after notification insert
    models,
});
```

### Step 3.2 — Add `sendNotification` to `incomingEmails.afterNew` config

**File**: `apps/base-app/src/data/config/incomingEmails.ts`

Add to the existing `afterNew` array (after the `scheduleJob` for `AI_CLASSIFY`):

```typescript
{
    type: "sendNotification",
    recipients: {
        type: "roles",
        roles: ["owner", "admin"],
    },
    notification: {
        title: "New Email Received",
        message: "New email from {from.email}: {subject}",
        type: "info",
        priority: "normal",
        linkTo: {
            category: "incomingEmails",
            itemId: "_id",
        },
    },
}
```

**Note**: For industries where `admin` role does not exist (e.g., gyms), the roles query simply returns no users for that role — only `owner` matches. This is correct behavior (no error, no crash), but means gym tenants with no active owners will produce zero notifications silently.

**Note**: If `subject` is missing from the email document, `interpolateString` will leave `{subject}` as a literal in the message or replace with empty string. The `buildNotifications` helper should apply a `"(no subject)"` fallback when a template variable resolves to `undefined` or empty string.

### Step 3.3 — Update existing worker tests

**File**: `packages/email-integrations/src/__tests__/emailIngestWorker.test.ts`

- Add test case: when `afterNewHooks` includes `sendNotification`, `runConfigActions` receives `cb`, `transactionCb`, and `broadcastCb`
- Assert all three callbacks are passed (the fix)
- Assert hook result's `dbOperations` contains notification entries

### Phase 3 Verification
```bash
cd packages/email-integrations && npx vitest run src/__tests__/emailIngestWorker.test.ts
```
New test passes. Existing ingest tests still pass.

**Manual verification**: Trigger email ingestion → check `notifications` collection for records targeting active owners/admins only.

---

## Phase 4: Pipeline "AI Draft Ready" notification + tests ✅ COMPLETED

**Implementation note (deviation from original plan):** Phase 2 migrated the
notification path to a BullMQ-based queue (`NOTIFICATION_QUEUE` +
`processNotificationJob`) that already calls `buildNotifications` internally.
Phase 4 therefore enqueues a `SEND_NOTIFICATION` job from `runValidation`
instead of calling `buildNotifications` + `addItemToDb` + `secureBroadcast`
inline. This preserves the plan's intent (reuse of the shared helper from
both config and pipeline paths) while staying consistent with the queue-based
architecture, avoids adding `@moix197/server-helpers` as a dependency of
`@moix197/ai-email`, and routes dedup/broadcast through a single code path.

Changes:
- `notificationWorker.ts` — added `deduplicationKey` to `NotificationJobData`,
  piped it into `buildNotifications`, and silently skipped duplicate-key
  (11000) errors so the unique index acts as the idempotency guarantee.
- `pipelineOrchestrator.ts` — after the draft reaches `"ready"`, `loadEmail`
  is called to supply interpolation context (`subject` with `"(no subject)"`
  fallback, `title` fallback) and `QueueManager.addJob("notifications",
  "SEND_NOTIFICATION", payload, { jobId: "ai_draft_ready_notify_<draftId>" })`
  is invoked with `deduplicationKey: "aiDraft:ready:<draftId>"`. Wrapped in
  try/catch — fire-and-forget, never blocks the pipeline.
- `pipelineOrchestrator.test.ts` — six new tests in the `runValidation`
  describe block cover happy path, `(no subject)` fallback, system sender
  (no senderId), missing email skip, queue-failure swallowed, and idempotency
  (already-ready drafts do not re-enqueue).


**Goal**: When an AI draft reaches `"ready"`, owners/admins get notified.

### Step 4.1 — Call `buildNotifications` in the pipeline orchestrator

**File**: `packages/ai-email/src/pipeline/pipelineOrchestrator.ts`

In `runValidation()`, after the draft reaches `"ready"` status (L538-545), add notification logic. **Important**: `runValidation` is only reached for auto-draft intents that fully complete generation — skipped/classified-back paths never reach it, so notifications correctly fire only on the happy path.

```typescript
// Notify tenant owners/admins that a draft is ready
try {
    // Reuse existing loadEmail helper instead of inline fetch
    const email = await loadEmail(incomingEmailId, tenantId, {
        getDataFromDb: deps.getDataFromDb,
        models: deps.models,
    });

    if (!email) {
        console.warn("[runValidation] Email not found for notification, skipping:", incomingEmailId);
    }

    const deduplicationKey = `aiDraft:ready:${draftId}`;

    const notifications = await buildNotifications({
        recipients: { type: "roles", roles: ["owner", "admin"] },
        notification: {
            title: "AI Draft Ready",
            message: "AI draft ready for: {subject}",
            type: "info",
            priority: "normal",
            linkTo: { category: "incomingEmails", itemId: "incomingEmailId" },
        },
        itemValues: {
            tenantId: new Types.ObjectId(tenantId),
            incomingEmailId,
            draftId,
            subject: email?.subject || "(no subject)",
            title: email?.subject || "Email Draft",
        },
        deduplicationKey,
        models: deps.models,
    });

    if (notifications.length > 0) {
        // Collect recipientIds for batch broadcast
        const recipientIds: string[] = [];

        const results = await Promise.allSettled(
            notifications.map(async (n) => {
                const inserted = await deps.addItemToDb({
                    category: "notifications",
                    data: n,
                    models: deps.models,
                });
                recipientIds.push(n.recipientId);
                return inserted;
            })
        );

        // Log any individual failures without blocking
        results.forEach((r, i) => {
            if (r.status === "rejected") {
                // Duplicate key on deduplicationKey index = already sent, not an error
                if (r.reason?.code === 11000) return;
                console.error(
                    `[runValidation] Failed to insert notification for recipient ${notifications[i].recipientId}:`,
                    r.reason
                );
            }
        });

        // Batch broadcast to all recipients at once using secureBroadcast
        if (recipientIds.length > 0) {
            await secureBroadcast({
                event: "category:itemCreated",
                category: "notifications",
                tenantId,
                targetUserTenantIds: recipientIds,
            });
        }
    }
} catch (err) {
    // Fire-and-forget — notification failure must not block the pipeline
    console.error("[runValidation] Failed to send draft-ready notifications:", err);
}
```

**Key implementation details:**
- **Reuses `loadEmail`** from the orchestrator instead of inlining a separate `getDataFromDb` call
- **`deduplicationKey`**: `aiDraft:ready:${draftId}` — if stall recovery re-enters `runValidation`, the duplicate insert hits the unique index and is silently skipped (MongoDB error code 11000)
- **`Promise.allSettled`** instead of `Promise.all` — partial failures are logged individually, successful inserts still broadcast
- **`secureBroadcast`** with `targetUserTenantIds` (plural) — single batch broadcast instead of per-recipient loop. Uses the same pattern as the config-driven path (sends only event metadata, client refetches via API with security layers)
- **`senderId: null`** and **`senderDisplay: null`** set explicitly by `buildNotifications` when no sender is provided — distinguishes system notifications from bugs
- Wraps in try/catch — fire-and-forget, matches existing pattern at L882-888 of `addValuesFromConfig.ts`

### Step 4.2 — Update existing pipeline tests

**File**: `packages/ai-email/src/__tests__/pipelineOrchestrator.test.ts`

Add test cases in the `runValidation` describe block:
- When draft reaches "ready" → `addItemToDb` called with `category: "notifications"`
- Notification message contains email subject (or "(no subject)" fallback)
- `secureBroadcast` called with `targetUserTenantIds` array matching all recipient IDs
- Notification failure does not throw (fire-and-forget)
- `buildNotifications` receives correct `tenantId` as ObjectId
- Duplicate notification (same `deduplicationKey`) → 11000 error silently ignored
- Partial failure: one recipient insert fails, others still broadcast

### Phase 4 Verification
```bash
cd packages/ai-email && npx vitest run src/__tests__/pipelineOrchestrator.test.ts
```
New tests pass. Existing pipeline tests still pass.

**Manual verification**: Process email through full AI pipeline to "ready" → check `notifications` collection.

---

## Phase 5: Build + full regression

**Goal**: Everything compiles and all tests pass across the monorepo.

### Verification
```bash
npx turbo build
npx vitest run --reporter=verbose   # from each modified package
```

### Manual end-to-end checklist
- [ ] Existing notifications still work (comments mentions, interests, membership)
- [ ] New email → notification for active owners/admins only
- [ ] AI draft ready → notification for active owners/admins only
- [ ] Inactive admin does NOT receive notifications
- [ ] Pipeline notification has null sender (UI renders gracefully — shows "System" or similar)
- [ ] `emailIngestWorker` no longer logs `console.warn` about missing `cb`
- [ ] Duplicate guard: Kill pipeline worker mid-notification-insert → on retry, deduplicationKey prevents duplicate notifications (11000 error silently skipped)
- [ ] Gym tenant with only owner role → only owner gets notifications, no errors for missing admin role
- [ ] Email with no subject → notification message shows "(no subject)" fallback
- [ ] Notification insert succeeds but realtime server is down → notification exists in DB, visible on next page load

---

## Phase 6: Documentation updates ✅ COMPLETED

**Goal**: Bring the affected package READMEs in sync with the notification
changes from Phases 1–4. Required by the CLAUDE.md rule: "after executing a
plan, update the relevant README with documentation covering general
functionality and an API / Available Methods & Components section listing the
public interface."

### Step 6.1 — Update `packages/server-helpers/README.md`

Reflect the Phase 1–2 changes. The existing README already mentions
notifications but predates the `buildNotifications` extraction, the queue
migration, and the active-filter/dedup fixes.

Updates needed:
- **`notificationHelpers.ts` section**: add `buildNotifications(args)` to the
  method table with a one-line description of its role as the shared
  recipient-resolve + interpolate + build pipeline used by both the config
  hook and the AI pipeline. Remove or mark deprecated the
  `resolveNotificationRecipients(...)` wrapper entry — Phase 1 removed it.
- **`recipientHelpers.ts` section**: note that `resolveRecipients` for
  `type: "roles"` now filters by `status: "active"` and casts `tenantId` to
  `ObjectId` (relevant for anyone depending on the helper to return every
  tenant member).
- **`src/workers/notificationWorker.ts` section**: document the new
  `deduplicationKey` field on `NotificationJobData` and the sparse unique
  compound index `(recipientId, deduplicationKey)` it pairs with. Note that
  duplicate-key errors (code 11000) are silently skipped — this is the
  idempotency contract callers rely on.
- **`addValuesFromConfig.ts` section**: keep the existing `sendNotification`
  hook description but add a cross-reference note that the hook is now
  deferred through the queue and processed by `processNotificationJob`, so
  the hook itself does not touch `cb` / `transactionCb` / `broadcastCb`.
- **Notifications model**: briefly mention the new sparse unique compound
  index in the models section (if the README has one) so future contributors
  know why `deduplicationKey` is indexed.

### Step 6.2 — Update `packages/ai-email/README.md`

The AI pipeline README currently has no mention of the draft-ready
notification added in Phase 4. Add:

- A short "Notifications" subsection under the pipeline overview explaining
  that `runValidation` enqueues a `SEND_NOTIFICATION` job on the
  `notifications` queue when a draft reaches `"ready"`.
- Recipients: active `owner` / `admin` roles. Sender: system (`null`).
- Idempotency: `deduplicationKey = aiDraft:ready:<draftId>` — stall recovery
  re-entering `runValidation` does not double-notify.
- Failure mode: fire-and-forget. A queue failure logs an error but does not
  block the pipeline or change the draft status.
- Cross-reference to `packages/server-helpers` for the shared
  `buildNotifications` / `processNotificationJob` implementation.

### Step 6.3 — Sanity sweep

- `grep -rn "resolveNotificationRecipients" packages/` — must return zero
  matches (Phase 1 removed the deprecated wrapper).
- `grep -rn "buildNotifications" packages/server-helpers/README.md
  packages/ai-email/README.md` — must return at least one match per file so
  the shared helper is discoverable from both packages' docs.
- Skim `packages/email-integrations/README.md` for any stale claims about
  notifications being config-driven only — if any exist, add a one-line note
  that `incomingEmails.afterNew` now includes a `sendNotification` hook.
- Skip the root `README.md` — it's architectural and does not document
  package-level APIs.

### Phase 6 Verification

- Both READMEs now name `buildNotifications` as a public export
- Neither README references the removed `resolveNotificationRecipients`
  wrapper
- The AI pipeline README lists draft-ready notifications under its pipeline
  flow documentation
- No test or code changes — documentation-only phase

---

## Known Limitations (Conscious Trade-offs)

### Notification Flooding
High email volume (e.g., 200 overnight emails × 3 admins = 600 notifications) has no batching or digest mechanism. Additionally, 600 `secureBroadcast` calls in a burst can cause thundering herd at the client (each triggers a refetch). This is acceptable for v1 — most tenants receive moderate volume. **Future improvement**: Add a time-window deduplication (e.g., max 1 "new email" notification per 10 minutes, with a count of how many emails arrived), and consider a debounced "new notifications available" event instead of per-notification broadcasts.

### Real-Time Push: Config Path vs Pipeline Path
- **Phase 3 (config-driven via `incomingEmails.afterNew`)**: Real-time broadcast works automatically. The transaction executor in `addValuesFromConfig.ts` (L1153-1186) calls `broadcastCb` for every inserted record after commit. Since `notifications` config has `scopeField: "recipientId"`, each notification is routed via `secureBroadcast` directly to the recipient's WebSocket connection. No extra work needed.
- **Phase 4 (pipeline direct insert via `deps.addItemToDb`)**: Does NOT get automatic broadcast — it bypasses the transaction executor. Uses `secureBroadcast` with `targetUserTenantIds` (batch) after inserts.

### Pipeline Notifications Have No Sender
Pipeline-generated notifications have `senderId: null` / `senderDisplay: null` (explicitly set, not `undefined`). The UI should handle missing sender gracefully (show "System" or similar). The explicit null distinguishes system-generated from buggy notifications.

### Notification Delivery Is Best-Effort
Both the config hook path and the pipeline path use fire-and-forget for notifications. If the notification insert fails after the main operation (email ingested, draft marked ready), the main operation is already committed. There is no retry mechanism for failed notification inserts. Notifications that are inserted but fail to broadcast are persisted and visible on next page load — no data loss, but degraded real-time UX.

---

## Files to Modify

| Phase | File | Change |
|---|---|---|
| 1 | `packages/server-helpers/notificationHelpers.ts` | Add `buildNotifications` helper (returns `NotificationRecord[]`), remove deprecated wrapper |
| 1 | `packages/server-helpers/recipientHelpers.ts` | Add `status: "active"` filter + `ObjectId` cast to roles query |
| 1 | Notifications model/config | Add sparse unique index on `(recipientId, deduplicationKey)` |
| 1 | `packages/server-helpers/src/__tests__/buildNotifications.test.ts` | New unit test file |
| 2 | `packages/server-helpers/addValuesFromConfig.ts` | Refactor `sendNotification` hook to use `buildNotifications`, static import |
| 2 | `packages/server-helpers/src/__tests__/sendNotificationHook.test.ts` | New regression test file |
| 3 | `packages/email-integrations/src/workers/emailIngestWorker.ts` | Pass `cb`, `transactionCb`, AND `broadcastCb` to `runConfigActions` |
| 3 | `apps/base-app/src/data/config/incomingEmails.ts` | Add `sendNotification` hook to `afterNew` |
| 3 | `packages/email-integrations/src/__tests__/emailIngestWorker.test.ts` | Add callback test cases |
| 4 | `packages/ai-email/src/pipeline/pipelineOrchestrator.ts` | Call `buildNotifications` + `Promise.allSettled` insert + `secureBroadcast` batch in `runValidation()` |
| 4 | `packages/ai-email/src/__tests__/pipelineOrchestrator.test.ts` | Add notification + idempotency + partial failure test cases |

## Files to Reference (read-only)

| File | Why |
|---|---|
| `packages/server-helpers/recipientHelpers.ts` | `resolveRecipients`, `getUserDisplay` — reused by helper |
| `apps/base-app/src/data/config/comments.ts` | Reference `sendNotification` hook shape |
| `apps/base-app/src/data/config/interests.ts` | Reference roles-based notification + `triggerFields`/`condition` pattern |
| `packages/helpers/src/types/statusTypes.ts` | Verify `"active"` status value for recipient filtering |
| `packages/ai-email/src/pipeline/pipelineOrchestrator.ts` | Existing `loadEmail` helper to reuse in Phase 4 |

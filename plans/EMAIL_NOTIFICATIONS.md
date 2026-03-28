# Plan: Add Notifications for Incoming Emails & AI Draft Ready

## Context

Email integrations and AI draft generation are working, but no in-app notifications are dispatched when:
1. A new email arrives (incoming email ingested)
2. An AI draft finishes generation and is ready for review

Users have no way to know these events happened without manually checking.

---

## Key Findings

- **Incoming emails**: Created via `addItemToDb` in `emailIngestWorker.ts`. **afterNew config hooks fire** — adding a `sendNotification` to the config works, BUT the worker does not pass `cb` to `runConfigActions`, so the `sendNotification` hook would silently skip (the hook checks `if (!cb || !models)` and warns/continues). **Fix required in worker.**
- **AI drafts → "ready"**: Set by `updateDraftStatusAndLog()` in `pipelineOrchestrator.ts` via `updateItemFromDb` which does **NOT** trigger afterUpdate config hooks. Notification must be dispatched from the pipeline code.
- **Existing notification infrastructure**: `sendNotification` hook logic lives inline in `addValuesFromConfig.ts` (L787-892). It uses `resolveNotificationRecipients` (deprecated wrapper) + `getUserDisplay` from `recipientHelpers.ts`, interpolates strings, builds notification objects, and pushes to `dbOperations`.
- **Problem**: The notification-building logic is embedded in the hook executor — not reusable from outside config hooks.
- **Recipient resolution gap**: `resolveRecipients` for `type: "roles"` queries `UserTenantModel.find({ tenantId, role: { $in: roles } })` with **no status filter** — returns inactive/suspended/invited users too.
- **No real-time push**: Neither the ingest worker nor the pipeline broadcasts to WebSocket after inserting notifications. Users only see them on page refresh.

---

## Approach: Extract a Reusable Helper

Extract the core "build + insert notifications" logic from the `sendNotification` hook into a standalone function in `@moix197/server-helpers`. Both the config hook and the pipeline can then use it.

### Step 1 — Create `buildNotifications` helper in `notificationHelpers.ts`

**File**: `packages/server-helpers/notificationHelpers.ts`

Add a new exported function that:
1. Resolves recipients via `resolveRecipients` directly (replace deprecated `resolveNotificationRecipients` wrapper)
2. **Filters out non-active recipients** — add `status: "active"` to the roles query, or filter after resolution
3. Gets display info for each recipient via `getUserDisplay`
4. Builds notification data objects (title, message, type, priority, relatedItem)
5. Returns the built objects — callers decide how to persist (dbOperations batch or direct insert)

```typescript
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
    sender?: { id?: any; display?: { name?: string; email?: string } };
    models: any;
    getCb?: (args: any) => Promise<any>;  // needed for member/relation resolution
}
```

- `itemValues` is used for string interpolation (`{from.email}`, `{subject}`) and to resolve `linkTo.itemId`
- `sender` is optional — pipeline notifications are system-generated (no user sender)
- `getCb` is optional — needed for `"members"` and `"relatedMembers"` recipient types, not for `"roles"`
- Returns the array of notification data objects (or empty array on failure)
- **Remove the deprecated `resolveNotificationRecipients` wrapper** — use `resolveRecipients` directly and clean up the indirection

### Step 2 — Refactor the `sendNotification` hook to use the new helper

**File**: `packages/server-helpers/addValuesFromConfig.ts` (L787-892)

Replace the inline notification logic with a call to `buildNotifications`. The hook pushes the returned objects to `dbOperations` as before. This is a pure refactor — behavior is identical.

**Also**: Replace the dynamic import (`await import("./notificationHelpers")`) with a static import at the top of the file — the dynamic import is no longer needed once the function is properly extracted.

### Step 3 — Fix `emailIngestWorker` to pass `cb` to `runConfigActions`

**File**: `packages/email-integrations/src/workers/emailIngestWorker.ts` (L170-175)

**Critical fix**: The current call to `runConfigActions` does not pass `cb` (the write callback). Without it, `sendNotification` hooks silently skip with a `console.warn`. Add `cb: addItemToDb` to the call:

```typescript
const hookResult = await runConfigActions({
    config: afterNewHooks,
    values: inserted,
    getCb: getDataFromDb as (args: any) => Promise<any>,
    cb: addItemToDb,  // <-- REQUIRED for sendNotification hooks
    models,
});
```

### Step 4 — Add `sendNotification` to `incomingEmails.afterNew` config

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

### Step 5 — Call `buildNotifications` in the pipeline orchestrator

**File**: `packages/ai-email/src/pipeline/pipelineOrchestrator.ts`

In `runValidation()`, after the draft reaches `"ready"` status (L538-545), add notification logic. **Important**: `runValidation` is only reached for auto-draft intents that fully complete generation — skipped/classified-back paths never reach it, so notifications correctly fire only on the happy path.

```typescript
// Notify tenant owners/admins that a draft is ready
try {
    // Load the incoming email to get subject for notification context
    const email = await deps.getDataFromDb({
        category: "incomingEmails",
        query: { _id: incomingEmailId },
        models,
    });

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
            tenantId: new ObjectId(tenantId),  // ensure ObjectId, not string
            incomingEmailId,
            draftId,
            subject: email?.subject || "Unknown",
            title: email?.subject || "Email Draft",  // for relatedItem.itemTitle fallback
        },
        models: deps.models,
    });

    // Batch insert to avoid partial delivery on retry
    if (notifications.length > 0) {
        await Promise.all(
            notifications.map(n =>
                deps.addItemToDb({ category: "notifications", data: n, models: deps.models })
            )
        );
    }
} catch (err) {
    // Fire-and-forget — notification failure must not block the pipeline
    console.error("[runValidation] Failed to send draft-ready notifications:", err);
}
```

**Key changes from original plan:**
- Loads the email to get `subject` for interpolation and `itemTitle`
- Casts `tenantId` to `ObjectId` to avoid string/ObjectId mismatch in Mongoose queries
- Uses `Promise.all` instead of sequential loop — if any insert fails, all fail together (avoids partial delivery)
- Wraps in try/catch — fire-and-forget, matches existing pattern at L882-888 of `addValuesFromConfig.ts`

### Step 6 — Fix `resolveRecipients` to filter active users only

**File**: `packages/server-helpers/recipientHelpers.ts` (~L107)

Add a status filter to the `"roles"` recipient type query:

```typescript
// Before:
await UserTenantModel.find({ tenantId, role: { $in: roles } })

// After:
await UserTenantModel.find({ tenantId, role: { $in: roles }, status: "active" })
```

**Note**: Verify that the `status` field name and `"active"` value match what's in `statusTypes.ts` before implementing.

---

## Known Limitations (Conscious Trade-offs)

### Notification Flooding
High email volume (e.g., 200 overnight emails × 3 admins = 600 notifications) has no batching or digest mechanism. This is acceptable for v1 — most tenants receive moderate volume. **Future improvement**: Add a time-window deduplication (e.g., max 1 "new email" notification per 10 minutes, with a count of how many emails arrived).

### No Real-Time Push (v1)
Notifications are inserted to DB only. Connected users won't see them until page refresh or next poll. The ingest worker already calls `secureBroadcast` for email inserts (L161-166), so the pattern exists. **Future improvement**: Add `secureBroadcast` call after notification insertion in both paths.

### Pipeline Notifications Have No Sender
Pipeline-generated notifications will have `senderId: null` / `senderDisplay: null`. Verify the notifications model allows null on these fields. The UI should handle missing sender gracefully (show "System" or similar).

---

## Files to Modify

| # | File | Change |
|---|---|---|
| 1 | `packages/server-helpers/notificationHelpers.ts` | Add `buildNotifications` helper, remove deprecated wrapper |
| 2 | `packages/server-helpers/addValuesFromConfig.ts` | Refactor `sendNotification` hook to use `buildNotifications`, static import |
| 3 | `packages/server-helpers/recipientHelpers.ts` | Add `status: "active"` filter to roles query |
| 4 | `packages/email-integrations/src/workers/emailIngestWorker.ts` | Pass `cb: addItemToDb` to `runConfigActions` |
| 5 | `apps/base-app/src/data/config/incomingEmails.ts` | Add `sendNotification` hook to `afterNew` |
| 6 | `packages/ai-email/src/pipeline/pipelineOrchestrator.ts` | Call `buildNotifications` + batch insert in `runValidation()` |

## Files to Reference (read-only)

| File | Why |
|---|---|
| `packages/server-helpers/recipientHelpers.ts` | `resolveRecipients`, `getUserDisplay` — reused by helper |
| `apps/base-app/src/data/config/comments.ts` | Reference `sendNotification` hook shape |
| `apps/base-app/src/data/config/interests.ts` | Reference roles-based notification + `triggerFields`/`condition` pattern |
| `packages/helpers/src/types/statusTypes.ts` | Verify `"active"` status value for recipient filtering |

---

## Verification

1. **Build**: `npx turbo build` — verify no compilation errors
2. **Existing notifications still work**: The refactored `sendNotification` hook must produce identical `dbOperations` entries as before (comments mentions, interest notifications, membership notifications)
3. **New email notification**: Trigger email ingestion → verify notification record in `notifications` collection for **active** owner/admin userTenants only
4. **AI draft ready notification**: Process email through AI pipeline to "ready" → verify notification record created with correct `subject` in message and `relatedItem.itemTitle`
5. **No sender for pipeline notifications**: Pipeline-generated notifications should have `null`/`undefined` sender — verify the model accepts this and the UI renders gracefully
6. **Inactive users excluded**: Create an inactive admin userTenant → verify they do NOT receive notifications
7. **Retry safety**: Kill the pipeline worker mid-notification-insert → verify on retry that either all notifications are re-created or the guard prevents duplicate runs cleanly
8. **`cb` fix verification**: Confirm `emailIngestWorker` now passes `cb` → `sendNotification` hooks no longer silently skip

# @moix197/server-helpers

Backend-only utilities for the config-driven platform. This package contains server-side helpers that depend on MongoDB, `@moix197/db`, `@moix197/mailer`, and BullMQ.

**Never import this package in client-side code.**

## API / Available Methods & Components

### `addValuesFromConfig.ts` — Config-Driven Lifecycle Engine

The core engine that powers all lifecycle hooks (`beforeNew`, `afterNew`, `beforeUpdate`, `afterUpdate`, `afterDelete`). Configs declare hooks as arrays of typed objects; this module executes them.

#### Exported Functions

| Function | Purpose |
|---|---|
| `runConfigActions(options)` | Main entry point. Executes an array of hook configs against a set of values. Supports atomic transactions via optional `session` parameter. Returns `{ resultValues, sideEffects }`. |
| `buildValuesFromConfig(ruleConfig, workingValues, user?, getCb?, models?, session?)` | Resolves a single `addValue` hook config: merges `staticValues`, `userValues`, `insertedItemValues`, `fromDbValues`, and `modifiedValues` into the working document. |
| `runFieldListHooks(options)` | Runs hooks defined inside `fieldList` / `arrayList` sections (e.g., `beforeUpdate` on individual array entries like deliverable versions). |
| `executeSideEffects(sideEffects, broadcastCb)` | Fires deferred side-effects (emails, broadcasts, notifications, scheduled jobs) after the transaction commits. |
| `interpolateString(template, values)` | Replaces `{fieldName}` placeholders in a string with values from an object. Used for dynamic titles, email bodies, etc. |

#### Hook Types

Each hook in a config array has a `type` field that determines its behavior:

**`addValue`** — Set values on the document from static literals, user context, DB lookups, or computed rules.
```typescript
{
    type: "addValue",
    staticValues: { status: "pending" },
    userValues: { createdBy: "userTenant._id", tenantId: "userTenant.tenantId._id" },
    fromDbValues: [{
        name: "projects",
        dynamicData: [{ key: "_id", value: "scopeId" }],
        valuesToUse: [{ key: "projectTitle", value: "title" }],
    }],
    modifiedValues: [{ name: "sentAt", rule: "now" }],
}
```

**`newItem`** — Create a single related item in another category.
```typescript
{
    type: "newItem",
    category: "relationships",
    triggerAfterHooks: true,  // Enable recursive hook execution on the new item
    modelKey: "tasks",        // Optional: use a different model than the category name
    staticValues: { rel: "child_of", "from.kind": "tasks" },
    insertedItemValues: { "from.id": "_id", "to.id": "scopeId" },
    userValues: { tenantId: "userTenant.tenantId" },
}
```

**`newItemsFromArray`** — Iterate an array from a source document, create one item per entry (or N per entry via `repeatByField`).
```typescript
{
    type: "newItemsFromArray",
    category: "shoot_sessions",
    modelKey: "shoot_sessions",
    triggerAfterHooks: true,
    sourceFromDb: {
        name: "plans",
        dynamicData: [{ key: "_id", value: "planId" }],
        arrayField: "includedSessions",
    },
    staticValues: { scope: "projects" },
    insertedItemValues: { scopeId: "scopeId", tenantId: "tenantId" },
    arrayEntryValues: { label: "label", kind: "kind" },
    repeatByField: "quantity",  // Optional: create N copies per entry
}
```
When `triggerAfterHooks: true`, the created items' own `afterNew` hooks fire recursively (e.g., shoot session creates a filming task). The entire tree runs atomically via session threading.

**`updateItem`** — Update a related item matching a filter.
```typescript
{
    type: "updateItem",
    category: "projects",
    itemId: "_id",                    // Direct ID match, OR
    filter: { _id: "linkedTaskId" },  // Filter-based match
    insertedItemValues: { dataId: "weddingsId" },
    staticValues: { dataModel: "Wedding" },
}
```

**`preventDuplicateCreate`** — Idempotency guard that checks for existing records before insert. Place in `beforeNew`.
```typescript
{
    type: "preventDuplicateCreate",
    category: "applied_plans",
    matchFields: {
        planId: "planId",     // DB field: value path in resultValues
        scopeId: "scopeId",
    },
    errorMessage: "A plan has already been applied to this project",
}
```

**`validateStatusTransition`** — Enforce valid status transitions. Place in `beforeUpdate`.
```typescript
{
    type: "validateStatusTransition",
    triggerFields: ["status"],
    category: "applied_deliverables",
    field: "status",
    lookupFilter: { _id: "_id" },
    allowedTransitions: {
        draft: ["in_progress"],
        in_progress: ["sent", "draft"],
        sent: ["approved", "revision"],
    },
    errorMessage: "This status transition is not allowed.",
}
```

**`atomicVersionCreate`** — Increment a version counter and push a new version entry to an array. Used for deliverable versioning.
```typescript
{
    type: "atomicVersionCreate",
    triggerFields: ["status"],
    condition: { path: "status", equals: "revision" },
    category: "applied_deliverables",
    modelKey: "applied_deliverables",
    maxVersions: 20,
}
```

**`scheduleJob`** — Enqueue a background job via BullMQ.
```typescript
{
    type: "scheduleJob",
    queue: "notifications",
    jobName: "sendReminder",
    delay: 86400000,
    data: { itemId: "_id", category: "tasks" },
}
```

**`sendEmail`** — Send an email via the mailer queue.

**`sendNotification`** — Create an in-app notification for specified recipients.

**`broadcastRefetch`** — Emit a WebSocket event to trigger client-side data refresh.

**`deleteItem`** — Delete items matching a filter (used in `afterDelete` hooks).

**`validateItemsLimit`** — Enforce a maximum count of items in a category.

**`ensureSingleDefault`** — Ensure only one item in a category has a "default" flag.

**`customActionNewItem`** — Create items from custom UI actions (e.g., "Show Interest" button).

#### Condition Checks

Any hook can include a `condition` to conditionally skip execution:
```typescript
{
    type: "newItem",
    condition: { path: "meta.shootSessionId", exists: true },  // Only run if field exists
    // ...
}
{
    type: "atomicVersionCreate",
    condition: { path: "status", equals: "revision" },  // Only run if field matches value
    // ...
}
```

#### Atomic Transaction Threading

`runConfigActions` accepts an optional `session` parameter. When provided:
- All DB inserts and updates use the same MongoDB session/transaction
- Recursive hooks (via `triggerAfterHooks`) inherit the session automatically
- Side-effects (emails, broadcasts, notifications) are deferred and only fire after the transaction commits
- If any operation fails at any depth, the entire chain rolls back

Routes create the session, start a transaction, and commit/abort at the boundary. The `executeSideEffects` function is called after successful commit.

---

### `relationshipHelpers.ts` — Relationship Queries

| Function | Purpose |
|---|---|
| `getRelationships({ tenantId, entityKind, entityId, direction?, relType?, targetKind?, models })` | Query relationships for an entity. `direction`: `"from"`, `"to"`, or `"both"`. |
| `getRelatedItems({ tenantId, entityKind, entityId, relType?, targetKind?, targetModel?, models })` | Get the actual related documents (resolves relationship → target item). |
| `getRelatedItemsGrouped({ tenantId, entityKind, entityId, models })` | Get related items grouped by relationship type. |
| `relationshipExists({ tenantId, fromKind, fromId, toKind, toId, relType?, models })` | Check if a specific relationship exists. |

---

### `recipientHelpers.ts` — Recipient Resolution

| Function | Purpose |
|---|---|
| `resolveRecipients(config, context)` | Resolve notification/email recipients from config. Supports types: `"roles"`, `"relatedMembers"`, `"members"`, `"specific"`. |
| `getUserDisplay(userTenantId, models)` | Get display name/email for a userTenant. |
| `getUserEmail(userTenantId, models)` | Get email address for a userTenant. |

---

### `notificationHelpers.ts` — Notification Creation

| Function | Purpose |
|---|---|
| `resolveNotificationRecipients(recipientsConfig, context)` | Resolve who should receive a notification based on config rules. |

---

### `src/routeHelpers.ts` — Route Utilities

| Function | Purpose |
|---|---|
| `resolveTenantId(userTenant)` | Extract `tenantId` from a userTenant (handles both populated and unpopulated). |
| `buildUserContext(userTenant)` | Build a standard user context object for hook execution. |
| `broadcastItemEvent(opts)` | Emit a WebSocket event for real-time UI updates. |

---

### `src/shootSessionHelpers.ts` — Shoot Session Computations

| Function | Purpose |
|---|---|
| `computeShootSessionAggregates(stops)` | Pure function. Computes `startAt` (earliest), `endAt` (latest), and `totalHours` (sum) from an array of stops. |

---

### `src/workers/notificationWorker.ts` — Notification Background Worker

| Export | Purpose |
|---|---|
| `processNotificationJob(job, config)` | Process a single notification job from the BullMQ queue. |
| `initializeNotificationWorker(config)` | Start the notification worker with Redis connection and models. |
| `NOTIFICATION_QUEUE` | Queue name constant: `"notifications"`. |

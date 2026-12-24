# @moix197/server-helpers

Backend-only utilities for the config-driven platform. This package contains server-side helpers that depend on MongoDB, `@moix197/db`, `@moix197/mailer`, and BullMQ.

**Never import this package in client-side code.**

## API / Available Methods & Components

### `addValuesFromConfig.ts` — Config-Driven Lifecycle Engine

The core engine that powers all lifecycle hooks (`beforeNew`, `afterNew`, `beforeUpdate`, `afterUpdate`, `afterDelete`). Configs declare hooks as arrays of typed objects; this module executes them.

#### Exported Functions

| Function | Purpose |
|---|---|
| `runConfigActions(options)` | Main entry point. Executes an array of hook configs against a set of values. Supports atomic transactions via optional `session` parameter. Returns `{ resultValues, sideEffects }` (`RunConfigActionsResult`). Options: `RunConfigActionsOptions<TModels>` (`config: readonly HookAction[]`, `getCb: HookReadInput` (a `HookRead`, or a db read typed for its own query shape, checked bivariantly), `cb?: HookWrite<TModels>`, `user?: HookUserContext`). Untyped config lists are narrowed first with the exported `isHookActionEntry(entry): entry is HookAction` (the same test the engine uses to skip non-actions). Dispatch is a `switch (action.type)`; unknown types are skipped (compile-time `never` check only). |
| `buildValuesFromConfig(ruleConfig, workingValues, user?, getCb?, models?, session?)` | Resolves a single `addValue` hook config: merges `staticValues`, `userValues`, `insertedItemValues`, `fromDbValues`, and `modifiedValues` into the working document. |
| `runFieldListHooks(options)` | Runs hooks defined inside `fieldList` / `arrayList` sections (e.g., `beforeUpdate` on individual array entries like document versions). |
| `executeSideEffects(sideEffects: readonly HookSideEffect[], { itemData, changedFields?, user?, models?, broadcastCb? })` | Fires deferred side-effects (emails, broadcasts, notifications, scheduled jobs) after the transaction commits. |
| `interpolateString(template, values)` | Replaces `{fieldName}` placeholders in a string with values from an object. Used for dynamic titles, email bodies, etc. |

#### Engine types (`src/hookEngineTypes.ts`)

Hook configs are typed by `@moix197/helpers` (`HookAction`, `HookActionOfType<"x">`). The engine's own types:

| Type | Description |
|---|---|
| `HookModelRegistry` | `Readonly<Record<string, unknown>>`: the model registry, passed through to callbacks; models the engine calls are narrowed at use. |
| `HookUserTenant` / `HookUserContext` | The acting membership and the `buildUserContext` output (token claims + `userTenant`). |
| `HookWrite<TModels>` / `HookWriteArgs` | `cb`: one insert (`HookInsertArgs`) or hook update (`HookUpdateWriteArgs`, `isUpdate: true`). |
| `HookTransactionWrite` | `transactionCb` (`addItemsWithTransaction`). |
| `HookBroadcast` | `broadcastCb` for items created/updated by hooks. |
| `HookConfigLookup` | `getConfigByCategoryCb` for recursive `afterNew` hooks. |
| `HookSideEffect` | Union of collected post-commit side effects (`sendEmail`, `sendNotification`, `disconnectRealtimeUser`, `broadcastRefetch`, `broadcast`, `broadcastUpdate`, `scheduleJob`). |
| `HookRead` / `HookReadArgs` (`src/tenantPinnedRead.ts`) | The lookup callback (`category`, `data`, `models?`, `modelKey?`, `skipNotFound?`, `session?`). |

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
`modifiedValues` rules (`slug`, `dateToYearMonthString`, `appendText`, `futureDate` with `params: { days }` (default 7, calendar days), `now`, `tokenHash`, `userId`, `systemTenantId` / `systemDefaultPlanId`: the system tenant / default plan id from `getSystemTenantId()` / `getSystemDefaultPlanId()` (`@moix197/db/server`; explicit env wins, else the id resolved by the first-boot bootstrap)) run per hook run; `name` may be a dot path (`meta.trial.startDate`; objects on the path are copied, so `staticValues` literals are never mutated). The hook output holds the whole top-level object (`meta: { trial: { ... } }`), so written as an update it replaces that object's sibling keys: in an update hook, name only fields whose whole object the hook owns. Use `now` / `futureDate` for timestamps: a `new Date()` in `staticValues` is evaluated once at module load. `fromDbValues` / `sourceFromDb` lookups never query with a `dynamicData` value that is undefined / null / "" / [] (`src/lookupFilter.ts`; the driver would send `null`, which matches any document lacking the field): a `fromDbValues` lookup throws before querying unless `skipNotFound` is set (then it is skipped); `newItemsFromArray` and notification enrichment skip. Unknown rules and keys are ignored by the engine; `apps/base-app/src/__tests__/configHookRules.test.ts` rejects them in every registered config.

**`validateMembershipChange`** — Membership (`userTenants`) guard; throws to abort. What it refuses is a `ForbiddenError` (403, in the person's language); a missing role setup stays a plain `Error` (500). Use `operation: "update"` in `forms.update.beforeUpdate` and `operation: "delete"` in the top-level `beforeDelete` array. Enforces: caller may only manage members ranked at or below their own role and only assign roles at or below it (ranks = `rank` on each role in the industry role registry, read via `getAuthConfig()`; unknown/unranked callers and requested roles fail closed; a member whose role is unranked can only be managed by an `owner` that is the top-ranked role); no changing your own role or status; the last active `owner` of a tenant cannot be demoted, deactivated or deleted. When the hook gets the route's transaction `session` (`/api/update` beforeUpdate, `/api/delete` via `runBeforeDeleteHooks({ ..., session })`), the last-owner check runs `lockOtherActiveOwners()`: it touches every other active owner in that session, so two concurrent demotions write a common document and MongoDB aborts one (WriteConflict) instead of leaving no owner. Pure logic lives in `src/membershipGuard.ts` (`assertMembershipChangeAllowed`, `getRoleRank`, `runMembershipChangeGuard`).
```typescript
{ type: "validateMembershipChange", operation: "update" }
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
    category: "visits",
    modelKey: "visits",
    triggerAfterHooks: true,
    sourceFromDb: {
        name: "plans",
        dynamicData: [{ key: "_id", value: "planId" }],
        arrayField: "includedVisits",
    },
    staticValues: { scope: "orders" },
    insertedItemValues: { scopeId: "scopeId", tenantId: "tenantId" },
    arrayEntryValues: { title: "title" },
    repeatByField: "times",  // Optional: create N copies per entry
}
```
When `triggerAfterHooks: true`, the created items' own `afterNew` hooks fire recursively (e.g., a visit creates a task). The entire tree runs atomically via session threading.

**`updateItem`** — Update a related item matching a filter. Its values are plain fields: a database operator (`$push`, `$inc`) is refused and the save fails.
```typescript
{
    type: "updateItem",
    category: "projects",
    itemId: "_id",                    // Direct ID match, OR
    filter: { _id: "linkedTaskId" },  // Filter-based match
    insertedItemValues: { dataId: "visitsId" },
    staticValues: { dataModel: "Visit" },
}
```
`insertedItemValues` values ending in `Id` (`visitsId`) are `<category>Id` references to an item inserted earlier in the same hook run, resolved on both the transactional and the sequential path; an unresolvable one throws (a placeholder is never written). The sequential path (one operation, or no `transactionCb`) keeps each insert's `modelKey`.

**`preventDuplicateCreate`** — Idempotency guard that checks for existing records before insert. Place in `beforeNew`. String `matchFields` values are paths (`user.` / `userTenant.` on the user context, others on the item); non-strings are literals. Every match field is required: an absent or empty value rejects the create (it never falls back to the path string).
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

**`validateStatusTransition`** — Enforce valid status transitions. Place in `beforeUpdate`. `lookupFilter` string values are item paths, else literals (`kind: "one_time"`); default lookup `{ _id }` (a missing `_id` throws). Fails closed: no stored document throws, naming the lookup keys that were not in the item.
```typescript
{
    type: "validateStatusTransition",
    triggerFields: ["status"],
    category: "documents",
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

**`rateLimit`** — Cap how often one identity can trigger a transition (durable fixed window via `@moix197/rate-limit`: Redis, else the registered Mongo store, so it holds across serverless instances; loaded lazily; `src/rateLimitHook.ts`). Throws `RateLimitError` (429) when exceeded; throws if `keyFrom` doesn't resolve on the user context or the counter store is unavailable (fail closed). Place in `beforeUpdate`/`beforeNew` with a `condition`.
```typescript
{
    type: "rateLimit",
    triggerFields: ["status"],
    condition: { path: "status", equals: "regenerating" },
    keyFrom: "userTenant._id",      // path on the hook's user context
    prefix: "ai-draft-regenerate",  // bucket namespace
    limit: 10,
    windowMs: 60 * 60 * 1000,
}
```

**`atomicVersionCreate`** — Increment a version counter and push a new version entry to an array. Used for document versioning.
```typescript
{
    type: "atomicVersionCreate",
    triggerFields: ["status"],
    condition: { path: "status", equals: "revision" },
    category: "documents",
    modelKey: "documents",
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

**`sendEmail`** — Send an email via the mailer queue. For links, `{BASE_URL}` (`getSiteUrl()`, `@moix197/helpers/src/siteUrl`) and `{tenantSlug}` are filled in; the page is the category's key in its industry: `{BASE_URL}/dashboard/{tenantSlug}/tasks/{_id}`.

**`sendNotification`** — Create in-app notifications for specified recipients. The hook is collected during `runConfigActions` and deferred as a post-commit side effect; `executeSideEffects` enqueues a `SEND_NOTIFICATION` job onto the `notifications` BullMQ queue, where `processNotificationJob` resolves recipients, builds records via `buildNotifications`, and inserts them. See the `notificationWorker` section below for the idempotency contract via `deduplicationKey`.

**`broadcastRefetch`** — Post-commit `scope:refetch` WebSocket event that makes clients clear and refetch a category. Items with a `scope` and an ObjectId `userTenantId` (memberships) target only that member's sockets (`category = scope`, room `user:<userTenantId>`); otherwise the hook's `category` is refetched tenant-wide. The payload carries no item data. With neither, it is skipped with a warning.

**`deleteItem`** — Delete items matching a filter (used in `afterDelete` hooks).

**`disconnectRealtimeUser`** — Post-commit side effect that drops live Socket.io connections through `disconnectRealtimeUser` (`@moix197/helpers`, realtime server `POST /disconnect`). `by: "userId"` drops every socket of the user, `by: "userTenantId"` the sockets of one membership, `by: "tenantId"` every socket of a tenant; the id is read from the committed item at `field` (default `_id`). Combine with `triggerFields`. Used by `users` (`forms.update.afterUpdate` on `role`, `afterDelete`), `userTenants` (`afterUpdate` on `role`/`status`, `afterDelete`) and `tenants` (`afterDelete`, `by: "tenantId"`). No-op when realtime is disabled.
```typescript
{ type: "disconnectRealtimeUser", by: "userTenantId", field: "_id", triggerFields: ["role", "status"] }
```

**`validateItemsLimit`** — Throw when `maxItems` (default 5) items of `category` (required: the counted model, never read from item values) already match `scopeFields` (item values, else the user context). The count is always pinned to the caller's server tenant; a missing tenant, scope value or model throws. `filterPresets`: 5 per member per target category.
```typescript
{ type: "validateItemsLimit", category: "filterPresets", maxItems: 5, scopeFields: ["userTenantId", "tenantId", "category"] }
```

**`ensureSingleDefault`** — When `isDefault: true` is saved, unset `isDefault` on the other items of the same scope (`src/ensureSingleDefault.ts`). Requires `category` (or `modelKey`) naming the model; `scopeFields` resolve from the item values, then the user context. Always pinned to the caller's server tenant (`userTenant.tenantId`); throws on a missing model, tenant or scope value and on write errors. Note: `/api/update` runs only `forms.update.beforeUpdate` (the config type has no top-level `beforeUpdate`), and its payload carries only the changed fields: `filterPresets` first reads the stored preset's scope with an `addValue` `fromDbValues` lookup.

**`customActionNewItem`** — Create items from custom UI actions (e.g., "Show Interest" button).

#### Condition Checks

Any hook can include a `condition` to conditionally skip execution:
```typescript
{
    type: "newItem",
    condition: { path: "meta.visitId", exists: true },  // Only run if field exists
    // ...
}
{
    type: "atomicVersionCreate",
    condition: { path: "status", equals: "revision" },  // Only run if field matches value
    // ...
}
```
Evaluated by `isHookConditionMet` (`@moix197/helpers`): the path is read from the item, then (when absent there) from the user context; `exists` treats undefined / null / "" / [] as empty. `handleEmailHook` (`@moix197/mailer`) re-checks `sendEmail` conditions with the same function.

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
| `getRelatedItems({ tenantId, entityKind, entityId, relType?, targetKind?, targetModel?, models })` | Get the actual related documents of the workspace (resolves relationship → target item). |
| `getRelatedItemsGrouped({ tenantId, entityKind, entityId, models })` | Get the workspace's related items grouped by relationship type. |
| `relationshipExists({ tenantId, fromKind, fromId, toKind, toId, relType?, models })` | Check if a specific relationship exists. |

---

### `recipientHelpers.ts` — Recipient Resolution

| Function | Purpose |
|---|---|
| `resolveRecipients(config: RecipientsConfig, itemValues, user: unknown, models: HookModelRegistry \| null \| undefined, getDataFromDb?: HookRead)` | Resolve notification/email recipients from config (`RecipientsConfig` = `HookRecipients` from `@moix197/helpers`); returns the recipients' `IdLike` ids. Supports types: `"roles"`, `"relatedMembers"`, `"members"`, `"specific"`, `"self"`. |
| `getUserDisplay(userTenantId, models)` | Get display name/email for a userTenant. Returns `{}` on miss — never throws. |
| `getUserEmail(userTenantId, models)` | Get email address for a userTenant. |

**`"roles"` filter semantics**: the query filters by `status: "active"` and casts `tenantId` to `ObjectId` before hitting `userTenants`. Inactive / suspended / invited members are excluded, and passing `tenantId` as a string (the common worker/pipeline shape) does not silently return zero matches.

---

### `notificationHelpers.ts` — Notification Building

The shared "build notification records" pipeline. Both the `sendNotification` config hook (via `processNotificationJob`) and the AI pipeline (`runValidation` in `@moix197/ai-email`) call this helper — it is the single source of truth for recipient resolution + display lookup + string interpolation + record shape.

| Export | Purpose |
|---|---|
| `buildNotifications(args)` | Resolve recipients via `resolveRecipients`, fetch each recipient's display in parallel via `getUserDisplay`, interpolate `title` / `message` / `linkTo.category` against `itemValues`, and return a typed `NotificationRecord[]`. Pure w.r.t. persistence — callers decide whether to insert via `addItemToDb`, push to `dbOperations`, or enqueue. |
| `NotificationRecord` | Typed shape of a built notification (tenantId, recipientId, recipientDisplay, senderId, senderDisplay, title, message, type, priority, relatedItem, deduplicationKey?, read, createdAt). |
| `BuildNotificationsArgs` | Input interface: `{ recipients, notification, itemValues, sender?, deduplicationKey?, models, getDataFromDb? }`. |
| `NotificationConfig` | Notification template shape: `{ title, message, type?, priority?, linkTo: { category, itemId } }`. |

**Key behaviors:**
- **System vs user senders**: when `sender` is omitted, `senderId` and `senderDisplay` are explicitly set to `null` (not `undefined`). This distinguishes system-generated notifications (pipeline / background jobs) from buggy missing values — UIs should handle the null case gracefully (e.g., render "System").
- **Interpolation fallback**: unresolved `{placeholder}` values are replaced with empty strings, not left literal. Callers that need a hard fallback (e.g., `"(no subject)"`) should pre-populate `itemValues` before calling.
- **Parallel display fetch**: `getUserDisplay` is called via `Promise.all` across all recipients — avoids N sequential DB round-trips for large recipient sets.
- **`deduplicationKey`**: when provided, it is attached to every built record. Pair with the partial unique compound index `(recipientId, deduplicationKey)` on the `notifications` collection for idempotency (see the notification worker section below).

---

### `src/documentReferenceHelpers.ts` — Document Reference Lifecycle

Manages the link between a filesystem doc and a parent document's `documentReferences` map. The helper is the single place that decides whether a file delete must clear a reference on a parent — keeping the delete route thin.

#### Exported Types

| Type | Description |
|---|---|
| `FileDoc` | Shape the helper accepts: `_id`, `tenantId`, `path`, `rootName?`, `documentRef?`, plus any other fields. |
| `FileMetadata` | Upload metadata written onto the parent: `{ name, url, mimeType, size, uploadedAt, uploadedBy }`. |
| `DetachDeps` | DI container for `detachDocumentReference`: `{ getDataFromDb, updateItemFromDb }`. Pass from `@moix197/db/server` in the route. |
| `AttachDeps` | DI container for `attachDocumentReference`: `{ updateItemFromDb, validateValuesFromDataModelAndReturnOnlyValidOnes, configs }`. |
| `DetachResult` | `{ detached: boolean; reason: DetachReason }`. The delete route treats all non-throw returns as success — never aborts on `detached: false`. |
| `AttachResult` | `{ attached: true } \| { attached: false; reason: AttachReason }`. |
| `DetachReason` | See table below. |
| `AttachReason` | `"parent-not-found" \| "update-failed" \| "validation-failed"`. |

**`DetachReason` values:**

| Reason | `detached` | Meaning |
|---|---|---|
| `"no-reference"` | `false` | File has no link to a parent; nothing to do. |
| `"not-found-on-parent"` | `false` | Parent doc not found, or its `documentReferences[refKey].fileId` points to a different file. Delete proceeds. |
| `"tenant-mismatch"` | `false` | Parent's `tenantId` doesn't match the file's — security check failed. Delete proceeds; event is logged. |
| `"id-mismatch"` | `false` | (fast-path only) Parent's reference points to a different file. |
| `"update-failed"` | `false` | `updateItemFromDb` threw or returned `matchedCount === 0`. Delete proceeds. |
| `"legacy-fallback"` | `true` | Legacy file (no `documentRef`) — heuristic fired, parent queried, `documentReferences.<refKey>` successfully unset. |
| `"documentRef"` | `true` | File had `documentRef` back-reference; parent updated via O(1) fast-path (no parent collection query). |

#### Exported Functions

| Function | Signature | Purpose |
|---|---|---|
| `attachDocumentReference` | `(fileId, parentCollection, parentId, refKey, fileMetadata, tenantId, models, deps: AttachDeps) => Promise<AttachResult>` | Called by the upload route. Writes file metadata onto the parent's `documentReferences.<refKey>` and stores the back-reference on the filesystem doc. Rolls back the parent write if the filesystem doc write fails. Never throws. |
| `detachDocumentReference` | `(file: FileDoc, models: BasicModels, deps?: DetachDeps) => Promise<DetachResult>` | Called by the delete route. Clears the parent reference if one exists. Fast-path for files with `documentRef`; legacy-fallback for older files. Never throws. |

**`attachDocumentReference` call-site example (upload route):**
```typescript
import { updateItemFromDb } from "@moix197/db/server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { basicConfigs as configs } from "@/data/config/configs";
import { attachDocumentReference } from "@moix197/server-helpers";

const attachResult = await attachDocumentReference(
    uploadedFile._id.toString(),
    imageCategory,
    parentFolderId,
    subFolder,
    { name, url, mimeType, size, uploadedAt: new Date(), uploadedBy: userTenant._id.toString() },
    tenantId,
    basicModels,
    { updateItemFromDb, validateValuesFromDataModelAndReturnOnlyValidOnes, configs },
);
if (!attachResult.attached) {
    // rollback: delete filesystem doc + Supabase file
}
```

**`detachDocumentReference` call-site example (delete route):**
```typescript
import { getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import { detachDocumentReference } from "@moix197/server-helpers";

const detachResult = await detachDocumentReference(file, basicModels, {
    getDataFromDb,
    updateItemFromDb,
});
if (!detachResult.detached && detachResult.reason !== "no-reference") {
    console.warn("[fileSystem/delete] detachDocumentReference:", detachResult);
}
// Proceed with physical delete regardless of detachResult.
```

**`detachDocumentReference` behavior:**

Fast-path (file has `documentRef`):
1. Queries parent by `{ _id: parentId, tenantId }` (defense-in-depth even though `documentRef` was written with the same tenantId).
2. Verifies `parent.documentReferences[refKey].fileId === file._id` — returns `id-mismatch` if stale.
3. Issues idempotent `$unset { documentReferences.<refKey>: "" }` via `customUpdateField`.
4. Inspects `matchedCount` (NOT `modifiedCount`) — `matchedCount > 0` is success.
5. Returns `{ detached: true, reason: "documentRef" }`.

Legacy-fallback (file has no `documentRef`, heuristic fires: `rootName === pathParts[2]`):
1. Queries parent by `{ _id: parentId, tenantId }`.
2. Verifies `parent.tenantId` matches (logged if mismatch).
3. Verifies `parent.documentReferences[refKey].fileId === file._id`.
4. Issues idempotent `$unset`.
5. Returns `{ detached: true, reason: "legacy-fallback" }`.

No heuristic: returns `{ detached: false, reason: "no-reference" }` with no DB calls.

---

### `src/createLifecycle.ts` — Create Lifecycle Helpers

Extracted from `apps/base-app/src/app/api/create/route.ts`. These five functions are the reusable building blocks of the single-item and bulk-item create flows. App-level dependencies (configs, models, DB connection, validation, RBAC guard) are injected via a `CreateLifecycleDeps` object so the package remains free of `@/` path aliases.

#### `CreateLifecycleDeps<TConfig>` (injected dependency interface)

`TConfig extends CreateLifecycleConfig` is the app's category config type; `resolveContext` hands `cfgForCat` / `activeTenantConfigs` back typed as `TConfig`. `CreateLifecycleConfig` is the slice the lifecycle reads (`CategoryAccessConfig` & `requiresActiveTenant`, `beforeNew` / `afterNew`, `data.model` / `data.scopeField`, `forms.create.values` / field-list sections).

| Field | Type | Source in app |
|---|---|---|
| `getConfigByCategory` | `(industry) => CreateLifecycleConfigs<TConfig>` | `@/data/config/configs` |
| `basicModels` | `Models` (`@moix197/db/server`) | `@/data/models/models` |
| `connectToDatabase` | `() => Promise<mongoose.Connection>` | `@moix197/db/server` |
| `validateValues` | `(args) => validatedValues` | `validateValuesFromDataModelAndReturnOnlyValidOnes` from `@moix197/validation` |
| `allowedFieldsForAction` | `(cfg, action, roles, ctx) => Set<string>` | `@moix197/web_auth/src/server/guard` |

#### Exported Functions

| Function | Purpose |
|---|---|
| `resolveContext(body, userToken, userTenant, deps)` | Applies RBAC field filtering, strips disallowed fields via `allowedFieldsForAction`, runs `validateValues`, executes `beforeNew` field-list hooks, and resolves `webhookTenantId`. A category with `forms.create: []` (invoices: no manual creation) is rejected with a plain `Error` (`Category "x" has no create form ...`). Returns `{ activeTenantConfigs, cfgForCat, validatedValues, tenantId, webhookTenantId }`. |
| `readCreateFormValues(cfgForCat, category)` | `forms.create.values` (or `[]`); throws the same plain `Error` as `resolveContext` for the `forms.create: []` quirk. Used by `/api/bulkCreate` to read the create form. |
| `buildHookBroadcastCallback(activeTenantConfigs, webhookTenantId)` | Returns a callback passed to `runConfigActions` for broadcasting realtime events triggered by lifecycle hook side-effects (e.g. `newItem` hooks). Uses `broadcastRealtimeEvent` when `scopeField` is set, `secureBroadcast` otherwise. |
| `buildOperationCallback(routeSession?, tenantId?)` | Returns the `cb` passed to `runConfigActions`. Dispatches to `addItemToDb` (insert) or `updateItemFromHook` (update, pinned to `tenantId`) based on `args.isUpdate`. Accepts an optional MongoDB session for transaction threading. |
| `runCreateLifecycle(params)` | Runs the full create lifecycle: `beforeNew` hooks → pre-generate `ObjectId` → `afterNew` hooks (with main insert via `addItemsWithTransaction`) → `commitTransaction` → `executeSideEffects`. Returns the inserted document. Aborts transaction and rethrows on any error; a write conflict with another transaction is run again (up to 8 attempts, with growing random pauses). `deps.beforeWrite({ category, values, session })` (optional) runs first in the transaction: writing to a shared record there lets only one create through at a time. |

#### `assertValidItemsArray(items)`

Validates that `items` is an array of plain objects within the allowed size limit. Throws with a descriptive message on any structural violation. Used by the `/api/bulkCreate` route to reject malformed payloads before any DB work begins.

```ts
export function assertValidItemsArray(
    items: unknown,
): asserts items is Record<string, unknown>[];
```

| Violation | Error message |
|---|---|
| Not an array | `"'items' must be an array"` |
| Empty array | `"'items' must contain at least one item"` |
| Length > 100 | `"'items' exceeds the maximum of 100 items per request"` |
| Any element is `null`, non-object, or an array | `"'items[N]' must be a plain object"` |

#### `RunCreateLifecycleParams`

```typescript
{
  body: CreateRequestBodyBase;   // { category, data, activeTenant? }
  userToken: unknown;            // verified session token
  userTenant: UserTenantContext | null | undefined;
  cfgForCat: TConfig | undefined; // from activeTenantConfigs[body.category]
  validatedValues: Record<string, unknown>; // from resolveContext or caller
  tenantId: { tenantId?: string }; // { tenantId } or {}
  broadcastCallback: HookBroadcast; // from buildHookBroadcastCallback
  deps: CreateLifecycleDeps<TConfig>;
}
// runCreateLifecycle returns Promise<DataRecord> (the afterNew run's resultValues: the inserted document).
```

#### Usage example (single-item create route)

```typescript
import {
  resolveContext,
  buildHookBroadcastCallback,
  runCreateLifecycle,
  type CreateLifecycleDeps,
} from "@moix197/server-helpers";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { basicModels } from "@/data/models/models";
import { connectToDatabase } from "@moix197/db/server";
import { getConfigByCategory } from "@/data/config/configs";

const deps: CreateLifecycleDeps = {
  getConfigByCategory,
  basicModels,
  connectToDatabase,
  validateValues: validateValuesFromDataModelAndReturnOnlyValidOnes,
  allowedFieldsForAction,
};

const { activeTenantConfigs, cfgForCat, validatedValues, tenantId, webhookTenantId } =
  await resolveContext(body, userToken, userTenant, deps);

const broadcastCallback = buildHookBroadcastCallback(activeTenantConfigs, webhookTenantId);

const insertedItem = await runCreateLifecycle({
  body, userToken, userTenant, cfgForCat, validatedValues, tenantId, broadcastCallback, deps,
});
```

#### `/api/bulkCreate` endpoint (app-level consumer)

The bulk-create API route in `apps/base-app/src/app/api/bulkCreate/route.ts` reuses the same create-lifecycle pipeline as the single-item `/api/create` route. It accepts a JSON body with `{ category, items, activeTenant? }` and processes each item sequentially through `resolveContext` + `runCreateLifecycle`. Key behaviors:

- Calls `assertValidItemsArray(body.items)` before any DB work
- Rejects categories that do not set `allowCreateInBulk: true` in their config
- Applies the same RBAC field filtering and validation as single-item create
- Uses continue-on-error semantics: a per-item failure does not abort the batch
- Returns `{ results: BulkCreateResult[], succeeded: number, failed: number }`
- Guarded categories (`tenants`, `users`, `userTenants`) are blocked via `assertTenantActive`

---

### `src/routeHelpers.ts` — Route Utilities

| Function | Purpose |
|---|---|
| `getMembershipTenantId(userTenant)` | Tenant id string from the membership returned by `requireUserWithRole` (populated or not); throws when it is not an ObjectId string. Prefer it over a client-sent `activeTenant` for DB filters. |
| `resolveTenantId(userTenant)` | Extract `tenantId` from a userTenant (handles both populated and unpopulated). |
| `buildUserContext(userTenant)` | Build a standard user context object for hook execution. |
| `findTenantItem({ category, id, tenantId, userId?, models, modelKey?, getDataFromDb })` | Reads one item with `buildTenantItemFilter` through the injected `getDataFromDb`; returns the row or `null`. |
| `broadcastItemEvent(opts)` | Emit a WebSocket event for real-time UI updates. Runs after commit, so it never throws (failures logged via `runPostCommit`). |
| `buildTenantItemFilter({ category, id, tenantId, userId })` | `{ _id, tenantId }` for a single-item read/write; `tenants`/`users` must be the caller's own. |
| `buildScopedItemFilter({ category, id, cfgForCat, userTenant, userToken })` | `buildTenantItemFilter` (membership tenant) AND `buildDataScopeFilter` (category data scope). Synchronous building block of `buildReadableItemFilter`. Throws when a scoped category has no `userTenant._id`. |
| `buildReadableItemFilter({ category, id, cfgForCat, userTenant, userToken, models, visibility? })` | Filter for every write by id: `buildScopedItemFilter` AND the caller's read visibility (`buildCallerVisibility`), so a caller can update/delete only an item a getData read would return; an unreadable item looks missing (404, no existence oracle). Used by `/api/update`, `/api/bulkUpdate`, `/api/delete`, `/api/pdf/extract-and-update` and the item-folder check of `/api/upload` / `/api/fileSystem/createFolder`. Hook writes (`updateItemFromHook`) act with server authority and do not use it. |
| `buildCallerVisibility({ category, cfgForCat, userTenant, userToken, models })` | `{ filter }`: the visibility constraint getDataFromDb applies to this caller's reads of the category (`buildReadVisibilityFilter` from `@moix197/db/server`: visibility rules + memberships, or parent membership for `data.scope: "related"`). `filter: null` for categories without visibility and for global-visibility roles (no query). Depends only on caller + category, so `/api/bulkUpdate` builds it once for all ids. Fails closed: throws when the builder throws or the membership has no `_id`. |
| `withCallerVisibility(itemFilter, visibility)` | ANDs `visibility.filter` into `itemFilter.$and` (no-op for `null`). |
| `resolveHookFilter(hookFilter, item)` | Resolves a config hook filter against an item: strings naming a field become its value, other strings stay literals. Returns `null` (fail closed) when an id key (`_id`, `id`, `*Id`) is unresolved, any resolved or literal value is not a scalar/ObjectId (arrays would act as `$in`; objects as operators or sub-doc matches), or nothing references the item. Adds no tenant. |
| `collectParentReferences({ cfgForCat, values, configs, currentItem?, strict? })` / `assertParentReferencesReadable({...ctx})` | `src/parentReferenceAccess.ts`. Parent refs a create/update writes: `scope`+`scopeId` when either is written (the other half falls back to `currentItem`, so changing only `scope` re-checks the stored `scopeId`) and fields used as another item's `_id`/`itemId` by `updateItem` hooks in `afterNew`, `forms.update.afterUpdate`, `afterPdfExtraction` (dotted paths read nested or dot-notation values). Each must be readable by the caller: `{ _id, tenantId: membership tenant }` + the parent's data scope + visibility (same rules as getData), else throws `Parent item not found`. Checked twice: early (create `resolveContext`, `/api/update` resolveContext; skips an unresolvable scope) and with `strict: true` on the final values after `beforeNew` / `beforeUpdate` enrichment, right before the write: there a `scopeId` whose `scope` is missing or not a config key (and that no hook targets) throws `Invalid reference in "scopeId"`. `getDataFromDb` is injected. |
| `assertParentReferenceReadable(ref, ctx)` | `src/parentReferenceAccess.ts`. Single-reference form of `assertParentReferencesReadable`: throws `Invalid reference in "<field>"` for an unknown category or non-ObjectId id, `Parent item not found` when the caller cannot read it. |
| `buildTenantPinnedRead(read, tenantId)` | `src/tenantPinnedRead.ts`. Wraps the hook engine's `getCb` (`checkIfItemExistsOnDb`) so every read of a tenant-scoped model ANDs the server tenant into the filter (wins over any `tenantId` from values); models without a `tenantId` path are read unchanged. Used by create (`buildHookRead`; bootstrap categories stay unpinned), the notification worker's `fromDbValues` enrichment (pinned to the job's `itemData.tenantId` when it is a valid ObjectId string, else `userContext.tenantId`; a job with `fromDbValues` and neither throws), the email-integrations ingest worker's `afterNew` hooks (integration tenant), `/api/update` + `/api/bulkUpdate` (beforeUpdate, field-list hooks, afterUpdate, triggerParentHooks), `/api/delete` beforeDelete, PDF `afterPdfExtraction`, `generateWorkspaceInvite`. Covers `fromDbValues` (single and `arrayField`), `preventDuplicateCreate`, `validateStatusTransition`, `newItemsFromArray` and membership guards. |
| `buildCascadeDeleteFilter(hookFilter, item, tenantId)` | `resolveHookFilter` + `tenantId`, for afterDelete `deleteItem` cascades; `null` = skip. |
| `buildHookWriteFilter({ filter, category, model, tenantId })` | Write filter for a hook `updateItem`: the hook's full resolved filter, plus the server `tenantId` (wins over any filter value). Throws on an empty filter or an `undefined`/`null` value, a `system.*` category, a model without a `tenantId` path (unless allowlisted in `NON_TENANT_HOOK_TARGETS`, empty), or a tenant-scoped model without a tenant. `updateItemFromHook` warns (category + tenant only) when the update matched no document. |
| `updateItemFromHook(args, tenantId)` | Runs one hook `updateItem` (`args` = the `runConfigActions` update cb args: `category`, `data`, `models`, `filter`, `modelKey?`, `session?`) with `buildHookWriteFilter`: by `_id` via `updateItemFromDb` (other filter keys + tenant as constraints) or, without a plain `_id`, a single-document `updateDocument` by the full filter. Used by the create, update and PDF-extraction lifecycles. `runConfigActions` throws when an `updateItem` filter can't be resolved (`resolveHookFilter` returns `null`). |
| `listValidatedChangedFields(sent, validated)` | The client-sent keys that survived validation and field-permission filtering. `/api/update` passes it as `changedFields`, so a stripped key never fires a hook `triggerFields` gate. |
| `shouldBroadcast(cfg)` | Pure predicate — returns `false` only when `cfg.broadcastOnUpdate === false`; all other inputs (absent, `true`, `undefined`) return `true`. |

#### `broadcastOnUpdate` config flag

Set `broadcastOnUpdate: false` on any category config to suppress all `category:itemCreated`, `category:itemUpdated`, and `category:itemDeleted` WebSocket broadcasts for that category.

**Default behaviour:** the flag is absent on almost all configs → broadcasts fire as normal. Only set `false` when broadcasts are actively harmful.

**When to use:** private, per-user categories where a write by the owning client should not emit a tenant-wide (or even user-scoped) realtime event. The canonical case is `userPreferences`: every box-collapse triggers a PATCH, and the resulting `category:itemChanged` echo would clear the client's cache and refetch, causing a visible box flash.

**What NOT to use it for:** shared categories where partial-field updates need to notify other connected clients (e.g., status changes on tasks or projects). The flag is a blunt per-category opt-out — it suppresses all broadcasts for every event type on that category.

**Predicate location:** `shouldBroadcast` is exported from `routeHelpers.ts` as a named export for unit testing in isolation. The guard in `broadcastItemEvent` calls it immediately after destructuring `cfgForCat`, before the `scopeField` branch — so a `false` flag produces an early return with no socket call at all.

### `src/membershipGuard.ts` — Membership Change Guard

Backs the `validateMembershipChange` hook (see above).

| Function | Purpose |
|---|---|
| `OWNER_ROLE` | `"owner"`. |
| `getRoleRank(roles, roleKey)` | `rank` of a role in an industry role registry, or `null` when unknown or unranked. |
| `assertRoleHierarchy({ caller, target, nextRole?, roles })` | Throws when the caller's rank does not cover the target member or the role being assigned. |
| `assertNotSelfRoleOrStatusChange({ caller, target, changes })` | Throws when the caller changes their own role or status. |
| `removesActiveOwner(target, changes, operation)` | True when the update/delete leaves the target no longer an active owner. |
| `assertMembershipChangeAllowed({ caller, target, changes?, operation, roles, findOtherActiveOwner })` | All checks above plus the last-owner rule (`findOtherActiveOwner` only called when an owner is removed). |
| `lockOtherActiveOwners({ tenantId, targetId, models, session })` | Touches every other active owner inside the write transaction so concurrent demotions conflict; returns the count or `null`. |
| `runMembershipChangeGuard({ operation, values, user, getCb, models, session?, getRoles? })` | Hook adapter: loads the target membership tenant-scoped, then runs `assertMembershipChangeAllowed`. |

### `src/lifecycleGuards.ts` — Pre-write Guards

| Function | Purpose |
|---|---|
| `runBeforeDeleteHooks({ cfgForCat, item, userToken, userTenant, getCb, models })` | Runs the category's top-level `beforeDelete` hooks (validation only) against the tenant-scoped item before `/api/delete` deletes it. No-op when the config has none. |
| `assertBulkUpdateAllowed(cfgForCat, category)` | Throws when the config sets `disableBulkUpdate: true`, for categories that must only be changed one item at a time (e.g. `userTenants`). |

### `src/afterDeleteHooks.ts` — Post-commit afterDelete Hooks

| Function | Purpose |
|---|---|
| `getPostCommitAfterDeleteHooks(cfgForCat)` | The category's `afterDelete` hooks except `deleteItem` (cascades run inside the delete transaction). |
| `runAfterDeleteHooks({ cfgForCat, item, userToken, userTenant, models, broadcastCb? })` | Called by `/api/delete` after commit: runs those hooks against the deleted item and executes their side effects (`broadcastRefetch`, `disconnectRealtimeUser`, ...). No-op when there are none. Never throws (`runPostCommit`). |

### `src/postCommit.ts` — Post-commit Side Effects

| Function | Purpose |
|---|---|
| `retryOnWriteConflict(run)` (`@moix197/server-helpers/src/writeConflict`) | Runs `run` again (up to 8 attempts, with growing random pauses) when MongoDB aborted its transaction because it met another one on the same record. `run` must read what it depends on itself. Used by `runCreateLifecycle`, `/api/update`, `/api/bulkUpdate` and `/api/delete`. |
| `runPostCommit(label, fn)` | Runs a side effect after the write committed; logs and swallows any failure (returns `undefined`) so the response reflects the committed write and the transaction is never aborted after commit. Used by `runAfterDeleteHooks`, `broadcastItemEvent`, `runCreateLifecycle` and `/api/update`. |

---

### `src/workers/notificationWorker.ts` — Notification Background Worker

BullMQ-based worker that processes `SEND_NOTIFICATION` jobs. The `sendNotification` config hook and the AI pipeline both enqueue jobs onto this queue — the worker is the single execution point for every notification insert in the system.

| Export | Purpose |
|---|---|
| `processNotificationJob(data, config)` | Enrich `itemData` with `fromDbValues`, resolve sender, call `buildNotifications`, and insert one `notifications` record per built recipient. Shared between the worker and the inline dev fallback (when Redis is unavailable). |
| `initializeNotificationWorker(config)` | Register the worker on `NOTIFICATION_QUEUE` via `QueueManager.registerWorker`. Call once at app startup. |
| `NotificationJobData` | Job payload type: `{ itemData, hookConfig: { recipients, notification, fromDbValues? }, userContext: { senderId?, senderDisplay?, tenantId? }, deduplicationKey? }`. |
| `NOTIFICATION_QUEUE` | Queue name constant: `"notifications"`. |

**Idempotency contract:**
- The `notifications` collection has a partial unique compound index on `(recipientId, deduplicationKey)`. It covers only records with a string key, so records without one are unaffected.
- When a job carries `deduplicationKey`, the worker passes it through to `buildNotifications`, which attaches it to every built record.
- On insert, a duplicate-key error (MongoDB code `11000`) is silently logged and skipped — this is the idempotency guarantee. Callers that re-enqueue the same logical event (stall recovery, job retry, worker crash) will not double-deliver.
- Non-11000 errors are logged per-recipient without blocking subsequent inserts.

**Cross-reference:** the `sendNotification` hook in `addValuesFromConfig.ts` is deferred as a post-commit side effect; `executeSideEffects` enqueues the `SEND_NOTIFICATION` job via `QueueManager.addJob` directly. No `cb` / `transactionCb` / `broadcastCb` are touched on the notification path — workers that only use `sendNotification` hooks do not need to pass those callbacks to `runConfigActions`.

---

### `src/resolveTenantLocaleById.ts` — Tenant Locale Resolution

Thin helper that fetches a tenant document by `tenantId` and resolves its outbound locale via `resolveTenantLanguage` from `@moix197/i18n/server`. Eliminates the repeated "fetch tenant → resolveTenantLanguage" pattern across all tenant-context email send-sites.

**Backend-only — never import in a client component.**

#### Exported Types

| Type | Description |
|---|---|
| `ResolveTenantLocaleByIdDeps<TModels>` | DI container: `{ getDataFromDb: (args: { category; data; models: TModels }) => Promise<unknown>; models: TModels }`. Pass from the route or lifecycle hook context. |

#### Exported Functions

| Function | Signature | Purpose |
|---|---|---|
| `resolveTenantLocaleById` | `(tenantId: string, deps: ResolveTenantLocaleByIdDeps) => Promise<Locale>` | Fetches the tenant doc (`category: "tenants"`, filter `{ _id: tenantId }`) and returns the resolved locale. Returns `"en"` if the tenant is not found or has no `language` set — never throws. |

#### Behavior

- Calls `getDataFromDb` with `{ category: "tenants", data: { _id: tenantId }, models }`.
- Passes the first result (or `null`) to `resolveTenantLanguage(tenant)`.
- Returns `"en" | "es"` (`Locale` type from `@moix197/i18n`).
- Falls back to `"en"` for: empty result array, `null` result, missing `language` field, unsupported locale value.

#### Call-site example

```typescript
import { resolveTenantLocaleById } from "@moix197/server-helpers";
import { getDataFromDb } from "@moix197/db/server";

// Inside a route handler or lifecycle hook:
const locale = await resolveTenantLocaleById(tenantId, { getDataFromDb, models });
// locale is "en" | "es"
const subject = translateString({ en: "You have a new invitation", es: "Tienes una nueva invitación" }, locale);
```

**Alternate — when tenant is already populated:** If the call-site already holds a populated tenant object (e.g., `userTenant.tenantId` with `.language` present), call `resolveTenantLanguage(tenant)` from `@moix197/i18n/server` directly — no DB fetch needed.

---

### `src/localizeFieldsForTenant.ts` — Tenant-Locale Field Translation

Resolves a tenant's outbound locale once, then maps over a specified set of payload fields, replacing each with its locale-resolved plain string via `translateString`. Returns a new object — never mutates the input.

**Backend-only — never import in a client component.**

#### Exported Types

| Type | Description |
|---|---|
| `ResolveTenantLocaleByIdDeps<TModels>` | Re-exported from `resolveTenantLocaleById` — DI container: `{ getDataFromDb; models }`. |

#### Exported Functions

| Function | Signature | Purpose |
|---|---|---|
| `localizeFieldsForTenant` | `<K extends string, T extends { [P in K]?: TranslatableString \| null }, TModels>(payload: T, fields: readonly K[], tenantId: string, deps: ResolveTenantLocaleByIdDeps<TModels>) => Promise<T & { [P in K]?: string }>` | Resolve locale once, translate each named field, return a new object. |

#### Behavior

- Calls `resolveTenantLocaleById(tenantId, deps)` **once** per invocation — single DB round-trip regardless of field count.
- For each key in `fields`: if `payload[field]` is `undefined`, the field is left unchanged (no throw). Otherwise it is replaced with `translateString(payload[field], locale)`.
- Plain string values pass through unchanged (backward-compatible).
- Locale-object values (`{ en: string; es: string }`) are resolved to the tenant's locale string, falling back to `"en"` if the key is missing.
- Returns `{ ...payload, ...translatedFields }` — a new object; input is never mutated.
- If `tenantId` is unresolvable (tenant not found, no `language` field), `resolveTenantLocaleById` falls back to `"en"` — notifications always send, never throw.

#### Call-site example

```typescript
import { localizeFieldsForTenant } from "@moix197/server-helpers";
import { getDataFromDb } from "@moix197/db/server";

// es-tenant: locale-object fields translated to Spanish
const localizedPayload = await localizeFieldsForTenant(
    notifConfig,
    ["title", "message"],
    tenantId,
    { getDataFromDb, models },
);
// localizedPayload.title → "Nueva tarea creada"  (if tenant locale is "es")

// en-tenant or plain-string: passthrough unchanged
const localizedPayload2 = await localizeFieldsForTenant(
    { title: "A plain English title", message: "No locale object" },
    ["title", "message"],
    tenantId,
    { getDataFromDb, models },
);
// localizedPayload2.title → "A plain English title"  (plain string, unchanged)
```

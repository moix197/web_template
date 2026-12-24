# @moix197/db

Database abstraction layer for the platform. Wraps mongoose with
tenant-scoped CRUD operations, connection management, and transaction
support. All data access in the monorepo goes through this package —
never use raw mongoose in application code.

**Server-only.** Import from `@moix197/db/server` in API routes,
workers, and scripts. The root export (`@moix197/db`) is safe for
client code but only exposes utilities (sequence IDs) and types.

**Mongoose 9 / MongoDB driver 7.9.** One copy of each in the repo (root
`overrides` pin `mongoose ^9.13.6` and `mongodb ~7.9.0`, so `bson` is shared
and `ObjectId` from `mongodb` is `instanceof mongoose.Types.ObjectId`).
`findOneAndUpdate` call sites use `returnDocument: "after"` / `"before"`
(the old `new` option is deprecated). Hooks take no `next` callback. Pipeline
updates need `{ updatePipeline: true }` per query; no helper here sends one.

---

## Export subpaths

| Subpath              | Environment   | What it contains                                      |
| -------------------- | ------------- | ----------------------------------------------------- |
| `@moix197/db`        | Client + Server | `getNextSeqId`, `resetSeqIdCounter`, `isUnconstrainedFilter`, type exports; `buildGeneratedModels` / `buildGeneratedCategorySchema` (server model registry only, see "Generated category models") |
| `@moix197/db/server` | Server only     | CRUD ops, connection, config, transactions, low-level utils |

---

## API / Available Methods & Components

### Connection management (`@moix197/db/server`)

| Export                          | Kind     | Purpose                                                                                          |
| ------------------------------- | -------- | ------------------------------------------------------------------------------------------------ |
| `connectToDatabase(uri?, dbName?)` | function | Connects mongoose to MongoDB. With no args, reads `DB_CONN_STRING` env var and `getDatabaseConfig()`. With explicit `uri` and `dbName`, uses those directly and syncs config. Singleton — subsequent calls return the existing connection. |
| `disconnectDatabase()`          | function | Gracefully disconnects mongoose. No-op if not connected. Resets the internal connection flag.     |
| `setDatabaseConfig(name)`       | function | Sets the database name used by `connectToDatabase()` when called without args.                   |
| `getDatabaseConfig()`           | function | Returns the current database name. Throws if not set.                                            |

### CRUD operations (`@moix197/db/server`)

| Export                    | Kind     | Purpose                                              |
| ------------------------- | -------- | ---------------------------------------------------- |
| `getDataFromDb`           | function | Query documents with tenant scoping and population. Optional `limit` and `skip` arguments are forwarded to the underlying `findDocuments` chain (used by URL-driven pagination via the `_limit`/`_offset` reserved tokens). Reads are capped at `DB_MAX_QUERY_LIMIT` (see below). Visibility filters fail closed: if the visibility builder throws, the read throws instead of running unfiltered. |
| `buildReadVisibilityFilter` | function | The visibility filter `getDataFromDb` ANDs into reads (`data.scope: "related"` → parent membership, else membership + visibility rules); `null` when neither applies. Throws a generic read error when the builder throws (fail closed). Exported so writes by id apply the identical decision (`buildReadableItemFilter` in `@moix197/server-helpers`). |
| `addItemToDb`             | function | Insert a document with validation.                   |
| `updateItemFromDb`        | function | Update a document by `_id`; `filterValues` (e.g. `{ tenantId }`) adds constraints but never replaces `_id`. |
| `deleteItemFromDb`        | function | Delete a document by `_id`; optional `filterValues` (e.g. `{ tenantId }`) adds constraints but never replaces `_id`. |
| `checkIfItemExistsOnDb`   | function | Check existence without fetching the full document.  |
| `getTenantsForUser`       | function | Get all tenants a user belongs to.                   |
| `findOneAndUpdateInDb`    | function | Atomic find-and-update.                              |
| `incrementItemFieldInDb`  | function | One atomic `$inc` of `field` (default `+1`) on the first doc matching `filter`; returns the updated doc or `null`. A cap in the filter (`{ _id, attempts: { $lt: max } }`) makes a race-free capped counter. Throws unless `field` is a plain dotted path (no `$`, not `_id` / `tenantId`), `amount` a safe integer and `filter` non-empty; the caller's filter is not mutated. |
| `updateManyInDb`          | function | `$set` on all docs matching a non-empty filter; tenant write guard applies. |
| `abortTransaction` (`@moix197/db/utils/abortTransaction`) | function | For the `catch` of a transaction: aborts it, and never hides the error of a commit that failed. |
| `addItemsWithTransaction` | function | Insert multiple documents in a transaction. An `update` step writes `$set` of the flattened `update`, or its optional `rawUpdate` operators as given (e.g. `{ $set: { "meta.x": {...} }, $unset: { "meta.y": "" } }`, like `updateItemFromDb`'s `customUpdateField`). |

**`getDataFromDb` pagination arguments**

| Argument | Type     | Purpose                                                                                                                                                                                              |
| -------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `limit`  | `number` | Optional. Maximum number of documents to return. A value in `1..DB_MAX_QUERY_LIMIT` is applied as-is; omitted, `0`, or larger values are clamped to `DB_MAX_QUERY_LIMIT`. |
| `skip`   | `number` | Optional. Number of documents to skip from the start of the result set. Forwarded to `findDocuments` and applied as `.skip(skip)` on the Mongoose chain only when defined and `> 0`. `0` is a no-op. |
| `unbounded` | `boolean` | Optional, default `false`. Skips the `DB_MAX_QUERY_LIMIT` cap. Only for internal callers that genuinely need every row (cron sweeps, cascades); never from request input. |

**Read cap.** `DB_MAX_QUERY_LIMIT` (env, positive integer, default `5000`) is a safety net against runaway reads, not a page size: most dashboard categories still load without pagination, so the default is set well above normal per-tenant list sizes. When the cap applies, one extra probe row is fetched; if it comes back, the result is truncated to the cap and a `console.warn` is logged once per category per process. `findDocuments` itself is not capped.

**Empty-filter guard.** Update / delete writes refuse a missing, empty, non-plain-object or otherwise match-all filter (it would hit the whole collection or an arbitrary first document) and throw `... requires a non-empty filter`. Match-all (`isUnconstrainedFilter`): any `$where` (server-side JS, may return true for every document), every key `undefined`, `$comment` (an annotation, not a constraint) or an always-truthy `$expr` literal (`true`, a non-zero number, an array, or a string that is not a `$field` path: `""`, `"yes"`, `$$` variables such as `"$$ROOT"`, an empty object `{}`, or `{ $literal: <truthy> }`), or only `$or` / `$and` / `$nor` that add no constraint, recursively: an empty array (Mongoose 8 casts `{ $or: [] }` / `{ $and: [] }` to `{}`), an `$or` with any match-all branch, an `$and` / `$nor` of only match-all branches. `{ tenantId }` alone is a constraint and passes. `assertNonEmptyFilter` reports `$where` (top level or inside `$or` / `$and` / `$nor`; no caller uses it) as `... does not accept $where filters`; `incrementItemFieldInDb` uses `assertNonEmptyFilter` too; server-helpers `hookWrites` calls `isUnconstrainedFilter` directly and refuses it with its non-empty-filter error. Applies to every `update` / `delete` step of `addItemsWithTransaction` (all steps are checked before the transaction starts, so nothing partial runs; `filter` is required in `TransactionInputOperation` for both), `updateDocument` (so `updateItemFromDb` and hook writes too), `updateManyInDb` and `findOneAndUpdateInDb`. `deleteItemFromDb` and `bulkUpdateDocuments` always filter by `_id`. `incrementItemFieldInDb` and hook writes (`@moix197/server-helpers` `hookWrites`) use the same predicate. `findOrCreateDocument` rethrows a failed save, except a duplicate-key error (E11000: a concurrent first call won the unique index), where it re-reads with the same filter and returns the winner.

**Tenant write guard.** `updateItemFromDb`, `deleteItemFromDb`, `findOneAndUpdateInDb` and `addItemsWithTransaction` update/delete operations check whether the target model's schema has a `tenantId` path. If so and the filter has no top-level `tenantId`, they `console.warn` once per operation+category outside production. Set `DB_STRICT_TENANT_WRITES=true` to throw instead (opt-in; several system and worker call sites still write by `_id` after a tenant-scoped read). `isTenantScopedModel(model)` (exported from `@moix197/db/server`) is the same schema check, for callers that need to decide whether to pin a filter to a tenant. `isDuplicateKeyError(error)` (also exported) is true for MongoDB E11000 (a unique index rejected the write), for insert-then-fall-back flows.

When neither `limit` nor `skip` is supplied, `findDocuments` appends no `.skip`; `getDataFromDb` appends `.limit(DB_MAX_QUERY_LIMIT + 1)`. Pagination is opt-in per category via `itemsTable.pageSize` in the category config (see `apps/base-app/README.md`); enabling it on an unindexed collection is slower than no pagination, so every paginated category must have a compound index on `tenantId` + the default sort field.

### Types (`@moix197/db/server`)

| Export | Purpose |
| --- | --- |
| `Models<M = DbModel>` | Model registry keyed by model name (e.g. `basicModels`). |
| `DbModel` | The mongoose model surface the helpers call (`new`, `find`, `findOne`, `findOneAndUpdate`, `updateOne`, `updateMany`, `deleteOne`, `deleteMany`, `schema.path`). Real mongoose models satisfy it structurally; `ReadModel` / `InsertModel` are the read / insert slices. |
| `Filter`, `UpdateSpec`, `SortSpec`, `PopulateSpec` | Mongo filter / update / sort / populate shapes (operators allowed). |
| `ClientSession`, `UpdateResult`, `DeleteResult` | Mongoose's driver types (re-exported). |
| `DbDocument` | `Record<string, unknown>`: a row whose shape the caller does not know. |
| `VisibilityReadModels` | `Models<ReadModel>` plus the `@moix197/helpers` `ModelRegistry` view: the registry a visibility-filtered `getDataFromDb` read needs. |
| `GetDataFromDbProps`, `CheckIfItemExistsOnDbProps` | Props of the two read helpers (see below). |
| `TenantForUser`, `TransactionInputOperation`, `TransactionStepResult` | Result / input shapes of `getTenantsForUser` and `addItemsWithTransaction`. |

Row types are declared by the caller and not validated (like mongoose's `lean<T>()`): `getDataFromDb<T>` → `T[]`, `checkIfItemExistsOnDb<T>` / `findOneAndUpdateInDb<T>` / `incrementItemFieldInDb<T>` → `T | null`, `addItemToDb<T>` → `T`, `findDocuments<T>`, `findSingleDocument<T>`, `insertDocument<T>`, `joinDocuments<T>`. Without `T`, rows are `DbDocument` (`Record<string, unknown>`): pass `T` to read fields. `models` is typed by the slice each helper calls: `getDataFromDb` takes `Models<ReadModel>`, or `VisibilityReadModels` when `visibilityContext` is set (the visibility builders also query `memberships` / `distinct`); `checkIfItemExistsOnDb` takes `Models<Pick<DbModel, "findOne">> | undefined` (an unset registry throws the same `TypeError` as before); `addItemToDb` takes `Models<InsertModel>`; `updateItemFromDb` / `updateManyInDb` take `Models<Pick<DbModel, "updateOne" | "schema">>` / `Models<Pick<DbModel, "updateMany" | "schema">>`. The app's `basicModels` satisfies all of them. Dependency-injection wrappers declare their `models` with these types (packages that depend on db) or with `@moix197/helpers`' mongoose-free `ForwardedModels` (read / insert only, for packages that cannot depend on db).

### Infra claims and counters (`@moix197/db/server`)

| Export | Kind | Purpose |
| --- | --- | --- |
| `claimRecurringJobRun({ tenantId, key, occurrence, runModel })` | function | Claims one recurring-job occurrence across serverless instances (inline queue driver). |
| `createMongoRateLimitStore({ bucketModel, tenantId, now? })` | function | Mongo-backed `RateLimitStore` for `@moix197/rate-limit` durable policies. `increment` is one atomic `findOneAndUpdate` upsert with `$inc` (expiry set on insert); a concurrent first insert that loses the race (E11000) is retried once. Other errors are thrown, never swallowed. `get` ignores expired buckets. `bucketModel` is the app's `RateLimitBucket` model (collection `ratelimitcounters`; `{ tenantId, key, count, expiresAt }`, unique `{ tenantId, key }`, TTL on `expiresAt`); `tenantId` is `SYSTEM_TENANT_ID`. |
| `RateLimitBucketModel`, `MongoRateLimitStore` | types | Structural model / store shapes (db keeps no workspace deps, so it does not import `@moix197/rate-limit`). |
| `createNotificationDigestStore({ tenantId, runModel, recipientModel, now? })` | function | Bookkeeping of the daily summary email (`NotificationDigestStore`, `@moix197/helpers/src/types/notificationDigest`). `claim(userId, period, since)` is one upsert that matches only an older period, so one caller wins a person's day, and not while an earlier day's one is being sent or if that one reaches past `since`; `claimRetry` re-claims only a `failed` one with fewer than `MAX_DIGEST_ATTEMPTS` (5) refusals, ten minutes after the last; a `pending` one is never claimed again. The run row keeps the day's cutoff and how far the scan got; a day that was cut short makes the next one start behind its last person. Models: `NotificationDigestRun` (unique `{ tenantId, period }`) and `NotificationDigestRecipient` (unique `{ tenantId, userId }`), both with a 30-day TTL; `openRun` builds their indexes first. |
| `RecurringJobRunModel` | type | Structural model shape `claimRecurringJobRun` takes as `runModel`. |
| `runPendingMigrations({ tenantId, migrations, runModel, now?, leaseMs? })` | function | Runs an ordered migration registry, each `up` at most once per database across instances. Throws on empty or duplicate ids before any DB call. Per migration: one `findOneAndUpdate` upsert claim that matches only a `failed` row or a `running` row whose lease expired (`leaseMs`, default `MIGRATION_LEASE_MS` = 5 min); on E11000 it reads the row: `completed` → next, held → stops (info log, no error) so later migrations wait. A throwing `up` sets `status: "failed"` and `error` (≤500 chars), then rethrows. Uses no queue. `runModel` is the app's `MigrationRun` model (`{ tenantId, migrationId, status, leaseUntil, completedAt?, error? }`, unique `{ tenantId, migrationId }`, no TTL); `tenantId` is the system tenant. Await `runModel.init()` first. Rules and recovery: root README "Database migrations". |
| `getMigrationsStatus({ tenantId, migrations, runModel })` | function | One read: `{ status: "ok" }` when every registry migration completed, else the first one that has not, as `{ status: "pending" \| "failed", id }`. An empty registry is `ok` without reading. |
| `Migration`, `MigrationRunModel`, `MigrationsStatus` | types | `{ id, up }` registry entry; structural model shape; status result. Status values: `MigrationRunStatusValues` / `isMigrationCompleted()` in `@moix197/helpers` `statusTypes.ts`. |

### System ids (`@moix197/db/server`, `utils/systemIds.ts`)

| Export | Kind | Purpose |
| --- | --- | --- |
| `getSystemTenantId()` | function | System tenant id: a non-blank `SYSTEM_TENANT_ID` env wins, else the id the app's first-boot bootstrap resolved from the database; `undefined` when neither. Blank env counts as unset. |
| `getSystemDefaultPlanId()` | function | Default (FREE) plan id, same order: non-blank `SYSTEM_DEFAULT_PLAN_ID`, else the resolved id. |
| `setResolvedSystemIds({ tenantId, defaultPlanId? })` | function | Caches the ids the bootstrap resolved; throws unless each is an ObjectId string. The cache lives on `globalThis` so instrumentation and route bundles share it. |
| `resetResolvedSystemIds()` | function | Test helper: forgets the resolved ids. |

Read the ids per call (request, hook run), never at module load: on a first boot they are resolved after modules load.

Infra models (`RecurringJobRun`, `WebhookEvent`, `RateLimitBucket`, `MigrationRun`, `NotificationDigestRun`, `NotificationDigestRecipient`) carry `tenantId = SYSTEM_TENANT_ID`. **Deliberate exception:** the base-app `PwaLoginSession` model (PWA OAuth bridge rendezvous) has no `tenantId` at all: it is created before any login, so no tenant exists for it; it is reached only by its unguessable `loginSessionId` (results only with its hashed one-time poll secret) and expires via a 300 s TTL. Its by-`_id` writes are therefore outside the tenant write guard on purpose; its Gmail owner fields are named `gmailTenantId` / `gmailUserTenantId` so it is not mistaken for tenant data. Its state transitions (pending → accepted → revoked) are single `findOneAndUpdateInDb` claims on the expected status.

### Audit log (`@moix197/db/server`)

Append-only trail of privileged operator actions in the `auditLogs` category (base-app model `AuditLog.model.ts`: SYSTEM-tenant infra rows, `tenantId = SYSTEM_TENANT_ID`; fields `actorUserId`, `actorUserTenantId`, `actorRole`, `action`, `targetModel`, `targetId`, `targetTenantId`, `reason`, `before`, `after`, `createdAt`; indexes `{tenantId, createdAt}`, `{tenantId, action, createdAt}`, `{tenantId, targetId}`, `{targetTenantId, createdAt}`; update queries are rejected; TTL on `createdAt`, see below). No category config or role permission exists for it, so the generic CRUD routes can't read or write it.

| Export | Kind | Purpose |
| --- | --- | --- |
| `auditLogInsertOperation(input)` | function | `{ type: "insert", category: "auditLogs", data }` for an `addItemsWithTransaction` batch, so the audit record commits atomically with the change. Preferred. |
| `writeAuditLog({ entry, models, session? })` | function | Inserts one record on its own (or inside `session`). |
| `buildAuditLogEntry(input)` / `normalizeAuditReason(reason)` | function | Pure builders; throw on a missing/blank reason or one over `AUDIT_REASON_MAX_LENGTH` (1000). `input._id` may be pre-generated so other rows can link to the record. |
| `resolveAuditLogRetentionDays(raw, warn?)` / `auditLogRetentionSeconds(raw?)` | function | Retention from `AUDIT_LOG_RETENTION_DAYS` (also exported from the client-safe `@moix197/db` for the model). |
| `AUDIT_LOG_CATEGORY` | constant | The category / model key, `"auditLogs"`. |
| `AUDIT_LOG_DEFAULT_RETENTION_DAYS` / `AUDIT_LOG_MAX_RETENTION_DAYS` | constant | Retention default (2555) and upper bound (36500) in days. |
| `AuditLogInput`, `AuditLogEntry` | types | Input to the builders / the built record. |
| `parseAuditLogListQuery(searchParams, systemTenantId)` | function | Validated list query pinned to the SYSTEM tenant: optional `targetTenantId`/`targetId` (ObjectId), `action`, `from`/`to` (createdAt); `_limit` default 25, capped at `AUDIT_LIST_MAX_LIMIT` (100); `_offset` ≤ 10 000. |

**Audit log retention.** `AUDIT_LOG_RETENTION_DAYS` (integer 1..36500, default `2555` ≈ 7 years) sets the TTL index `{ createdAt: 1 }, { expireAfterSeconds }` on `auditlogs`. "Keep forever" is not supported: `0`, negatives, non-integers or text fall back to the default with a `console.warn` at model init (unset = default, no warning). Mongoose creates the index only if it doesn't exist; it **does not change** an existing TTL, so after changing the value on a running deployment update the index once, e.g. in `mongosh`: `db.runCommand({ collMod: "auditlogs", index: { keyPattern: { createdAt: 1 }, expireAfterSeconds: <days * 86400> } })` (or `db.auditlogs.dropIndex("createdAt_1")` and restart the app so it is recreated). Note: a manual platform payment is verified through its audit record, so it stops verifying once the record expires (only relevant if activation were still pending years later).

### Low-level utilities (`@moix197/db/server`)

| Export                                   | Kind     |
| ---------------------------------------- | -------- |
| `findOrCreateDocument`                   | function |
| `findDocuments`                          | function |
| `insertDocument`                         | function |
| `insertMultipleDocuments`                | function |
| `joinDocuments`                          | function |
| `updateDocument`                         | function |
| `bulkUpdateDocuments`                    | function |
| `updateDocumentWithTransaction`          | function |
| `insertMultipleDocumentsWithTransaction` | function |

**`findDocuments` signature**

```ts
findDocuments(
    model,
    query = {},
    sort = {},
    select?,
    populate?,
    limit?,    // applied as .limit(limit) only when defined and > 0
    skip?      // applied as .skip(skip)  only when defined and > 0; .skip is appended before .limit
)
```

The `limit` and `skip` parameters are appended to the Mongoose chain in the canonical order — `.skip` first, then `.limit` — so paginated reads behave consistently regardless of which arguments are supplied. Both are guarded by `value !== undefined && value > 0`, so omitting them (or passing `0`) leaves the chain byte-identical to the pre-pagination behavior. This guarantees that every existing call site that does not pass `limit`/`skip` produces the same query as it did before pagination was introduced.

### Client-safe exports (`@moix197/db`)

| Export               | Kind     | Purpose                                    |
| -------------------- | -------- | ------------------------------------------ |
| `getNextSeqId`       | function | Generate sequential IDs.                   |
| `resetSeqIdCounter`  | function | Reset the sequence counter (testing only). |
| `CounterModel`, `DbModel`, `Filter`, `Models`, `GetDataFromDbProps` | types | Type-only; `CounterModel` is the model shape `getNextSeqId` takes. |
| `isUnconstrainedFilter` | function | True when a filter would match the whole collection (see "Empty-filter guard"). Pure. |
| `addFieldsToModel(model, category, fields)` | function | The same collection's model with extra simple fields; refuses a field it already has. For the product folder's `categoryChanges`. |
| `buildGeneratedModels`, `buildGeneratedCategorySchema`, `GeneratedModelSpec` | function / type | Tenant-scoped models generated from simple category configs. Imports mongoose: server model registry only (see below). |

### Generated category models (`@moix197/db`, `utils/generatedModel.ts`)

Builds tenant-scoped Mongoose models from the field definitions of simple
category configs, so a simple category needs no hand-written model file.
Hand-written models stay supported; nothing is converted.

| Export | Kind | Purpose |
| --- | --- | --- |
| `buildGeneratedModels({ specs, existingModels, counterModel })` | function | Returns `{ [category]: Model }` for every `GeneratedModelSpec` (`{ category, config, industry? }`). Checks every spec before registering any model, so one refused spec registers nothing. `counterModel` is injected (the app's `Counter`). |
| `buildGeneratedCategorySchema(category, config)` | function | The schema alone (no seqId hook): validates the config and returns the tenant-scoped schema. |
| `GeneratedModelSpec` | type | `{ category, config: CategoryConfig, industry?, model? }`. `model: { fields, indexes? }` gives the stored fields by hand when the forms cannot; the system fields are still added, and an index that does not start with `tenantId` is refused. |

**Fields.** The union by `name` of `forms.create.values` and `forms.update.values`:

| Field type | Mongoose type |
| --- | --- |
| `text`, `textarea`, `select` (static string option values, or no options) | `String` |
| `number` | `Number` |
| `checkbox` | `Boolean` |
| `date` | `Date` |
| `searchableSelect` with `validation: "objectId"` | `ObjectId` |

Form fields get no schema-level `required` or `enum`: validation owns both, as
with hand-written models. No unique fields (`FieldDef` cannot declare one).

An optional `ObjectId` field left empty in a form (`""`) is stored as `null`
(`acceptUnpickedRecords(schema)`, `utils/unpickedRecords.ts`, also lent to a
product's finished models). A required one, a value that is not an id, and `""`
in a filter are still refused.

**Always added** (the signature cannot remove them):

- `tenantId`: `ObjectId`, required, immutable, `ref: "Tenant"`.
- `seqId`: `Number`, required; filled per tenant in `pre("validate")` via
  `getNextSeqId`. A document without `tenantId` gets no seqId (no counter is
  touched) and fails validation.
- `timestamps: true`; `strict: true` (unknown paths are stripped, never stored).
- Indexes `{ tenantId: 1, seqId: 1 }` (unique) and `{ tenantId: 1, createdAt: -1 }`.
  Built by mongoose `autoIndex`, like hand-written models.

**Collection rule.** The collection is exactly the category key (no
pluralization); the model name is `GeneratedCategory_<key>`. The key must be a
plain identifier. `buildGeneratedModels` throws when a key equals an
`existingModels` key, when it equals the `collection.collectionName` of an
`existingModels` entry or of any other model registered with mongoose (infra
models such as `MigrationRun` live outside the app registry; several configs
share collections), or when two
specs share it: a generated model never attaches to an existing collection.

**Errors.** Refused configs throw `Generated model "<category>": <reason>.
Supported field types: text, textarea, number, checkbox, date, select,
searchableSelect(objectId). Write a hand-written model instead.` Refused:
`requiresActiveTenant: false`, `skipRoleCheckForCreate`, `data.scope`
`related` / `userOnly`, any other field type, `searchableSelect` without
`objectId`, a select with non-string or runtime (`options: "<source>"`)
values, dotted names, reserved names (`_id`, `__v`, `tenantId`, `seqId`,
`createdAt`, `updatedAt`), conflicting Mongoose types across create and
update, any `fieldList` / `arrayList` section, and `forms.read.values` naming a
field that is neither a form field nor a system field.

**Caching.** Returns `mongoose.models[name]` when present, else registers the
model, so Next dev hot reload and warm serverless instances never raise
`OverwriteModelError`. A schema change takes effect on the next process start.

**Server-only.** The generator imports mongoose. Only the server model
registry (`apps/base-app/src/data/models/models.ts`) may import it; the
industry registry import-graph guard keeps `@moix197/db` out of the client
bundle.

Tests: `src/__tests__/generatedModel.test.ts` (offline schema) and
`src/__tests__/integration/generatedModel.integration.test.ts` (real Mongo:
`npm run test:integration -w @moix197/db -- generatedModel`).

# @moix197/db

Database abstraction layer for the platform. Wraps mongoose with
tenant-scoped CRUD operations, connection management, and transaction
support. All data access in the monorepo goes through this package —
never use raw mongoose in application code.

**Server-only.** Import from `@moix197/db/server` in API routes,
workers, and scripts. The root export (`@moix197/db`) is safe for
client code but only exposes utilities (sequence IDs) and types.

---

## Export subpaths

| Subpath              | Environment   | What it contains                                      |
| -------------------- | ------------- | ----------------------------------------------------- |
| `@moix197/db`        | Client + Server | `getNextSeqId`, `resetSeqIdCounter`, type exports    |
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
| `getDataFromDb`           | function | Query documents with tenant scoping and population. Optional `limit` and `skip` arguments are forwarded to the underlying `findDocuments` chain (used by URL-driven pagination via the `_limit`/`_offset` reserved tokens). |
| `addItemToDb`             | function | Insert a document with validation.                   |
| `updateItemFromDb`        | function | Update a document with validation.                   |
| `deleteItemFromDb`        | function | Delete a document.                                   |
| `checkIfItemExistsOnDb`   | function | Check existence without fetching the full document.  |
| `getTenantsForUser`       | function | Get all tenants a user belongs to.                   |
| `findOneAndUpdateInDb`    | function | Atomic find-and-update.                              |
| `addItemsWithTransaction` | function | Insert multiple documents in a transaction.          |

**`getDataFromDb` pagination arguments**

| Argument | Type     | Purpose                                                                                                                                                                                              |
| -------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `limit`  | `number` | Optional. Maximum number of documents to return. Forwarded to `findDocuments` and applied as `.limit(limit)` on the Mongoose chain only when defined and `> 0`. Omit (or pass `0`) for no limit.     |
| `skip`   | `number` | Optional. Number of documents to skip from the start of the result set. Forwarded to `findDocuments` and applied as `.skip(skip)` on the Mongoose chain only when defined and `> 0`. `0` is a no-op. |

When neither argument is supplied, the resulting Mongo query is byte-identical to the pre-pagination behavior — no `.skip(0)` or `.limit(undefined)` is appended. Pagination is opt-in per category via `itemsTable.pageSize` in the category config (see `apps/base-app/README.md`); enabling it on an unindexed collection is slower than no pagination, so every paginated category must have a compound index on `tenantId` + the default sort field.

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
| `deleteDocument`                         | function |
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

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
| `getDataFromDb`           | function | Query documents with tenant scoping and population.  |
| `addItemToDb`             | function | Insert a document with validation.                   |
| `updateItemFromDb`        | function | Update a document with validation.                   |
| `deleteItemFromDb`        | function | Delete a document.                                   |
| `checkIfItemExistsOnDb`   | function | Check existence without fetching the full document.  |
| `getTenantsForUser`       | function | Get all tenants a user belongs to.                   |
| `findOneAndUpdateInDb`    | function | Atomic find-and-update.                              |
| `addItemsWithTransaction` | function | Insert multiple documents in a transaction.          |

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

### Client-safe exports (`@moix197/db`)

| Export               | Kind     | Purpose                                    |
| -------------------- | -------- | ------------------------------------------ |
| `getNextSeqId`       | function | Generate sequential IDs.                   |
| `resetSeqIdCounter`  | function | Reset the sequence counter (testing only). |

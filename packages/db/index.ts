/**
 * Client-safe exports from @moix197/db
 *
 * This file ONLY exports utilities that don't depend on the MongoDB driver.
 * Safe for use in Mongoose models, configs, and any code that gets transpiled by Next.js.
 *
 * For database CRUD operations (getDataFromDb, addItemToDb, etc.),
 * import from @moix197/db/server instead.
 *
 * Example:
 * import { getNextSeqId } from "@moix197/db";           // ✅ Safe - no MongoDB driver
 * import { getDataFromDb } from "@moix197/db/server";   // ✅ Server-only - uses MongoDB
 */

// Safe: Only uses mongoose Types, no MongoDB driver dependency
export { getNextSeqId, resetSeqIdCounter } from "./utils/seqId";

// Safe for Mongoose model registries: builds schemas/models via mongoose, no driver import.
// Import only from the server model registry (data/models/models.ts), never from client code.
export { buildGeneratedCategorySchema, buildGeneratedModels } from "./utils/generatedModel";
export { acceptUnpickedRecords } from "./utils/unpickedRecords";
export { addFieldsToModel } from "./utils/extendModel";
export type { GeneratedModelSpec } from "./utils/generatedModel";

// Safe: pure (audit log TTL, used by the AuditLog model)
export {
    AUDIT_LOG_DEFAULT_RETENTION_DAYS,
    AUDIT_LOG_MAX_RETENTION_DAYS,
    resolveAuditLogRetentionDays,
    auditLogRetentionSeconds,
} from "./utils/auditLogRetention";

// Safe: pure (match-all write filter detection; the update/delete helpers enforce it)
export { isUnconstrainedFilter } from "./utils/filterGuard";

// Type exports (compile-time only, safe for all environments)
export type { GetDataFromDbProps } from "./server/crud";
export type { CounterModel } from "./utils/seqId";
export type { DbModel, Filter, Models } from "./utils/types";

/**
 * NOTE: All MongoDB CRUD operations have been moved to server.ts:
 * - getDataFromDb, updateItemFromDb, addItemToDb, deleteItemFromDb
 * - addItemsWithTransaction, checkIfItemExistsOnDb, getTenantsForUser
 * - connectToDatabase
 * - setDatabaseConfig, getDatabaseConfig
 * - findOrCreateDocument, findDocuments, insertDocument, etc.
 *
 * Import them from @moix197/db/server instead.
 */

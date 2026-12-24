/**
 * Server-only exports from @moix197/db
 *
 * This file contains exports that depend on the MongoDB driver
 * and should ONLY be imported in server-side code (API routes, workers, etc.).
 *
 * DO NOT import from this file in client-side code or Mongoose model definitions!
 *
 * Includes:
 * - CRUD operations (getDataFromDb, addItemToDb, updateItemFromDb, deleteItemFromDb)
 * - Database connection management (connectToDatabase)
 * - Configuration (setDatabaseConfig, getDatabaseConfig)
 * - Low-level utilities (findOrCreateDocument, findDocuments, insertDocument, etc.)
 * - Transaction support (addItemsWithTransaction, updateDocumentWithTransaction, etc.)
 */

// Re-export all server-side CRUD operations
export {
    getDataFromDb,
    updateItemFromDb,
    addItemToDb,
    deleteItemFromDb,
    addItemsWithTransaction,
    checkIfItemExistsOnDb,
    getTenantsForUser,
    findOneAndUpdateInDb,
    buildReadVisibilityFilter,
    incrementItemFieldInDb,
    updateManyInDb,
    type CheckIfItemExistsOnDbProps,
    type GetDataFromDbProps,
    type ReadFilterInput,
    type ReadModel,
    type TenantForUser,
    type TransactionInputOperation,
    type VisibilityReadModels,
} from "./server/crud";

// Structural model / query types shared by the helpers below
export type {
    ClientSession,
    DbDocument,
    DbModel,
    DbFindQuery,
    DbFindOneQuery,
    DbHydratedDocument,
    DbSessionQuery,
    DeleteResult,
    Filter,
    InsertModel,
    Models,
    PopulateSpec,
    SortSpec,
    UpdateResult,
    UpdateSpec,
} from "./utils/types";
export type { TransactionOperation, TransactionStepResult, TransactionResult } from "./utils/crud";
export type { RecurringJobRunModel } from "./utils/recurringJobRuns";

// Re-export database connection utilities
export { connectToDatabase, disconnectDatabase } from "./utils/connection";

// Tenant-scoped model detection (same rule the tenant write guard uses)
export { isTenantScopedModel } from "./utils/tenantWriteGuard";
export { isDuplicateKeyError } from "./utils/mongoErrors";

// System tenant / default plan ids: explicit env wins, else resolved by the app bootstrap
export {
    setResolvedSystemIds,
    getSystemTenantId,
    getSystemDefaultPlanId,
    resetResolvedSystemIds,
} from "./utils/systemIds";

// Recurring job run claims (inline queue driver)
export { claimRecurringJobRun } from "./utils/recurringJobRuns";

// Daily notification summary: once per person and day across instances
export { createNotificationDigestStore, MAX_DIGEST_ATTEMPTS } from "./utils/notificationDigests";

// Ordered, claimed-once database migrations (run by the app bootstrap)
export {
    runPendingMigrations,
    getMigrationsStatus,
    MIGRATION_LEASE_MS,
    type Migration,
    type MigrationRunModel,
    type MigrationsStatus,
} from "./utils/migrationRuns";

// Cross-instance rate-limit counters (durable store for @moix197/rate-limit)
export {
    createMongoRateLimitStore,
    type RateLimitBucketModel,
    type MongoRateLimitStore,
} from "./utils/rateLimitBuckets";

// Audit trail for privileged operator actions
export {
    AUDIT_LOG_CATEGORY,
    AUDIT_REASON_MAX_LENGTH,
    normalizeAuditReason,
    buildAuditLogEntry,
    auditLogInsertOperation,
    writeAuditLog,
    parseAuditLogListQuery,
    AUDIT_LIST_MAX_LIMIT,
    type AuditLogInput,
    type AuditLogEntry,
} from "./utils/auditLog";

// Re-export configuration functions
export { setDatabaseConfig, getDatabaseConfig } from "./config";

// Re-export low-level CRUD utilities
export {
    findOrCreateDocument,
    findDocuments,
    insertDocument,
    insertMultipleDocuments,
    joinDocuments,
    updateDocument,
    bulkUpdateDocuments,
    updateDocumentWithTransaction,
    insertMultipleDocumentsWithTransaction,
} from "./utils/crud";

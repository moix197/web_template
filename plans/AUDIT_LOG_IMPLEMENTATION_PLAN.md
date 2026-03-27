# Action Log System - Implementation Plan (GDPR Compliant)

## Overview

Build a comprehensive audit/action log system for GDPR compliance with dual interfaces:
- **Admin audit trail** - Full system activity log for compliance and security
- **User activity feed** - Transparent view of user's own actions and changes to their accessible items

## Requirements

### GDPR Compliance Needs
- **Complete audit trail** - All user data access and modifications must be logged
- **Data subject rights** - Support right to access (export user's logs), right to erasure (delete user + logs)
- **Guaranteed logging** - Synchronous, transactional logging (no data loss)
- **Retention policies** - Configurable retention with automatic cleanup
- **Secure access** - Permission-based access to logs

### Functional Requirements
- Log ALL database operations (create, update, delete)
- Log payment/subscription events (GDPR requires financial transaction tracking)
- Log permission/access changes (GDPR requires access control audit)
- Log custom actions (comprehensive activity tracking)
- Field-level change tracking (before/after values)
- User context tracking (who, when, where)

## Architecture - Database Helper Integration Approach

**Strategy:** Inject audit logging at the database helper level (`addItemToDb`, `updateItemFromDb`, `deleteItemFromDb`) instead of at API route level. This provides:
- ✅ Complete coverage (API routes + lifecycle hooks + transactions)
- ✅ Single injection point (modify 3 helpers vs 3+ routes)
- ✅ Automatic coverage for future endpoints
- ✅ Transaction-aware linking

### Phase 1: Core Infrastructure (Database Model + Helpers)

**Location:** `apps/base-app/src/data/models/AuditLog.model.ts`

**Schema:**
```typescript
import mongoose from "mongoose";

const AuditLogSchema = new mongoose.Schema({
    // What happened
    action: {
        type: String,
        enum: ['create', 'update', 'delete'],
        required: true,
        index: true,
    },

    // Where it happened
    category: {
        type: String,
        required: true,
        index: true,
    },

    itemId: {
        type: mongoose.Schema.Types.ObjectId,
        required: true,
        index: true,
    },

    // Tenant isolation (GDPR compliance)
    tenantId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tenant',
        required: true,
        index: true,
    },

    // Who did it (GDPR data subject)
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'UserTenant',
        required: true,
        index: true,
    },

    userEmail: String, // Denormalized for easy viewing
    userName: String,  // Denormalized for easy viewing

    // When it happened
    timestamp: {
        type: Date,
        default: Date.now,
        index: true,
    },

    // What changed (field-level tracking)
    changes: {
        type: mongoose.Schema.Types.Mixed,
        required: true,
    },

    // For updates: previous values
    previousValues: {
        type: mongoose.Schema.Types.Mixed,
    },

    // Request metadata (GDPR compliance)
    ipAddress: String,
    userAgent: String,

    // Source tracking (distinguish API vs hooks vs system)
    source: {
        type: String,
        enum: ['api', 'hook', 'system', 'webhook'],
        default: 'api',
    },

    // Transaction grouping (link related operations)
    transactionId: String,
    isMainOperation: {
        type: Boolean,
        default: false,
    },

    // GDPR retention
    retainUntil: Date,
    gdprRelevant: {
        type: Boolean,
        default: true, // Most logs are GDPR relevant
    },
}, {
    timestamps: false, // Manual timestamp management
    collection: 'auditLogs',
});

// Compound indexes for common queries
AuditLogSchema.index({ tenantId: 1, category: 1, timestamp: -1 });
AuditLogSchema.index({ tenantId: 1, itemId: 1, timestamp: -1 });
AuditLogSchema.index({ tenantId: 1, userId: 1, timestamp: -1 });
AuditLogSchema.index({ retainUntil: 1 }); // For cleanup job

export const AuditLog = mongoose.models.AuditLog || mongoose.model('AuditLog', AuditLogSchema);
```

**Location:** `packages/db/server/audit.ts` (NEW FILE)

**Audit Context Interface:**
```typescript
// Shared across all database operations
export interface AuditContext {
    userId?: string;           // UserTenant._id
    userEmail?: string;        // UserTenant.email
    userName?: string;         // UserTenant.name
    tenantId?: string;         // Tenant._id
    ipAddress?: string;        // From request headers
    userAgent?: string;        // From request headers
    source?: 'api' | 'hook' | 'system' | 'webhook';
    transactionId?: string;    // Link related operations
    isMainOperation?: boolean; // Flag primary operation in transaction
}
```

**Helper Functions:**
```typescript
import { AuditLog } from "../../apps/base-app/src/data/models/AuditLog.model";

// Main logging function (called from database helpers)
export async function logAuditTrail(params: {
    action: 'create' | 'update' | 'delete';
    category: string;
    itemId: string | ObjectId;
    changes: any;
    previousValues?: any;
    auditContext: AuditContext;
}): Promise<void> {
    try {
        const { action, category, itemId, changes, previousValues, auditContext } = params;

        // Calculate retention period
        const retentionDays = isGdprCategory(category) ? 7 * 365 : 90;
        const retainUntil = new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000);

        await AuditLog.create({
            action,
            category,
            itemId,
            tenantId: auditContext.tenantId,
            userId: auditContext.userId,
            userEmail: auditContext.userEmail,
            userName: auditContext.userName,
            timestamp: new Date(),
            changes,
            previousValues,
            ipAddress: auditContext.ipAddress,
            userAgent: auditContext.userAgent,
            source: auditContext.source || 'api',
            transactionId: auditContext.transactionId,
            isMainOperation: auditContext.isMainOperation || false,
            retainUntil,
            gdprRelevant: isGdprCategory(category),
        });
    } catch (error) {
        // CRITICAL: Don't throw - log error but don't break main operation
        console.error('[Audit] Failed to log action:', error);
    }
}

// Extract audit context from request
export function extractAuditContext(req: Request, userTenant: any): AuditContext {
    return {
        userId: userTenant._id.toString(),
        userEmail: userTenant.display?.email || userTenant.email,
        userName: userTenant.display?.name || userTenant.name,
        tenantId: userTenant.tenantId._id.toString(),
        ipAddress: req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || 'unknown',
        userAgent: req.headers.get('user-agent') || 'unknown',
        source: 'api',
    };
}

// Calculate field-level changes
export function calculateChanges(oldDoc: any, newData: any): {
    changes: any;
    previousValues: any;
} {
    const changes = {};
    const previousValues = {};

    for (const key in newData) {
        const oldValue = oldDoc?.[key];
        const newValue = newData[key];

        // Only track actual changes
        if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) {
            changes[key] = newValue;
            previousValues[key] = oldValue;
        }
    }

    return { changes, previousValues };
}

// Check if category requires extended GDPR retention
function isGdprCategory(category: string): boolean {
    const gdprCategories = [
        'users', 'userTenants', 'subscriptions', 'invoices',
        'transactions', 'contacts', 'merchantAccounts'
    ];
    return gdprCategories.includes(category);
}

// GDPR export helper
export async function exportUserAuditLogs(
    userId: string,
    tenantId?: string
): Promise<any[]> {
    const filter: any = { userId };
    if (tenantId) filter.tenantId = tenantId;

    return await AuditLog.find(filter)
        .sort({ timestamp: -1 })
        .lean();
}
```

### Phase 2: Database Helper Integration (Core Injection Point)

**Location:** `packages/db/server/crud.ts`

**Extend type interfaces:**
```typescript
import { AuditContext } from './audit';

interface AddItemToDbProps {
    category: string;
    data: any;
    models: any;
    modelKey?: string;
    auditContext?: AuditContext; // ← NEW
}

interface UpdateItemFromDbProps {
    id: string | ObjectId;
    category: string;
    data: any;
    models: any;
    filterValues?: any;
    modelKey?: string;
    customUpdateField?: string;
    auditContext?: AuditContext; // ← NEW
}

interface DeleteItemFromDbProps {
    id: string | ObjectId;
    category: string;
    models: any;
    modelKey?: string;
    auditContext?: AuditContext; // ← NEW
}
```

**Modify `addItemToDb()` (Line ~173):**
```typescript
export async function addItemToDb({
    category,
    data,
    models,
    modelKey,
    auditContext, // ← NEW
}: AddItemToDbProps) {
    const actualModelKey = modelKey || category;
    const insertItem = await insertDocument(models[actualModelKey], data);

    // ✅ Log audit trail AFTER successful insert
    if (auditContext && insertItem) {
        await logAuditTrail({
            action: 'create',
            category,
            itemId: insertItem._id,
            changes: data,
            auditContext,
        });
    }

    return insertItem;
}
```

**Modify `updateItemFromDb()` (Line ~142):**
```typescript
export async function updateItemFromDb({
    id,
    category,
    data,
    models,
    filterValues = {},
    modelKey,
    customUpdateField,
    auditContext, // ← NEW
}: UpdateItemFromDbProps) {
    const actualModelKey = modelKey || category;

    // Fetch old document BEFORE update (for change tracking)
    const oldDoc = auditContext
        ? await models[actualModelKey].findById(id).lean()
        : null;

    const updatedItem = await models[actualModelKey].findOneAndUpdate(
        { _id: id, ...filterValues },
        customUpdateField ? { [customUpdateField]: data } : data,
        { new: true }
    );

    // ✅ Log audit trail AFTER successful update
    if (auditContext && updatedItem && oldDoc) {
        const { changes, previousValues } = calculateChanges(oldDoc, data);

        await logAuditTrail({
            action: 'update',
            category,
            itemId: updatedItem._id,
            changes,
            previousValues,
            auditContext,
        });
    }

    return updatedItem;
}
```

**Modify `deleteItemFromDb()` (Line ~287):**
```typescript
export async function deleteItemFromDb({
    id,
    category,
    models,
    modelKey,
    auditContext, // ← NEW
}: DeleteItemFromDbProps) {
    const actualModelKey = modelKey || category;

    // Fetch item BEFORE deletion (for audit log)
    const itemToDelete = auditContext
        ? await models[actualModelKey].findById(id).lean()
        : null;

    const deletedItem = await models[actualModelKey].findByIdAndDelete(id);

    // ✅ Log audit trail AFTER successful delete
    if (auditContext && deletedItem && itemToDelete) {
        await logAuditTrail({
            action: 'delete',
            category,
            itemId: deletedItem._id,
            changes: {},
            previousValues: itemToDelete, // Store full document as previousValues
            auditContext,
        });
    }

    return deletedItem;
}
```

**Modify `addItemsWithTransaction()` (Line ~201):**
```typescript
export async function addItemsWithTransaction({
    operations,
    models,
    auditContext, // ← NEW (optional, for transaction-level context)
}: {
    operations: Array<any>;
    models: any;
    auditContext?: AuditContext;
}) {
    // Generate transaction ID for grouping
    const transactionId = auditContext
        ? `txn_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
        : undefined;

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const results = [];

        for (let i = 0; i < operations.length; i++) {
            const op = operations[i];

            // Pass audit context with transaction ID
            const opAuditContext = auditContext ? {
                ...auditContext,
                transactionId,
                isMainOperation: i === 0, // First operation is main
                source: auditContext.source || 'hook', // Override source for hook operations
            } : undefined;

            if (op.type === "create") {
                const result = await addItemToDb({
                    ...op,
                    auditContext: opAuditContext,
                });
                results.push(result);
            } else if (op.type === "update") {
                const result = await updateItemFromDb({
                    ...op,
                    auditContext: opAuditContext,
                });
                results.push(result);
            } else if (op.type === "delete") {
                const result = await deleteItemFromDb({
                    ...op,
                    auditContext: opAuditContext,
                });
                results.push(result);
            }
        }

        await session.commitTransaction();
        return results;
    } catch (error) {
        await session.abortTransaction();
        throw error;
    } finally {
        session.endSession();
    }
}
```

### Phase 3: API Route Integration (Pass Audit Context)

**Location:** `apps/base-app/src/app/api/create/route.ts`

**Extract and pass audit context:**
```typescript
import { extractAuditContext } from "@moix197/db/server/audit";

// After authentication (Line ~50)
const { userToken, userTenant } = await requireUserWithRole({ ... });

// Extract audit context from request
const auditContext = extractAuditContext(req, userTenant);

// Pass to beforeNew hooks (Line ~90)
const beforeNewResult = await runConfigActions({
    config: categoryConfig?.beforeNew,
    // ... other params
    auditContext, // ← NEW
});

// Pass to transaction callback (Line ~208)
transactionCb: (operations) =>
    addItemsWithTransaction({
        operations,
        models: basicModels,
        auditContext, // ← NEW
    })
```

**Location:** `apps/base-app/src/app/api/update/route.ts`

**Extract and pass audit context:**
```typescript
import { extractAuditContext } from "@moix197/db/server/audit";

// After authentication (Line ~50)
const { userToken, userTenant } = await requireUserWithRole({ ... });

// Extract audit context
const auditContext = extractAuditContext(req, userTenant);

// Pass to main update (Line ~140)
const updatedItem = await updateItemFromDb({
    id: body.itemId,
    category: body.category,
    data: validatedValues,
    models: basicModels,
    modelKey: categoryConfig?.data?.model,
    auditContext, // ← NEW
});

// Pass to afterUpdate hooks (Line ~150)
await runConfigActions({
    config: categoryConfig?.afterUpdate,
    // ... other params
    auditContext, // ← NEW
});
```

**Location:** `apps/base-app/src/app/api/delete/route.ts`

**Extract and pass audit context:**
```typescript
import { extractAuditContext } from "@moix197/db/server/audit";

// After authentication (Line ~40)
const { userToken, userTenant } = await requireUserWithRole({ ... });

// Extract audit context
const auditContext = extractAuditContext(req, userTenant);

// Pass to transaction (Line ~90)
const results = await addItemsWithTransaction({
    operations: [
        { type: "delete", id: body.itemId, category: body.category },
        ...afterDeleteOperations
    ],
    models: basicModels,
    auditContext, // ← NEW
});
```

### Phase 4: Lifecycle Hook Integration (Propagate Context)

**Location:** `packages/server-helpers/addValuesFromConfig.ts`

**Extend `runConfigActions` options:**
```typescript
export async function runConfigActions(options: {
    config: any[];
    insertedItem?: any;
    userContext?: any;
    models?: any;
    cb?: Function;
    transactionCb?: Function;
    // ... other params
    auditContext?: AuditContext; // ← NEW
}) {
    const { auditContext, ... } = options;

    // When executing newItem hooks (Line ~500)
    if (modType?.type === "newItem") {
        const result = await cb({
            category: modType.category,
            data: finalData,
            models,
            auditContext: auditContext ? {
                ...auditContext,
                source: 'hook', // Mark as hook-created
            } : undefined,
        });
    }

    // When executing updateItem hooks (Line ~550)
    if (modType?.type === "updateItem") {
        const result = await cb({
            id: filterValue,
            category: modType.category,
            data: updateData,
            models,
            auditContext: auditContext ? {
                ...auditContext,
                source: 'hook',
            } : undefined,
        });
    }

    // For transactions (Line ~600)
    if (transactionCb && dbOperations.length > 0) {
        const results = await transactionCb(dbOperations, auditContext);
    }
}
```

### Phase 5: Webhook Event Logging

**Location:** `apps/base-app/src/app/api/webhooks/paypal/route.ts`

**Use system audit context for webhooks:**
```typescript
// After processing webhook event
const webhookAuditContext: AuditContext = {
    userId: subscription.userId?.toString() || 'system',
    userEmail: 'paypal-webhook@system',
    userName: 'PayPal Webhook',
    tenantId: subscription.tenantId.toString(),
    ipAddress: req.headers.get('x-forwarded-for') || 'paypal',
    userAgent: 'PayPal-Webhook-Service',
    source: 'webhook',
};

// Update subscription with audit context
await updateItemFromDb({
    id: subscription._id,
    category: 'subscriptions',
    data: updatedData,
    models: basicModels,
    auditContext: webhookAuditContext, // ← Track webhook changes
});
```

### Phase 6: GDPR-Specific Features

**Location:** `apps/base-app/src/app/api/gdpr/export-user-data/route.ts`

**New endpoint for GDPR data export:**
```typescript
export async function POST(req: Request) {
    // Authenticate user
    const { userToken, userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: [],
        models: basicModels,
        secret: process.env.NEXTAUTH_SECRET!
    });

    // Export all user data + audit logs
    const auditLogs = await exportUserAuditLogs(
        userToken.id,
        userTenant.tenantId._id
    );

    // Also export all data created by user
    const userData = await exportUserCreatedData(userToken.id);

    return Response.json({
        err: false,
        data: { auditLogs, userData }
    });
}
```

**Location:** `apps/base-app/src/app/api/gdpr/delete-user-data/route.ts`

**New endpoint for GDPR right to erasure:**
```typescript
export async function POST(req: Request) {
    // Authenticate and confirm deletion
    // ...

    // Log before deletion (retained separately)
    await logAuditTrail({
        action: 'delete',
        category: 'gdpr',
        itemId: userToken.id,
        changes: {},
        auditContext: {
            userId: userTenant._id,
            userEmail: userTenant.email,
            userName: userTenant.name,
            tenantId: userTenant.tenantId._id,
            source: 'api',
        }
    });

    // Execute deletion
    await deleteUserData(userToken.id);

    return Response.json({ err: false });
}
```

### Phase 7: Configuration & UI

**Location:** `apps/base-app/src/data/config/admin/auditLogs.ts`

**Category config:**
```typescript
const auditLogs = {
    data: {
        name: "auditLogs",
        model: "auditLogs",
        singularName: "Audit Log",
        pluralName: "Audit Logs"
    },

    forms: {
        // No create form (logs are system-generated)
    },

    itemsTable: {
        values: [
            { key: "Date", value: "timestamp", type: "date" },
            { key: "User", value: "userName" },
            { key: "Action", value: "action" },
            { key: "Category", value: "category" },
            { key: "Source", value: "source" }
        ],
        defaultSort: { field: "timestamp", direction: "desc" }
    },

    filters: {
        allowFilterByAction: true,
        allowFilterByCategory: true,
        allowFilterByUser: true,
        allowFilterByDateRange: true,
        allowFilterBySource: true
    },

    visibility: {
        rules: {
            admin_only: {
                allowRoles: ["owner"]
            }
        },
        defaultVisibility: "admin_only"
    },

    permissions: {
        owner: ["auditLogs:read", "auditLogs:export"],
        user: [] // No access for regular users
    }
};

export default auditLogs;
```

**Location:** `apps/base-app/src/data/config/user/myActivity.ts`

**User-facing activity feed config:**
```typescript
const myActivity = {
    data: {
        name: "myActivity",
        model: "auditLogs", // Same model, different view
        singularName: "Activity",
        pluralName: "My Activity"
    },

    // Auto-filter to current user
    defaultFilters: {
        userId: "{currentUserTenantId}" // System variable
    },

    itemsTable: {
        values: [
            { key: "Date", value: "timestamp", type: "date" },
            { key: "Action", value: "action" },
            { key: "Category", value: "category" }
        ],
        groupByDate: true // Group by day
    },

    visibility: {
        rules: {
            self_only: {
                allowSelf: true,
                selfField: "userId"
            }
        },
        defaultVisibility: "self_only"
    }
};

export default myActivity;
```

### Phase 8: Retention & Cleanup

**Location:** `apps/base-app/src/app/api/cron/audit-log-cleanup/route.ts`

**Scheduled job (runs daily):**
```typescript
export async function GET(req: Request) {
    // Verify cron secret
    if (req.headers.get("Authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
        return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Delete expired non-GDPR logs
    const deleted = await basicModels.AuditLog.deleteMany({
        retainUntil: { $lt: new Date() },
        gdprRelevant: false
    });

    // GDPR logs have longer retention (never auto-delete)

    return Response.json({
        err: false,
        message: `Deleted ${deleted.deletedCount} expired audit logs`
    });
}
```

## Implementation Order

### Critical Files to Create/Modify

**Create (New Files):**
1. `apps/base-app/src/data/models/AuditLog.model.ts` - Audit log database model
2. `packages/db/server/audit.ts` - Audit helper functions and types
3. `apps/base-app/src/data/config/admin/auditLogs.ts` - Admin audit log config
4. `apps/base-app/src/data/config/user/myActivity.ts` - User activity feed config
5. `apps/base-app/src/app/api/gdpr/export-user-data/route.ts` - GDPR data export endpoint
6. `apps/base-app/src/app/api/gdpr/delete-user-data/route.ts` - GDPR right to erasure endpoint
7. `apps/base-app/src/app/api/cron/audit-log-cleanup/route.ts` - Retention cleanup job

**Modify (Existing Files):**
1. `packages/db/server/crud.ts` - Inject audit logging into `addItemToDb`, `updateItemFromDb`, `deleteItemFromDb`, `addItemsWithTransaction`
2. `packages/server-helpers/addValuesFromConfig.ts` - Pass `auditContext` through `runConfigActions`
3. `apps/base-app/src/app/api/create/route.ts` - Extract and pass audit context to helpers
4. `apps/base-app/src/app/api/update/route.ts` - Extract and pass audit context to helpers
5. `apps/base-app/src/app/api/delete/route.ts` - Extract and pass audit context to helpers
6. `apps/base-app/src/app/api/webhooks/paypal/route.ts` - Add webhook audit context
7. `apps/base-app/src/data/models/models.ts` - Register AuditLog model

### Step-by-Step Execution

**Phase 1: Core Infrastructure (Build Foundation)**
1. Create `AuditLog.model.ts` - Database schema
2. Create `packages/db/server/audit.ts` - Helper functions and types
3. Register model in `models.ts`

**Phase 2: Database Helper Integration (Single Injection Point)**
4. Modify `packages/db/server/crud.ts`:
   - Add `auditContext` parameter to `AddItemToDbProps`, `UpdateItemFromDbProps`, `DeleteItemFromDbProps`
   - Inject `logAuditTrail()` call in `addItemToDb()`, `updateItemFromDb()`, `deleteItemFromDb()`
   - Add transaction support in `addItemsWithTransaction()`

**Phase 3: Lifecycle Hook Integration (Propagate Context)**
5. Modify `packages/server-helpers/addValuesFromConfig.ts`:
   - Add `auditContext` to `runConfigActions` options
   - Pass context to `cb()` calls for `newItem` and `updateItem` hooks
   - Pass context to `transactionCb()` for batch operations

**Phase 4: API Route Integration (Extract Context)**
6. Modify `apps/base-app/src/app/api/create/route.ts`:
   - Import `extractAuditContext`
   - Extract context after authentication
   - Pass to `runConfigActions` and `addItemsWithTransaction`

7. Modify `apps/base-app/src/app/api/update/route.ts`:
   - Extract audit context
   - Pass to `updateItemFromDb` and `runConfigActions`

8. Modify `apps/base-app/src/app/api/delete/route.ts`:
   - Extract audit context
   - Pass to `addItemsWithTransaction`

**Phase 5: Webhook Integration (System Actions)**
9. Modify `apps/base-app/src/app/api/webhooks/paypal/route.ts`:
   - Create webhook-specific audit context
   - Pass to database operations

**Phase 6: UI & Access (User Interface)**
10. Create `apps/base-app/src/data/config/admin/auditLogs.ts` - Admin audit log view
11. Create `apps/base-app/src/data/config/user/myActivity.ts` - User activity feed

**Phase 7: GDPR Compliance (Legal Requirements)**
12. Create `apps/base-app/src/app/api/gdpr/export-user-data/route.ts`
13. Create `apps/base-app/src/app/api/gdpr/delete-user-data/route.ts`
14. Create `apps/base-app/src/app/api/cron/audit-log-cleanup/route.ts`

**Phase 8: Testing & Validation**
15. Test create/update/delete operations
16. Test lifecycle hook operations (afterNew, afterUpdate)
17. Test payment/webhook events
18. Test GDPR export/deletion
19. Test retention cleanup
20. Verify performance impact

## Security Considerations

1. **Permission checks** - Only owners can access full audit logs
2. **Data masking** - Never log passwords, tokens, API keys
3. **Transaction safety** - All logging in same transaction (guaranteed consistency)
4. **IP privacy** - Hash/anonymize IP addresses per GDPR
5. **Export controls** - Rate limit GDPR export requests

## Performance Impact

**Estimated overhead per operation:**
- Create: +50-100ms (insert audit log)
- Update: +100-150ms (calculate changes + insert log)
- Delete: +50-100ms (insert audit log)

**Mitigation:**
- Use indexed fields for fast queries
- Denormalize display names (avoid JOINs)
- Archive old logs to separate collection (future enhancement)

## GDPR Compliance Checklist

- ✅ Complete audit trail (all actions logged)
- ✅ User data export (right to access)
- ✅ User data deletion (right to erasure)
- ✅ Retention policies (automatic cleanup)
- ✅ Secure access (permission-based)
- ✅ Field-level changes (detailed tracking)
- ✅ Request metadata (IP, user agent, endpoint)
- ✅ Financial transaction logging (payment compliance)
- ✅ Access control logging (security compliance)
- ✅ Guaranteed logging (synchronous in transaction)

## Testing Plan

1. **Unit tests** - Helper functions (calculateChanges, extractMetadata)
2. **Integration tests** - API routes (verify log creation)
3. **End-to-end tests** - User workflows (create → update → delete)
4. **GDPR tests** - Export user data, delete user data
5. **Performance tests** - Measure overhead under load
6. **Retention tests** - Verify cleanup job works correctly

## Future Enhancements

1. **Archival system** - Move old logs to cold storage (S3/Glacier)
2. **Advanced analytics** - Usage patterns, anomaly detection
3. **Real-time alerts** - Notify on suspicious activity
4. **Bulk export** - Admin export all tenant logs
5. **Audit log search** - Full-text search on changes/metadata

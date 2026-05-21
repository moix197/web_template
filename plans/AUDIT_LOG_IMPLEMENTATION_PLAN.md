# Action Log System - Implementation Plan (GDPR Compliant)

> **Framework alignment (added 2026-05-21, via `API_MIDDLEWARE_FRAMEWORK.md` Phase 9):**
> This plan was written before the API middleware framework landed. The injection mechanism has changed:
> - **Originally:** DB helpers (`addItemToDb`, `updateItemFromDb`, `deleteItemFromDb`, `addItemsWithTransaction`) accept an explicit `auditContext?: AuditContext` parameter. Every API route and every lifecycle hook caller is modified to extract `auditContext` from the request and pass it through.
> - **Now:** DB helpers read `tryGetRequestContext()` from `@moix197/next-server` internally. The framework's `authMiddleware` has already projected `userToken`, `userTenant`, `tenantId`, `userTenantId`, `roles`, and `requestId` onto the ALS-resident `RequestContext` by the time any DB helper runs inside an API handler. An `extractAuditContextFromRequestContext(ctx)` adapter (in `packages/db/server/audit.ts`) builds the `AuditContext` object from the framework's `RequestContext` synchronously, before any `await` in the DB helper.
> - **Consequence — Phases 3 and 4 are largely obsolete:** API route handlers no longer call `extractAuditContext(req, userTenant)` and no longer thread `auditContext` into helper calls. Lifecycle hooks via `runConfigActions` no longer need to propagate `auditContext` either — they run inside the same ALS scope established by the route's middleware chain. The only call sites that still need explicit context are those that originate **outside** a request scope: payment webhooks (Phase 5), background jobs, scheduled tasks. Those use `runWithRequestContext(seededCtx, async () => { ... })` from `@moix197/next-server` to enter a synthetic scope before invoking DB helpers.
> - **`source` field semantics:** the value is no longer inferred from a `source` parameter on `AuditContext`. Instead, the DB helper inspects `ctx.state.get("audit.source") ?? "api"` (where lifecycle hooks may have set `"hook"` via the existing instrumentation point in `runConfigActions`). Webhook scopes seed `state.set("audit.source", "webhook")` when they call `runWithRequestContext`.
> - All backend imports (e.g. `UserFacingError` if needed) come from `@moix197/next-server`, not `@moix197/next-ui`.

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
import { tryGetRequestContext } from "@moix197/next-server";

// Adapter — synchronously derives an AuditContext from the framework's ALS-resident
// RequestContext. Returns null when called outside any request scope (e.g. raw
// background work that did not establish a scope via runWithRequestContext).
//
// IMPORTANT: callers must invoke this BEFORE the first await; the framework's ALS
// is no longer active by the time a deferred continuation runs.
export function getAuditContextFromRequestScope(): AuditContext | null {
    const ctx = tryGetRequestContext();
    if (!ctx) return null;
    const userTenant = ctx.userTenant;
    if (!userTenant) return null; // unauthenticated / system-tenant scope — caller decides
    return {
        userId: userTenant._id?.toString(),
        userEmail: userTenant.display?.email || userTenant.email,
        userName: userTenant.display?.name || userTenant.name,
        tenantId: userTenant.tenantId?._id?.toString() || ctx.tenantId,
        ipAddress: ctx.req.headers.get("x-forwarded-for") || ctx.req.headers.get("x-real-ip") || "unknown",
        userAgent: ctx.req.headers.get("user-agent") || "unknown",
        source: (ctx.state.get("audit.source") as AuditContext["source"]) ?? "api",
        transactionId: ctx.state.get("audit.transactionId") as string | undefined,
        isMainOperation: ctx.state.get("audit.isMainOperation") as boolean | undefined,
    };
}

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

// extractAuditContext(req, userTenant) — DEPRECATED, replaced by getAuditContextFromRequestScope()
// above. Kept only as a thin adapter for the webhook path (Phase 5), which builds an explicit
// AuditContext rather than reading from ALS because webhooks have no session.
export function extractAuditContextForWebhook(subscription: any, req: Request, source: AuditContext["source"] = "webhook"): AuditContext {
    return {
        userId: subscription.userId?.toString() || 'system',
        userEmail: 'webhook@system',
        userName: 'System Webhook',
        tenantId: subscription.tenantId?.toString(),
        ipAddress: req.headers.get('x-forwarded-for') || 'webhook',
        userAgent: req.headers.get('user-agent') || 'Webhook',
        source,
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

**No public signature change.** The `AddItemToDbProps` / `UpdateItemFromDbProps` / `DeleteItemFromDbProps` interfaces are unchanged. Audit context is read internally via `getAuditContextFromRequestScope()` from `./audit`. Helpers that should not log (test fixtures, internal seeders, ad-hoc maintenance scripts) simply call from outside any request scope — `tryGetRequestContext()` returns `undefined`, the adapter returns `null`, and no DB write to `auditLogs` occurs. This is the natural state for code paths that do not run inside an API request.

**Modify `addItemToDb()` (Line ~173):**
```typescript
import { getAuditContextFromRequestScope, logAuditTrail } from "./audit";

export async function addItemToDb({
    category,
    data,
    models,
    modelKey,
}: AddItemToDbProps) {
    const actualModelKey = modelKey || category;
    // Capture audit context SYNCHRONOUSLY before any await — the framework's ALS
    // may exit before a fire-and-forget continuation runs.
    const auditContext = getAuditContextFromRequestScope();

    const insertItem = await insertDocument(models[actualModelKey], data);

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
}: UpdateItemFromDbProps) {
    const actualModelKey = modelKey || category;
    const auditContext = getAuditContextFromRequestScope();

    const oldDoc = auditContext
        ? await models[actualModelKey].findById(id).lean()
        : null;

    const updatedItem = await models[actualModelKey].findOneAndUpdate(
        { _id: id, ...filterValues },
        customUpdateField ? { [customUpdateField]: data } : data,
        { new: true }
    );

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
}: DeleteItemFromDbProps) {
    const actualModelKey = modelKey || category;
    const auditContext = getAuditContextFromRequestScope();

    const itemToDelete = auditContext
        ? await models[actualModelKey].findById(id).lean()
        : null;

    const deletedItem = await models[actualModelKey].findByIdAndDelete(id);

    if (auditContext && deletedItem && itemToDelete) {
        await logAuditTrail({
            action: 'delete',
            category,
            itemId: deletedItem._id,
            changes: {},
            previousValues: itemToDelete,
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
}: {
    operations: Array<any>;
    models: any;
}) {
    // Audit context is read by each inner helper from ALS; we only need to
    // attach a transactionId to the scope so all operations group together.
    const ctx = tryGetRequestContext();
    const transactionId = ctx
        ? `txn_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
        : undefined;
    if (ctx && transactionId) {
        ctx.state.set("audit.transactionId", transactionId);
        ctx.state.set("audit.isMainOperation", true); // first op only
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const results = [];

        for (let i = 0; i < operations.length; i++) {
            const op = operations[i];
            if (ctx && i > 0) ctx.state.set("audit.isMainOperation", false);

            if (op.type === "create") {
                results.push(await addItemToDb({ ...op, models }));
            } else if (op.type === "update") {
                results.push(await updateItemFromDb({ ...op, models }));
            } else if (op.type === "delete") {
                results.push(await deleteItemFromDb({ ...op, models }));
            }
        }

        await session.commitTransaction();
        return results;
    } catch (error) {
        await session.abortTransaction();
        throw error;
    } finally {
        session.endSession();
        if (ctx && transactionId) {
            ctx.state.delete("audit.transactionId");
            ctx.state.delete("audit.isMainOperation");
        }
    }
}
```

### Phase 3: API Route Integration (Pass Audit Context) — **OBSOLETE**

**No route file is modified by this plan.** API routes already enter the framework's ALS scope via `customApiHandler` when `routeConfig.auth` is set (per `API_MIDDLEWARE_FRAMEWORK.md` Phases 5–8). `authMiddleware`'s `before` hook projects `userToken`, `userTenant`, `tenantId`, `userTenantId` onto `ctx`. The DB helpers' internal `getAuditContextFromRequestScope()` call reads from that same `ctx` synchronously before each DB operation. No explicit `extractAuditContext` import, no thread-through, no per-route diff.

**Routes that intentionally have no auth and no audit context** (e.g. `/api/global/data`, exempt per `API_MIDDLEWARE_FRAMEWORK.md` Phase 7) will produce no audit log entries — `tryGetRequestContext()` returns `undefined` outside the framework scope, and even when a scope is entered without `authMiddleware`, the adapter returns `null` because `ctx.userTenant` is absent. This is the correct behavior — anonymous catalog reads do not warrant audit records.

### Phase 4: Lifecycle Hook Integration (Propagate Context) — **MOSTLY OBSOLETE**

**`runConfigActions` does NOT receive an `auditContext` parameter.** Lifecycle hooks run synchronously inside the API route's existing ALS scope; the same `getAuditContextFromRequestScope()` adapter reads the same `ctx` from the same store. No propagation needed.

**The one small change to `runConfigActions`** (in `packages/server-helpers/addValuesFromConfig.ts`): before invoking `cb`/`transactionCb` for `newItem`/`updateItem` hooks, set `ctx.state.set("audit.source", "hook")` on the active `RequestContext` (read via `tryGetRequestContext()`); restore the previous value (or delete the key) when the hook completes. This is the single mechanism by which the `source` field on the eventual audit record gets the value `"hook"` instead of the default `"api"`.

```typescript
// Inside runConfigActions, around the newItem/updateItem dispatch:
import { tryGetRequestContext } from "@moix197/next-server";

const ctx = tryGetRequestContext();
const previousSource = ctx?.state.get("audit.source");
if (ctx) ctx.state.set("audit.source", "hook");
try {
    // existing cb / transactionCb invocation, unchanged
    const result = await cb({ category, data, models });
    return { resultValues: result }; // matches the existing runConfigActions hook return shape
} finally {
    if (ctx) {
        if (previousSource === undefined) ctx.state.delete("audit.source");
        else ctx.state.set("audit.source", previousSource);
    }
}
```

The hook callers themselves remain unchanged — the source override is invisible to them. The DB helper picks up `"hook"` automatically.

### Phase 5: Webhook Event Logging

**Location:** `apps/base-app/src/app/api/webhooks/paypal/route.ts`

Webhooks are auth-exempt and do not naturally have a `ctx.userTenant`. To produce audit records for webhook-driven DB writes, the handler enters a synthetic request scope via `runWithRequestContext` from `@moix197/next-server` and seeds it with a webhook-style identity.

```typescript
import { runWithRequestContext, tryGetRequestContext } from "@moix197/next-server";

// Inside the webhook handler, after verifying the signature and parsing the event:
const seededCtx = {
    requestId: crypto.randomUUID(),
    method: req.method.toUpperCase(), // mirror buildInitialContext's normalization
    req,
    body: webhookPayload,
    searchParams: new URL(req.url).searchParams,
    startedAt: Date.now(),
    state: new Map<string, unknown>([
        ["audit.source", "webhook"],
        // Synthetic userTenant below — the DB helper's audit adapter expects userTenant
        // to derive userId/userEmail/userName/tenantId. We construct a minimal shape
        // sufficient for the adapter to read; downstream the audit record carries
        // "webhook" in its source field so consumers can distinguish it.
    ]),
    // userTenant constructed inline:
    userTenant: {
        _id: subscription.userId ?? "system",
        email: "paypal-webhook@system",
        name: "PayPal Webhook",
        tenantId: { _id: subscription.tenantId },
    },
    tenantId: subscription.tenantId?.toString(),
    userTenantId: subscription.userId?.toString(),
};

await runWithRequestContext(seededCtx as any, async () => {
    // All DB helpers called inside this scope pick up the seeded ctx via the
    // existing audit adapter — no new arg, no per-call wiring.
    await updateItemFromDb({
        id: subscription._id,
        category: 'subscriptions',
        data: updatedData,
        models: basicModels,
    });
});
```

The `extractAuditContextForWebhook` helper from Phase 1 is the convenience constructor for the synthetic `userTenant`/`tenantId` shape — webhook handlers call it to build the seed object, then pass it into `runWithRequestContext`.

### Phase 6: GDPR-Specific Features

**Location:** `apps/base-app/src/app/api/gdpr/export-user-data/route.ts`

**New endpoint for GDPR data export** — uses `routeConfig.auth` per the API middleware framework. Auth and audit context come from the chain; the handler reads them via `getRequestContext()`.

```typescript
// routeConfig (passed to customApiHandler)
{
    auth: {
        action: "read",
        systemRoles: ["owner", "user"],
        requiredPermissions: ["gdpr:read"], // gate the export behind an explicit RBAC permission
    },
}

// Handler
export async function POST(req: Request) {
    const ctx = getRequestContext();
    const { userToken, userTenant } = ctx;

    // Export all user data + audit logs
    const auditLogs = await exportUserAuditLogs(
        userToken.id,
        userTenant.tenantId._id
    );

    const userData = await exportUserCreatedData(userToken.id);

    return Response.json({
        err: false,
        data: { auditLogs, userData }
    });
}
```

**Location:** `apps/base-app/src/app/api/gdpr/delete-user-data/route.ts`

**New endpoint for GDPR right to erasure** — same `routeConfig.auth` pattern. The pre-deletion audit record is written by calling `logAuditTrail` directly with an `AuditContext` built from `getRequestContext()` via the same `getAuditContextFromRequestScope()` adapter used by the DB helpers — this guarantees the GDPR audit record is shaped identically to every other audit record.

```typescript
import { getAuditContextFromRequestScope, logAuditTrail } from "@moix197/db/server/audit";

export async function POST(req: Request) {
    // Auth handled by routeConfig.auth + authMiddleware
    const ctx = getRequestContext();
    const { userToken, userTenant } = ctx;

    // Log before deletion (the audit record will outlive the deleted user)
    const auditContext = getAuditContextFromRequestScope();
    if (auditContext) {
        await logAuditTrail({
            action: 'delete',
            category: 'gdpr',
            itemId: userToken.id,
            changes: {},
            auditContext,
        });
    }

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
1. `packages/db/server/crud.ts` - Inject audit logging into `addItemToDb`, `updateItemFromDb`, `deleteItemFromDb`, `addItemsWithTransaction`. Each helper reads `getAuditContextFromRequestScope()` internally; no signature change.
2. `packages/server-helpers/addValuesFromConfig.ts` - Around `newItem`/`updateItem` hook dispatch, set `ctx.state.set("audit.source", "hook")` on the active `RequestContext` (via `tryGetRequestContext()`) and restore it after the hook returns. No `auditContext` parameter added.
3. ~~`apps/base-app/src/app/api/create/route.ts`~~ — **no edit needed** (DB helpers read context from the framework's ALS).
4. ~~`apps/base-app/src/app/api/update/route.ts`~~ — **no edit needed.**
5. ~~`apps/base-app/src/app/api/delete/route.ts`~~ — **no edit needed.**
6. `apps/base-app/src/app/api/webhooks/paypal/route.ts` - Wrap DB-helper invocations inside `runWithRequestContext(seededCtx, ...)` from `@moix197/next-server` with `audit.source = "webhook"` on `state`. See Phase 5.
7. `apps/base-app/src/data/models/models.ts` - Register AuditLog model

### Step-by-Step Execution

**Phase 1: Core Infrastructure (Build Foundation)**
1. Create `AuditLog.model.ts` - Database schema
2. Create `packages/db/server/audit.ts` - Helper functions and types
3. Register model in `models.ts`

**Phase 2: Database Helper Integration (Single Injection Point)**
4. Modify `packages/db/server/crud.ts`:
   - **No public signature change.** Each helper reads `getAuditContextFromRequestScope()` from `./audit` synchronously before any await
   - Inject `logAuditTrail()` call in `addItemToDb()`, `updateItemFromDb()`, `deleteItemFromDb()` when adapter returns non-null
   - In `addItemsWithTransaction()`, attach `transactionId` and `isMainOperation` to the active `ctx.state` so each inner operation's audit record carries the grouping fields

**Phase 3: Lifecycle Hook Integration (Propagate Context)**
5. Modify `packages/server-helpers/addValuesFromConfig.ts`:
   - Around `newItem`/`updateItem` hook dispatch, set `ctx.state.set("audit.source", "hook")` on the active `RequestContext`; restore the previous value in `finally`
   - **No `auditContext` parameter, no `cb`/`transactionCb` signature change**

**Phase 4: API Route Integration (Extract Context) — OBSOLETE**
6. ~~Modify `apps/base-app/src/app/api/create/route.ts`~~ — **skipped.** DB helpers already see the route's ALS scope (established by the framework's auth middleware in `API_MIDDLEWARE_FRAMEWORK.md` Phases 5–8).
7. ~~Modify `apps/base-app/src/app/api/update/route.ts`~~ — **skipped.**
8. ~~Modify `apps/base-app/src/app/api/delete/route.ts`~~ — **skipped.**

**Phase 5: Webhook Integration (System Actions)**
9. Modify `apps/base-app/src/app/api/webhooks/paypal/route.ts`:
   - Build a synthetic `RequestContext` via `extractAuditContextForWebhook(subscription, req)` + minimal `state`/`userTenant`/`tenantId` fields
   - Wrap DB-helper calls inside `runWithRequestContext(seededCtx, async () => { /* ... */ })` from `@moix197/next-server`
   - `audit.source` on the resulting record is `"webhook"` (set on `state` during scope seeding)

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

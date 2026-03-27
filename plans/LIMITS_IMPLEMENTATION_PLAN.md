# Subscription Limits & Usage Tracking - Implementation Plan

## Overview

Implement a config-driven subscription limits and usage tracking system leveraging existing architecture patterns.

### Goals
- Enforce user count limits and free trial expiry (30 days with grace period)
- Use new PlanLimits and LimitOverrides collections for scalable limit management
- Track usage via lifecycle hooks (DRY, reusable)
- Progressive enforcement (UI warnings → API blocking)
- Leverage Relations collection (hybrid approach)
- Store trial data on Subscription model
- Use BullMQ + webhooks for trial expiry management

---

## Architecture

### Data Model Flow
```
Plan
  ↓ (via Relations + fromDbValues)
PlanLimits { planId, maxUsers: 5, maxStorageGB: 20, enableAI: false }

Subscription (enhanced)
  - appliedLimits (cached merge of PlanLimits + Overrides)
  - trialStartDate, trialEndDate, isTrial
  ↓ (via Relations)
LimitOverrides { tenantId, maxUsers: 8, enableAI: true }

Usage (enabled)
  - Tracks consumption per limitKey per tenant
```

### New Package: @moix197/limits
```
packages/limits/
├── package.json
├── src/
│   ├── limitsResolver.ts    # Merge PlanLimits + Overrides → appliedLimits
│   ├── usageTracking.ts     # Track/increment/decrement usage
│   ├── enforcement.ts       # checkLimit, enforceLimit functions
│   └── index.ts             # Exports
```

**Key Functions:**
- `getResolvedLimits(subscriptionId, models)` - Fetch PlanLimits + Overrides via Relations, merge, cache
- `incrementUsage(tenantId, limitKey, models)` - Increment Usage collection
- `checkSubscriptionLimits(tenantId, limitKey, increment, models)` - Check if operation allowed

---

## Implementation Phases

### Phase 1: Database Models & Package Setup (Week 1, Days 1-2)

#### 1.1 Create PlanLimits Model
**File:** `apps/base-app/src/data/models/PlanLimits.model.ts`

```typescript
import { Schema, model, models, Types } from "mongoose";

const planLimitsSchema = new Schema(
    {
        planId: {
            type: Types.ObjectId,
            ref: "Plan",
            required: true,
            index: true,
        },
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            index: true,
        },

        // Limit fields (flexible - add as needed)
        maxUsers: { type: Number, default: null },
        maxStorageGB: { type: Number, default: null },
        maxProjects: { type: Number, default: null },

        // Feature toggles
        enableAI: { type: Boolean, default: false },
        enableAnalytics: { type: Boolean, default: false },
        enableAPI: { type: Boolean, default: false },

        // Extensible meta for future limits
        customLimits: {
            type: Schema.Types.Mixed,
            default: () => ({}),
        },
    },
    { timestamps: true }
);

planLimitsSchema.index({ planId: 1 });

const PlanLimits = models.PlanLimits || model("PlanLimits", planLimitsSchema);
export default PlanLimits;
```

#### 1.2 Create LimitOverrides Model
**File:** `apps/base-app/src/data/models/LimitOverrides.model.ts`

```typescript
import { Schema, model, models, Types } from "mongoose";

const limitOverridesSchema = new Schema(
    {
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        subscriptionId: {
            type: Types.ObjectId,
            ref: "Subscription",
            index: true,
        },

        // Override fields (only include fields being overridden)
        maxUsers: { type: Number, default: null },
        maxStorageGB: { type: Number, default: null },
        maxProjects: { type: Number, default: null },
        enableAI: { type: Boolean, default: null },
        enableAnalytics: { type: Boolean, default: null },
        enableAPI: { type: Boolean, default: null },

        customLimits: {
            type: Schema.Types.Mixed,
            default: () => ({}),
        },

        reason: { type: String },
        grantedBy: { type: Types.ObjectId, ref: "UserTenant" },
        expiresAt: { type: Date, default: null },
    },
    { timestamps: true }
);

limitOverridesSchema.index({ tenantId: 1, subscriptionId: 1 });

const LimitOverrides = models.LimitOverrides || model("LimitOverrides", limitOverridesSchema);
export default LimitOverrides;
```

#### 1.3 Update Subscription Model
**File:** `apps/base-app/src/data/models/Subscription.model.ts`

Add after line 104:
```typescript
// Trial tracking
isTrial: { type: Boolean, default: false },
trialStartDate: { type: Date, default: null },
trialEndDate: { type: Date, default: null },
```

#### 1.4 Fix Usage Model Typo
**File:** `apps/base-app/src/data/models/Usage.ts`

Line 40: Change `used: { Number, default: 0 }` to:
```typescript
used: { type: Number, default: 0 },
```

#### 1.5 Enable Models in Registry
**File:** `apps/base-app/src/data/models/models.ts`

```typescript
import Usage from "./Usage";
import PlanLimits from "./PlanLimits.model";
import LimitOverrides from "./LimitOverrides.model";

const basicModels = {
    // ... existing models
    usage: Usage,
    planLimits: PlanLimits,
    limitOverrides: LimitOverrides,
};
```

#### 1.6 Create @moix197/limits Package
**Files to create:**
- `packages/limits/package.json`
- `packages/limits/src/limitsResolver.ts`
- `packages/limits/src/usageTracking.ts`
- `packages/limits/src/enforcement.ts`
- `packages/limits/src/index.ts`

---

### Phase 2: Configurations & Lifecycle Hooks (Week 1, Days 3-4)

#### 2.1 Create PlanLimits Config
**File:** `apps/base-app/src/data/config/planLimits.ts`

Standard config with CRUD forms for PlanLimits collection.

#### 2.2 Create LimitOverrides Config
**File:** `apps/base-app/src/data/config/limitOverrides.ts`

Standard config for override management (admin only).

#### 2.3 Create Central Limit Tracking Config
**File:** `apps/base-app/src/data/config/limitTracking.ts`

```typescript
export const limitTrackingConfig = {
    userTenants: { limitKey: "maxUsers", enabled: true },
    projects: { limitKey: "maxProjects", enabled: true },
    // Easily extensible
};

export function getLimitKeyForCategory(category: string): string | null {
    return limitTrackingConfig[category]?.limitKey || null;
}
```

#### 2.4 Add trackUsage Hook Type
**File:** `packages/server-helpers/addValuesFromConfig.ts`

Add to hookActions object:
```typescript
trackUsage: async (config, workingValues, user, getCb, models) => {
    const { incrementUsage } = await import("@moix197/limits");

    const tenantId = config.tenantIdField
        ? getByPath(workingValues, config.tenantIdField)
        : workingValues.tenantId;

    const operation = config.operation || "increment";

    if (operation === "increment") {
        await incrementUsage({
            tenantId: tenantId as string,
            limitKey: config.limitKey,
            increment: config.increment || 1,
            models,
        });
    } else if (operation === "decrement") {
        await incrementUsage({
            tenantId: tenantId as string,
            limitKey: config.limitKey,
            increment: -(config.decrement || 1),
            models,
        });
    }

    return { resultValues: workingValues };
},
```

#### 2.5 Update UserTenants Config
**File:** `apps/base-app/src/data/config/userTenants.ts`

Add to existing config:
```typescript
afterNew: [
    // ... existing hooks
    { type: "trackUsage", limitKey: "maxUsers", operation: "increment" },
],

afterDelete: [
    { type: "trackUsage", limitKey: "maxUsers", operation: "decrement" },
],
```

#### 2.6 Update Tenants Config - Resolve Limits on Creation
**File:** `apps/base-app/src/data/config/tenants.ts`

Update subscription creation hook to:
1. Use fromDbValues to fetch PlanLimits via Relations (hybrid approach)
2. Call `getResolvedLimits()` to merge with any overrides
3. Store in Subscription.appliedLimits
4. Set trial dates based on plan.trialDurationDays

---

### Phase 3: API Enforcement (Week 1, Day 5 - Week 2, Day 1)

#### 3.1 Update Accept Invite Route
**File:** `apps/base-app/src/app/api/acceptinvite/route.ts`

Before creating userTenant (after line ~60):
```typescript
import { checkSubscriptionLimits } from "@moix197/limits";

await checkSubscriptionLimits({
    tenantId: inviteItem?.tenantId?._id?.toString(),
    limitKey: "maxUsers",
    increment: 1,
    models: basicModels,
    throwOnExceed: true,
});
```

#### 3.2 Update Generate Workspace Invite Route
**File:** `apps/base-app/src/app/api/generateWorkspaceInvite/route.ts`

After auth check:
```typescript
import { checkSubscriptionLimits } from "@moix197/limits";

const limitCheck = await checkSubscriptionLimits({
    tenantId: tenantIdObj.tenantId,
    limitKey: "maxUsers",
    increment: 1,
    models: basicModels,
    throwOnExceed: false, // Return result instead of throwing
});

if (!limitCheck.allowed) {
    return {
        err: true,
        message: `User limit reached (${limitCheck.current}/${limitCheck.max}). Please upgrade your plan.`,
        value: {},
    };
}

// Show warning if approaching limit
if (limitCheck.isWarning) {
    // Add warning to response
}
```

#### 3.3 Update Create Route (Generic Enforcement)
**File:** `apps/base-app/src/app/api/create/route.ts`

After requireUserWithRole (around line ~50):
```typescript
import { getLimitKeyForCategory } from "@/data/config/limitTracking";
import { checkSubscriptionLimits } from "@moix197/limits";

const limitKey = getLimitKeyForCategory(body.category);
if (limitKey && activeTenantId) {
    await checkSubscriptionLimits({
        tenantId: activeTenantId,
        limitKey,
        increment: 1,
        models: basicModels,
        throwOnExceed: true,
    });
}
```

---

### Phase 4: Trial Management (Week 2, Days 2-3)

#### 4.1 Create BullMQ Trial Expiry Job
**File:** `packages/queue/src/jobs/trialExpiry.ts`

Job that runs every 6 hours:
- Find subscriptions where `isTrial=true` and `trialEndDate < now`
- Send warnings at 7 days before, 1 day before expiry
- Update tenant status to "frozen" on expiry
- Send email notifications using existing mailer system

Example structure:
```typescript
import { Queue, Worker } from "bullmq";
import { basicModels } from "@/data/models/models";

const connection = {
    host: process.env.REDIS_HOST || "localhost",
    port: parseInt(process.env.REDIS_PORT || "6379"),
};

export const trialExpiryQueue = new Queue("trialExpiry", { connection });

export async function scheduleTrialExpiryCheck() {
    await trialExpiryQueue.add(
        "checkTrials",
        {},
        {
            repeat: {
                pattern: "0 */6 * * *", // Every 6 hours
            },
        }
    );
}

export const trialExpiryWorker = new Worker(
    "trialExpiry",
    async (job) => {
        // Implementation: Check trials, send warnings, disable tenants
    },
    { connection }
);
```

#### 4.2 Start Worker
**File:** `apps/base-app/src/workers/index.ts` (create if doesn't exist)

```typescript
import { scheduleTrialExpiryCheck, trialExpiryWorker } from "@moix197/queue";

export async function startWorkers() {
    await scheduleTrialExpiryCheck();
    console.log("[Workers] Trial expiry worker started");
}

// Call from app startup
```

#### 4.3 Webhook Integration
Update existing payment webhooks (`apps/base-app/src/app/api/webhooks/paypal/route.ts`) to also update trial status immediately when subscriptions change.

---

### Phase 5: Frontend (Week 2, Days 4-5)

#### 5.1 Create Usage Widget
**File:** `packages/base-ui/src/components/usage/UsageWidget.tsx`

- Use `useDashboardData("usage", ...)` to fetch usage data
- Reuse existing Card, Progress, Badge components from shadcn
- Display current/max for each limit type

Example:
```typescript
"use client";

import { useDashboardData } from "@moix197/dashboard";
import { Card } from "../ui/card";
import { Progress } from "../ui/progress";

export function UsageWidget({ tenantId }: { tenantId: string }) {
    const [usage, setUsage] = useState(null);

    useDashboardData("usage", setUsage, false, null, { tenantId });

    // Render usage bars using existing components
}
```

#### 5.2 Create Trial Banner
**File:** `packages/base-ui/src/components/trial/TrialBanner.tsx`

- Use existing Alert/Banner component from shadcn
- Fetch trial status via API or useDashboardData
- Show countdown when < 7 days remaining

#### 5.3 Integrate into Dashboard Layout
**File:** `apps/base-app/src/app/dashboard/layout.tsx`

Add TrialBanner at top of layout.

---

### Phase 6: Seed Data (Week 3, Day 1)

#### 6.1 Create PlanLimits Seed Script
**File:** `apps/base-app/scripts/seedPlanLimits.ts`

Create PlanLimits records for default plans:
```typescript
const defaultPlanLimits = [
    {
        planId: FREE_TRIAL_PLAN_ID,
        maxUsers: 3,
        maxProjects: 2,
        maxStorageGB: 1,
        enableAI: false,
        enableAnalytics: false,
        enableAPI: false,
    },
    {
        planId: STARTER_PLAN_ID,
        maxUsers: 10,
        maxProjects: 50,
        maxStorageGB: 10,
        enableAI: false,
        enableAnalytics: true,
        enableAPI: true,
    },
    {
        planId: PRO_PLAN_ID,
        maxUsers: 50,
        maxProjects: -1, // Unlimited
        maxStorageGB: 100,
        enableAI: true,
        enableAnalytics: true,
        enableAPI: true,
    },
];
```

Create Relations linking Plan → PlanLimits.

#### 6.2 Migration Script (If Needed)
**File:** `apps/base-app/scripts/migrateExistingTenants.ts`

- Set trial dates on existing tenants (use createdAt + 30 days)
- Don't auto-disable (grandfather existing tenants)
- Backfill usage data (count existing users, projects)

---

## Testing Plan (Week 3, Days 2-3)

### Manual Testing Checklist
1. ✅ Create new tenant → Verify trial dates set, PlanLimits resolved
2. ✅ Add users up to limit → Verify usage incremented in Usage collection
3. ✅ Try to exceed limit → Verify error shown, creation blocked
4. ✅ Approach 80% limit → Verify warning shown in UI
5. ✅ Create LimitOverride for tenant → Verify limits extended
6. ✅ Wait for trial expiry (or manually set trialEndDate) → Verify warnings sent, tenant frozen
7. ✅ Upgrade plan → Verify limits updated, appliedLimits recalculated

### Automated Tests
- Unit tests for @moix197/limits package functions
- Integration tests for API routes with limit enforcement
- Test limit resolution (PlanLimits + Overrides merge)
- Test usage tracking via lifecycle hooks

---

## Environment Variables

Add to `.env`:
```env
# Limits & Trial
SYSTEM_DEFAULT_PLAN_ID=<free-trial-plan-id>
REDIS_HOST=localhost
REDIS_PORT=6379
```

---

## Key Design Decisions

### ✅ Leverages Existing Architecture
- Uses Relations collection (hybrid: Relations + direct refs)
- Config-driven via lifecycle hooks (trackUsage)
- Reuses shadcn/base-ui components
- Follows `requireUserWithRole` pattern for enforcement
- Uses `useDashboardData` for frontend data fetching

### ✅ Scalable Design
- PlanLimits collection = easy to add new limits without schema changes
- LimitOverrides = enterprise-ready per-tenant customization
- Central limitTracking config = see all tracked limits in one place
- @moix197/limits package = reusable across projects

### ✅ No Hardcoding
- Limit keys defined in PlanLimits records
- Tracking configured centrally in limitTracking.ts
- Enforcement checks config, not switch statements
- UI components fetch data generically

---

## Open Questions

1. **Relations Creation:** Should PlanLimits → Plan relations be created automatically via hooks, or manually during plan creation?

2. **Limit Resolution Caching:** Should we cache resolved limits in Subscription.appliedLimits indefinitely, or add TTL/invalidation logic?

3. **Override UI:** Do you want a basic admin page for setting overrides, or just seed data for now?

4. **Trial Email Templates:** Do you have existing email templates I should reference, or create new ones?

---

## Timeline Summary

**Week 1:** Foundation (Models, Package, Configs, Hooks)
**Week 2:** Enforcement & Trial (API Routes, BullMQ, Webhooks)
**Week 3:** Frontend & Polish (UI Components, Testing, Seed Data)

**Total Estimated Time:** 3 weeks

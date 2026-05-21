# Subscription Limits & Usage Tracking - Implementation Plan

> **Framework alignment (added 2026-05-21, via `API_MIDDLEWARE_FRAMEWORK.md` Phase 9):**
> This plan was written before the API middleware framework landed. The enforcement layer in Phase 3 has been reframed:
> - Originally: three routes (`/api/acceptinvite`, `/api/generateWorkspaceInvite`, `/api/create`) each call `checkSubscriptionLimits(...)` inline after their auth check.
> - Now: enforcement is a `usageLimitMiddleware` `MiddlewareModule<UsageLimitConfig>` registered via `routeConfig.usageLimit` on `customApiHandler`. Its `before` hook resolves the tenant + limit key from the request context (built by the `authMiddleware` `before` hook that runs first), calls `checkSubscriptionLimits(...)` from `@moix197/limits`, and throws a `UserFacingError` on limit hit. The error propagates through the framework's outer catch and yields the standard `{ err: true, message }` envelope.
> - The `trackUsage` lifecycle hook in Phase 2 is **unchanged** — usage tracking still runs from `afterNew`/`afterDelete` hooks via `runConfigActions`. Only the synchronous "check before allow" enforcement moves to middleware.
> - `/api/acceptinvite` is documented as **auth-exempt** in `API_MIDDLEWARE_FRAMEWORK.md` Phase 8 (auth bootstrap — caller is not yet a tenant member, uses `category: "invites"` for guard lookup). The middleware chain still runs on exempt routes; only `routeConfig.auth` is absent. `routeConfig.usageLimit` is still applicable and must resolve `tenantId` from the invite payload rather than from `ctx.userTenant`.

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
- `packages/limits/package.json` — `peerDependencies` includes `@moix197/next-server` (for `UserFacingError`, `MiddlewareModule`, `RequestContext` types used by the Phase 3 middleware module)
- `packages/limits/src/limitsResolver.ts`
- `packages/limits/src/usageTracking.ts`
- `packages/limits/src/enforcement.ts`
- `packages/limits/src/middleware/usageLimitMiddleware.ts` — `MiddlewareModule<UsageLimitConfig>` consumed via `routeConfig.usageLimit` (see Phase 3.0)
- `packages/limits/src/index.ts` — exports `getResolvedLimits`, `incrementUsage`, `checkSubscriptionLimits`, `usageLimitMiddleware`, `UsageLimitConfig` type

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

**Framework-aligned approach:** enforcement runs as a `MiddlewareModule<UsageLimitConfig>` registered via `routeConfig.usageLimit` on `customApiHandler`. No inline `checkSubscriptionLimits(...)` calls remain in any route handler — the route declares its policy and the chain runs it.

#### 3.0 `usageLimitMiddleware` module

**File:** `packages/limits/src/middleware/usageLimitMiddleware.ts`

```typescript
// MiddlewareModule<UsageLimitConfig> — wired by apps/base-app/src/lib/customApiHandler.ts
// via buildExtraModules when routeConfig.usageLimit is present.

import { UserFacingError } from "@moix197/next-server";
import type { MiddlewareModule, RequestContext } from "@moix197/next-server";
import { checkSubscriptionLimits } from "../enforcement";

export type UsageLimitConfig = {
    limitKey: "maxUsers" | "maxProjects" | "maxStorageGB" | string;
    increment?: number; // default 1
    // Tenant resolver — string shorthand or function. Mirrors the AuthConfig pattern.
    // Omit the field to read ctx.tenantId (auth-projected default); no string shorthand
    // for "ctx.tenantId" because it would be identical to omission and adds no semantic value.
    tenantIdFrom?:
        | "body.tenantId"
        | ((ctx: RequestContext) => string | undefined | Promise<string | undefined>);
    // Limit-key resolver — when the limit depends on the request body (e.g. /create's per-category lookup).
    limitKeyFrom?: (ctx: RequestContext) => string | null;
    // Optional models DI — defaults applied by customApiHandler.withUsageLimitDefaults.
    models?: any;
    // Optional: skip when the resolved tenantId is undefined (e.g. system-owner-only routes that may pre-date a tenant).
    skipWhenNoTenant?: boolean;
};

export const usageLimitMiddleware: MiddlewareModule<UsageLimitConfig> = {
    name: "usageLimit",
    async before(ctx, cfg) {
        // Resolve limit key — function form takes priority over static cfg.limitKey
        const limitKey = cfg.limitKeyFrom ? cfg.limitKeyFrom(ctx) : cfg.limitKey;
        if (!limitKey) return; // category not tracked → no-op

        // Resolve tenant — string shorthand, function, or ctx fallback
        let tenantId: string | undefined;
        if (typeof cfg.tenantIdFrom === "function") tenantId = await cfg.tenantIdFrom(ctx);
        else if (cfg.tenantIdFrom === "body.tenantId") tenantId = (ctx.body as any)?.tenantId;
        else tenantId = ctx.tenantId; // default: read from auth-projected ctx

        if (!tenantId) {
            if (cfg.skipWhenNoTenant) return;
            throw new UserFacingError("Missing tenantId for usage check");
        }

        const result = await checkSubscriptionLimits({
            tenantId,
            limitKey,
            increment: cfg.increment ?? 1,
            models: cfg.models,
            throwOnExceed: false,
        });

        if (!result.allowed) {
            // UserFacingError flows through composeMiddleware's outer catch
            // and yields the standard { err: true, message } envelope.
            throw new UserFacingError(
                `${limitKey} limit reached (${result.current}/${result.max}). Please upgrade your plan.`,
            );
        }

        // Stash result on ctx.state so downstream handlers / observability can read warnings.
        ctx.state.set("usageLimit.result", result);
    },
};
```

`customApiHandler.buildExtraModules` is extended once (in the same `feat(limits)` PR) to append `usageLimitMiddleware` when `routeConfig.usageLimit` is set, mirroring the existing `authMiddleware` wiring pattern. `customApiHandler.withUsageLimitDefaults` injects `models: basicModels` so the module never reads `process.env` or imports the app's model registry.

#### 3.1 `/api/acceptinvite` — usage limit only (route is auth-exempt)

**File:** `apps/base-app/src/app/api/acceptinvite/route.ts`

Auth remains inline (route is on the auth-bootstrap exemption list per `API_MIDDLEWARE_FRAMEWORK.md` Phase 8). The middleware chain still runs — `routeConfig.usageLimit` attaches without `routeConfig.auth`.

```typescript
// routeConfig
{
    usageLimit: {
        limitKey: "maxUsers",
        // Async resolver: look up the invite, return its tenantId. The bodyParse built-in
        // has already populated ctx.body, so the invite token is available.
        tenantIdFrom: async (ctx) => {
            const inviteToken = (ctx.body as any)?.inviteToken;
            if (!inviteToken) return undefined;
            const invite = await getDataFromDb({
                category: "invites",
                filter: { token: inviteToken },
                models: basicModels,
            });
            return invite?.tenantId?._id?.toString();
        },
    },
}
```

No code remains inside the handler that calls `checkSubscriptionLimits` — the chain has already enforced before the handler runs.

#### 3.2 `/api/generateWorkspaceInvite` — `auth` + `usageLimit`

**File:** `apps/base-app/src/app/api/generateWorkspaceInvite/route.ts`

Route uses `routeConfig.auth` (migrated in `API_MIDDLEWARE_FRAMEWORK.md` Phase 8). Add `routeConfig.usageLimit` alongside it:

```typescript
// routeConfig
{
    auth: {
        action: "create",
        systemRoles: ["owner", "user"],
        tenantRolesFrom: (ctx) =>
            (ctx.body as any)?.category === "tenant" ? [] : ["owner"],
        tenantIdFrom: (ctx) =>
            (ctx.body as any)?.activeTenant?._id || (ctx.body as any)?.data?.tenantId,
    },
    usageLimit: {
        limitKey: "maxUsers",
        // No tenantIdFrom — defaults to ctx.tenantId which authMiddleware projected.
    },
}
```

The previous inline behavior of "return warning when isWarning" moves to the handler reading `ctx.state.get("usageLimit.result")` and attaching `result.isWarning` to its response envelope when truthy. The limit-hit path is now a thrown `UserFacingError` rather than a hand-built `{ err, message, value }` object — the response shape is identical because `composeMiddleware`'s outer catch builds the same envelope.

#### 3.3 `/api/create` — generic enforcement via `limitKeyFrom`

**File:** `apps/base-app/src/app/api/create/route.ts`

Route uses `routeConfig.auth` (pilot — `API_MIDDLEWARE_FRAMEWORK.md` Phase 5). Add `routeConfig.usageLimit` with a `limitKeyFrom` resolver that uses the `limitTracking` config:

```typescript
// routeConfig
{
    auth: { /* existing — see Phase 5 of API_MIDDLEWARE_FRAMEWORK.md */ },
    usageLimit: {
        limitKey: "maxUsers", // default, ignored when limitKeyFrom returns a value
        limitKeyFrom: (ctx) => {
            const b = ctx.body as { category?: string } | null;
            return b?.category ? getLimitKeyForCategory(b.category) : null;
        },
        skipWhenNoTenant: true, // /create with body.category === "tenants" runs without an active tenant
    },
}
```

When `limitKeyFrom` returns `null`, the module's `before` hook returns immediately — categories not in `limitTracking` are not enforced, preserving the inline `if (limitKey && activeTenantId)` short-circuit verbatim.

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

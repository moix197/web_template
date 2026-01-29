# Free Trial Auto-Creation - Phased Implementation Plan

## Overview

Implement automatic free trial subscriptions for new tenants with phased rollout. Each phase is independently testable and can be deployed separately.

**Goal**: Every new tenant gets a configurable trial (default 30 days). When it expires, subscription is cancelled and tenant is frozen until upgrade.

**Key Design Decisions**:
- Integrate with existing subscription worker (no new worker)
- Store trial data in `meta` field (no schema changes - avoids bloat since only system free plan uses trials)

---

## Phase 1: Auto-Set Trial Data on Tenant Creation ✅ COMPLETE

**Implementation Notes:**
- ✅ Added `meta` field to Subscription.model.ts (Schema.Types.Mixed)
- ✅ Updated tenants.ts config to set trial data on new subscriptions

### What We're Doing
Update the tenant creation hook to automatically set trial dates in the subscription's `meta.trial` object using configurable duration from environment variables.

**Why `meta` field?** Only the system's free plan uses trials. Adding dedicated schema fields would mean 99%+ of subscriptions have 3 unused fields. The `meta` field (Schema.Types.Mixed) is perfect for sparse data like this.

### Files Modified
- `apps/base-app/src/data/config/tenants.ts` - Added meta.trial to staticValues
- `apps/base-app/src/data/models/Subscription.model.ts` - Added meta field to schema

### Changes
**Location**: Lines 56-110 (the afterNew hook that creates subscriptions)

**Current staticValues** (line 67):
```typescript
staticValues: {
    status: "active",
    tenantId: process.env.SYSTEM_TENANT_ID,
    parentModel: "tenants",
    ownerType: "tenant",
    planId: process.env.SYSTEM_DEFAULT_PLAN_ID,
},
```

**Update to**:
```typescript
staticValues: {
    status: "active",
    tenantId: process.env.SYSTEM_TENANT_ID,
    parentModel: "tenants",
    ownerType: "tenant",
    planId: process.env.SYSTEM_DEFAULT_PLAN_ID,
    // NEW: Trial tracking in meta field (sparse data - only free plan uses this)
    meta: {
        trial: {
            isTrial: true,
            startDate: new Date(),
            endDate: new Date(
                Date.now() +
                (parseInt(process.env.TRIAL_DURATION_DAYS || '30') * 24 * 60 * 60 * 1000)
            )
        }
    }
},
```

### Testing Phase 1
1. ✅ Create a new tenant via signup flow
2. ✅ Check the database - verify the subscription has:
   - `meta.trial.isTrial: true`
   - `meta.trial.startDate: <today's date>`
   - `meta.trial.endDate: <30 days from today>` (or custom TRIAL_DURATION_DAYS)
3. ✅ Verify all other subscription fields are still populated correctly (planName, price, limits, etc.)

### Success Criteria
- ✅ New tenants automatically get trial subscriptions
- ✅ Trial data is stored in meta.trial object
- ✅ Trial dates are configurable via env var
- ✅ Existing subscription creation logic still works

### Rollback Plan
Remove the `meta` object from staticValues.

---

## Phase 2: Add Trial Expiry to Subscription Worker ✅ COMPLETE

**Implementation Notes:**
- ✅ Added `expireTrials` function with refactored architecture
- ✅ Used dependency injection (sendEmails passed via deps instead of import)
- ✅ Used helper functions (updateItemFromDb, getDataFromDb) for database operations
- ✅ Extracted email body generators (generateTrialExpiredEmailBody, generateTrialWarningEmailBody, isInWarningWindow)
- ✅ Used calculateDaysBetween helper for date calculations
- ✅ Added query builder pattern (getTrialSubscriptionsQuery in subscriptionQueries.ts)
- ✅ Follows same pattern as other lifecycle functions for consistency

### What We're Doing
Add trial expiry logic to the existing subscription worker instead of creating a new worker. This leverages the existing infrastructure and keeps all subscription lifecycle logic in one place.

### Files Modified
- `packages/payments/src/helpers/subscriptionLifecycle.ts` - Added expireTrials function and helper functions
- `packages/payments/src/helpers/subscriptionQueries.ts` - Added getTrialSubscriptionsQuery

### Code to Add

**File**: `packages/payments/src/helpers/subscriptionLifecycle.ts`

Add new function at the end of the file:

**Design Note**: We use `meta.trial.expiredAt` flag for:
- **Idempotency**: Prevents duplicate processing if job retries or runs multiple times
- **Analytics**: Track "how long after expiry did user upgrade?"
- **State clarity**: Distinguishes "will expire" from "has been processed"

<details>
<summary>Click to expand expireTrials function code</summary>

```typescript
/**
 * Expire trial subscriptions
 *
 * Finds expired trials and:
 * 1. Sends warning emails (configurable days before expiry)
 * 2. Cancels subscription and freezes tenant when trial expires
 *
 * @param deps - Dependencies (models, email, etc.)
 */
export async function expireTrials(deps: any) {
    const { models } = deps;
    console.log("[TrialExpiry] Starting trial expiry check...");

    try {
        const { sendEmail } = await import("@moix197/mailer");

        const now = new Date();
        const warningDays = parseInt(process.env.TRIAL_WARNING_DAYS || '7');
        const warningThreshold = new Date(Date.now() + warningDays * 24 * 60 * 60 * 1000);

        // Find all active trial subscriptions using meta field
        const trialSubscriptions = await models.subscriptions
            .find({
                'meta.trial.isTrial': true,
                status: { $in: ["active", "pending"] },
            })
            .populate("parent_id") // Populate tenant
            .lean();

        console.log(`[TrialExpiry] Found ${trialSubscriptions.length} trial subscriptions`);

        let warningsSent = 0;
        let subscriptionsCancelled = 0;
        let tenantsFrozen = 0;

        for (const subscription of trialSubscriptions) {
            const trialEndDate = new Date(subscription.meta?.trial?.endDate);

            // Skip if already processed (idempotency check)
            if (subscription.meta?.trial?.expiredAt) {
                console.log(`[TrialExpiry] Subscription ${subscription._id} already processed, skipping`);
                continue;
            }

            // Case 1: Trial has expired - cancel subscription and freeze tenant
            if (trialEndDate < now) {
                console.log(
                    `[TrialExpiry] Trial expired for subscription ${subscription._id} (tenant: ${subscription.parent_id._id})`
                );

                // Update subscription status to cancelled + mark as processed
                await models.subscriptions.findByIdAndUpdate(subscription._id, {
                    status: "cancelled",
                    cancelAt: now,
                    $set: {
                        'meta.trial.expiredAt': now  // Idempotency flag + analytics
                    }
                });
                subscriptionsCancelled++;

                // Freeze tenant (set isActive = false)
                await models.tenants.findByIdAndUpdate(subscription.parent_id._id, {
                    isActive: false,
                });
                tenantsFrozen++;

                // Send trial expired email
                try {
                    await sendEmail({
                        to: subscription.billToDisplay.email,
                        subject: "Your free trial has expired",
                        template: "custom",
                        body: `
                            <div style="font-family: sans-serif; padding: 20px;">
                                <h2>Your Free Trial Has Expired</h2>
                                <p>Hi ${subscription.billToDisplay.name},</p>
                                <p>Your ${warningDays}-day free trial for ${subscription.parent_id.name} has expired.</p>
                                <p>To continue using your workspace, please upgrade to a paid plan.</p>
                                <a href="${process.env.NEXT_PUBLIC_APP_URL}/dashboard/${subscription.parent_id.slug}/tenants/${subscription.parent_id._id}"
                                   style="background:#3b82f6;color:white;padding:12px 24px;text-decoration:none;border-radius:8px;display:inline-block;margin-top:16px;">
                                    Upgrade Now
                                </a>
                                <p style="margin-top: 24px; color: #666; font-size: 14px;">
                                    If you have any questions, please contact our support team.
                                </p>
                            </div>
                        `,
                    });
                } catch (emailError) {
                    console.error(`[TrialExpiry] Failed to send expiry email:`, emailError);
                    // Don't throw - email failure shouldn't block cancellation
                }

                console.log(`[TrialExpiry] Cancelled subscription and froze tenant ${subscription.parent_id._id}`);
            }
            // Case 2: Trial expires in N days - send warning email
            else if (trialEndDate < warningThreshold && trialEndDate > now) {
                const daysRemaining = Math.ceil(
                    (trialEndDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
                );

                // Only send if within warning window (±1 day buffer for 15-minute job interval)
                if (daysRemaining >= (warningDays - 1) && daysRemaining <= (warningDays + 1)) {
                    console.log(
                        `[TrialExpiry] Sending ${warningDays}-day warning for subscription ${subscription._id}`
                    );

                    try {
                        await sendEmail({
                            to: subscription.billToDisplay.email,
                            subject: `Your free trial expires in ${warningDays} days`,
                            template: "custom",
                            body: `
                                <div style="font-family: sans-serif; padding: 20px;">
                                    <h2>Your Free Trial Expires Soon</h2>
                                    <p>Hi ${subscription.billToDisplay.name},</p>
                                    <p>Your free trial for ${subscription.parent_id.name} will expire in <strong>${daysRemaining} days</strong> on ${trialEndDate.toLocaleDateString()}.</p>
                                    <p>Upgrade now to continue enjoying all features without interruption.</p>
                                    <a href="${process.env.NEXT_PUBLIC_APP_URL}/dashboard/${subscription.parent_id.slug}/tenants/${subscription.parent_id._id}"
                                       style="background:#3b82f6;color:white;padding:12px 24px;text-decoration:none;border-radius:8px;display:inline-block;margin-top:16px;">
                                        View Plans & Upgrade
                                    </a>
                                    <p style="margin-top: 24px; color: #666; font-size: 14px;">
                                        Questions? Contact our support team.
                                    </p>
                                </div>
                            `,
                        });
                        warningsSent++;
                    } catch (emailError) {
                        console.error(`[TrialExpiry] Failed to send warning email:`, emailError);
                        // Don't throw - continue processing other subscriptions
                    }
                }
            }
        }

        console.log(
            `[TrialExpiry] Job complete - Warnings sent: ${warningsSent}, Subscriptions cancelled: ${subscriptionsCancelled}, Tenants frozen: ${tenantsFrozen}`
        );

        return {
            success: true,
            warningsSent,
            subscriptionsCancelled,
            tenantsFrozen,
        };
    } catch (error) {
        console.error("[TrialExpiry] Error processing trial expiry:", error);
        throw error; // BullMQ will retry
    }
}
```

</details>

### Testing Phase 2 (Manual)

**Test Scenario 1: Expired Trial**
1. ✅ Create a test tenant (or use existing)
2. ✅ Manually update its subscription in database:
   ```javascript
   db.subscriptions.updateOne(
       { parent_id: ObjectId("<tenant-id>") },
       {
           $set: {
               'meta.trial': {
                   isTrial: true,
                   startDate: new Date("2024-11-01"),
                   endDate: new Date("2024-11-15") // Past date
               },
               status: "active"
           }
       }
   );
   ```
3. ✅ Manually trigger the worker (create test script or API endpoint):
   ```typescript
   import { expireTrials } from "@/packages/payments/src/helpers/subscriptionLifecycle";

   // Trigger manually
   await expireTrials({ models: basicModels });
   ```
4. ✅ Verify:
   - Subscription status changed to "cancelled"
   - Tenant isActive changed to false
   - Email sent to tenant owner

**Test Scenario 2: Warning Email (N days before)**
1. ✅ Update subscription `meta.trial.endDate` to N days from now (matching TRIAL_WARNING_DAYS)
2. ✅ Trigger worker manually
3. ✅ Verify warning email sent

**Test Scenario 3: Active Trial (not near expiry)**
1. ✅ Update subscription `meta.trial.endDate` to 20 days from now
2. ✅ Trigger worker manually
3. ✅ Verify nothing happens (no email, no status change)

### Success Criteria
- ✅ Worker compiles without errors
- ✅ Manual execution works for all 3 test scenarios
- ✅ Emails are sent correctly
- ✅ Database updates work as expected
- ✅ Queries using `meta.trial.isTrial` work correctly

### Rollback Plan
Simply don't proceed to Phase 3 (don't register the worker yet).

---

## Phase 3: Integrate with Existing Subscription Worker ✅ COMPLETE

**Implementation Notes:**
- ✅ Imported expireTrials function in subscriptionWorkers.ts
- ✅ Added "expire-trials" case to switch statement
- ✅ Scheduled recurring job (every 15 minutes)
- ✅ Fixed TypeScript error by adding "expire-trials" to SubscriptionJobData type union
- ✅ Worker successfully integrated and running

### What We're Doing
Add trial expiry logic to the existing subscription worker by adding a new job type and scheduling it.

### Files Modified
1. `packages/payments/src/workers/subscriptionWorkers.ts` - Added import, switch case, and recurring job
2. `packages/queue/src/types.ts` - Added "expire-trials" to SubscriptionJobData type

### Changes

**Step 1**: Import the `expireTrials` function

At the top of `subscriptionWorkers.ts`, update imports:
```typescript
import {
    cancelExpiredSubscriptions,
    activateScheduledSubscriptions,
    cancelPayPalSubscriptionsBeforeExpiry,
    expireTrials,  // ← ADD THIS
} from "../helpers/subscriptionLifecycle";
```

**Step 2**: Add case to switch statement

In the `subscriptionProcessor` function (around line 50), add new case:
```typescript
switch (jobType) {
    case "cancel-expired":
        result = await cancelExpiredSubscriptions(deps);
        break;

    case "activate-scheduled":
        result = await activateScheduledSubscriptions(deps);
        break;

    case "cancel-paypal":
        result = await cancelPayPalSubscriptionsBeforeExpiry(deps);
        break;

    // NEW: Handle trial expiry
    case "expire-trials":
        result = await expireTrials(deps);
        break;

    default:
        throw new Error(`Unknown job type: ${jobType}`);
}
```

**Step 3**: Schedule the job

In `initializeSubscriptionWorkers` function (after the existing jobs, around line 145), add:
```typescript
// Job 4: Expire trial subscriptions
await QueueManager.addRecurringJob(
    QUEUE_NAMES.SUBSCRIPTION,
    "expire-trials",
    {
        jobType: "expire-trials",
        tenantId: systemTenantId,
    },
    cronPattern // Same as other jobs (every 15 minutes)
);

console.log(
    `[SubscriptionWorkers] Scheduled expire-trials job (${cronPattern})`
);
```

### Testing Phase 3

1. ✅ Restart server
2. ✅ Check console logs - should see: "Scheduled expire-trials job"
3. ✅ Check BullMQ status at `/api/health/queue`
4. ✅ Verify `expire-trials` recurring job exists alongside other subscription jobs
5. ✅ Wait for next scheduled run (every 15 minutes) or trigger manually
6. ✅ Monitor console logs for `[TrialExpiry]` messages

### Success Criteria
- ✅ `expire-trials` job is scheduled on startup
- ✅ Job runs every 15 minutes (same as other subscription jobs)
- ✅ Job processes trials correctly (check logs for results)
- ✅ No errors in worker execution

### Rollback Plan
Remove the three additions (import, case, job scheduling) from subscriptionWorkers.ts.

---

## Phase 4: Handle Mid-Trial Upgrades ⏱️ 15 minutes

### What We're Doing
When a user upgrades to a paid plan during their trial, we need to:
1. Set `meta.trial.isTrial = false` so the expiry worker ignores it
2. Keep trial dates for record-keeping/analytics
3. Unfreeze tenant if it was frozen

### Files to Modify
- `apps/base-app/src/app/api/webhooks/paypal/route.ts`

### Changes

**Location**: Find the `BILLING.SUBSCRIPTION.ACTIVATED` case (around line 100-200)

**Add this logic after the subscription status is updated**:

```typescript
case "BILLING.SUBSCRIPTION.ACTIVATED": {
    // ... existing code to update subscription status to "active"

    // NEW: Clear trial flag on upgrade (keep dates for analytics)
    if (subscription.meta?.trial?.isTrial) {
        await basicModels.subscriptions.findByIdAndUpdate(subscription._id, {
            $set: {
                'meta.trial.isTrial': false
                // Keep meta.trial.startDate and meta.trial.endDate for historical records
            }
        });
        console.log(`[Webhook] Cleared trial flag for subscription ${subscription._id} (user upgraded)`);
    }

    // NEW: Unfreeze tenant if it was frozen
    const tenant = await basicModels.tenants.findById(subscription.parent_id);
    if (tenant && tenant.isActive === false) {
        await basicModels.tenants.findByIdAndUpdate(tenant._id, {
            isActive: true,
        });
        console.log(`[Webhook] Unfroze tenant ${tenant._id} after subscription upgrade`);
    }

    // ... rest of existing code
}
```

### Testing Phase 4

**Test Scenario 1: Upgrade During Active Trial**
1. ✅ Create a test tenant with active trial
2. ✅ Upgrade to paid plan via PayPal
3. ✅ Check database - verify `meta.trial.isTrial: false` but trial dates still exist
4. ✅ Verify tenant remains active (isActive: true)

**Test Scenario 2: Upgrade After Trial Expired (Tenant Frozen)**
1. ✅ Create a test tenant with expired trial
2. ✅ Let worker freeze the tenant (isActive: false)
3. ✅ Upgrade to paid plan via PayPal
4. ✅ Verify tenant is unfrozen (isActive: true)
5. ✅ Verify `meta.trial.isTrial: false`

### Success Criteria
- ✅ Trial flag is cleared on upgrade
- ✅ Trial dates are preserved
- ✅ Frozen tenants are unfrozen
- ✅ Active tenants remain active

### Rollback Plan
Remove the added code from the webhook handler.

---

## Phase 5: Environment Variables ⏱️ 5 minutes

### What We're Doing
Add environment variables for configurable trial duration and warning days.

### Files to Modify
- `.env.example`
- `.env`

### Changes

Add to both files:
```env
# Trial Configuration
TRIAL_DURATION_DAYS=30
TRIAL_WARNING_DAYS=7
```

### Testing Phase 5
1. ✅ Create new tenant → Verify trial duration matches env var
2. ✅ Change `TRIAL_DURATION_DAYS=14` → New tenants get 14-day trials
3. ✅ Change `TRIAL_WARNING_DAYS=3` → Warnings sent 3 days before expiry

### Success Criteria
- ✅ Trial duration respects env var
- ✅ Warning timing respects env var
- ✅ Defaults to 30 days / 7 days if not set

### Rollback Plan
Remove the env vars (defaults will be used: 30 days / 7 days).

---

## Testing All Phases Together

After all phases are complete, run this end-to-end test:

1. ✅ **Create new tenant** → Verify trial subscription created with `meta.trial` object
2. ✅ **Wait N days** (or manually set `meta.trial.endDate` to N days from now) → Verify warning email sent
3. ✅ **Wait until expiry** (or manually set `meta.trial.endDate` to past) → Verify:
   - Subscription cancelled
   - Tenant frozen
   - Expiry email sent
4. ✅ **Upgrade frozen tenant** → Verify:
   - Tenant unfrozen
   - `meta.trial.isTrial: false`
   - Trial dates preserved
5. ✅ **Create another tenant and upgrade immediately** → Verify trial flag cleared

---

## Deployment Strategy

### Phase-by-Phase Deployment
- **Phase 1**: Tenant creation with meta.trial (low risk)
- **Phase 2**: Test worker locally first
- **Phase 3**: Deploy worker (automatic processing)
- **Phase 4**: Deploy webhook updates
- **Phase 5**: Add environment variables

### Rollback Safety
Each phase can be rolled back independently without affecting previous phases.

---

## Summary

| Phase | Time | Risk | Can Deploy Separately? |
|-------|------|------|----------------------|
| 1. Tenant Creation (meta.trial) | 20min | Low | ✅ Yes |
| 2. Add expireTrials Function | 45min | Low | ✅ Yes (test only) |
| 3. Integrate with Worker | 15min | Low | ✅ Yes |
| 4. Webhook Updates | 15min | Low | ✅ Yes |
| 5. Environment Variables | 5min | Low | ✅ Yes |

**Total Time**: ~2 hours

**Benefits of This Approach**:
- ✅ **No schema changes** - Uses existing `meta` field (avoids bloat)
- ✅ **Sparse storage** - Only system free plan stores trial data
- ✅ **MongoDB best practice** - Mixed field for optional/sparse data
- ✅ Reuses existing subscription worker infrastructure
- ✅ Consistent with existing patterns (job types + switch statement)
- ✅ Runs every 15 minutes (same as other subscription jobs)
- ✅ No new worker registration needed
- ✅ Easy to rollback if issues arise
- ✅ Can pause between phases for review

---

## Ready to Start?

When you're ready, just say **"Let's start Phase 1"** and we'll implement the tenant creation updates together!

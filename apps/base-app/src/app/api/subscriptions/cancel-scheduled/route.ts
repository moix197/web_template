import { requireSystemTenantId } from "@/lib/systemTenant";
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { serverT } from "@moix197/i18n/server";
import { UserFacingError, getRequestContext } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { getDataFromDb, deleteItemFromDb, updateItemFromDb } from "@moix197/db/server";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { isObjectIdString } from "@moix197/helpers";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import type { CheckoutSessionDoc, SubscriptionDoc } from "@moix197/payments/server";
import { withPlanChangeLock } from "@/lib/planChangeLock";
import { parseRequestBody } from "@/lib/parseRequestBody";
import { activeTenantIdFromBody, requireRouteTenantId } from "@/lib/routeContext";
import { z } from "zod";

// activeTenant is read only by tenantIdFrom (raw body); the handler uses ctx.tenantId.
const cancelScheduledBody = z.object({
    subscriptionId: z.string().refine(isObjectIdString),
});

/** `subscriptions` row as read (lean, so the activation date is a `Date`). */
type ScheduledSubscriptionRow = Omit<SubscriptionDoc, "scheduledActivationDate"> & {
    scheduledActivationDate?: Date | null;
};

interface CancelScheduledResponse {
    err?: boolean;
    message: string;
}

async function cancelScheduledSubscription(): Promise<CancelScheduledResponse> {
    const ctx = getRequestContext();
    // A missing / non-ObjectId id (or a null / non-object body) answers 400 errors.invalidId, as before.
    const { subscriptionId } = parseRequestBody(
        cancelScheduledBody,
        ctx.body,
        () => ({ key: "errors.invalidId", statusCode: 400 }),
    );

    const systemTenantId = requireSystemTenantId();
    // Tenant of the membership the auth middleware verified (resolved from
    // body.activeTenant._id via tenantIdFrom) — never the raw body value.
    const userTenantId = requireRouteTenantId(ctx);

    const activeRows = await getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: { tenantId: systemTenantId, parent_id: userTenantId, status: "active" },
        models: basicModels,
    });
    const cancel = () => cancelScheduledPlan({ subscriptionId, systemTenantId, userTenantId });
    // Without an active plan there is no end date the scheduled one must agree with.
    const active = activeRows?.[0];
    return active ? withPlanChangeLock(active._id.toString(), systemTenantId, cancel) : cancel();
}

interface CancelScheduledPlan {
    subscriptionId: string;
    systemTenantId: string;
    userTenantId: string;
}

async function cancelScheduledPlan({ subscriptionId, systemTenantId, userTenantId }: CancelScheduledPlan): Promise<CancelScheduledResponse> {
    // 2. SECURITY: Verify subscription exists and belongs to this tenant
    const subscriptions = await getDataFromDb<ScheduledSubscriptionRow>({
        category: "subscriptions",
        data: {
            _id: subscriptionId,
            tenantId: systemTenantId,
            parent_id: userTenantId,
        },
        models: basicModels,
    });

    const subscription = subscriptions?.[0];
    if (!subscription) {
        throw new UserFacingError({ key: "errors.subscriptionNotFound", statusCode: 404 });
    }

    // 3. SECURITY: ONLY allow canceling scheduled subscriptions
    if (subscription.status !== "scheduled") {
        throw new UserFacingError({ key: "errors.subscriptionCannotCancelStatus", args: { status: subscription.status }, statusCode: 409 });
    }

    // 4. GRACE PERIOD: Calculate time until scheduled activation
    const scheduledDate = subscription.scheduledActivationDate;
    if (scheduledDate) {
        const now = new Date();
        const hoursUntilActivation =
            (scheduledDate.getTime() - now.getTime()) / (1000 * 60 * 60);

        if (hoursUntilActivation < 48) {
            throw new UserFacingError({ key: "errors.subscriptionCancelWindowExpired", args: { hours: Math.round(hoursUntilActivation) }, statusCode: 409 });
        }
    }

    // 5. RESTORE: Find active subscription and clear cancelAt
    const activeSubscriptions = await getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: {
            tenantId: systemTenantId,
            parent_id: userTenantId,
            status: "active",
            cancelAt: { $exists: true, $ne: null },
        },
        models: basicModels,
    });

    const activeSubscription = activeSubscriptions?.[0];
    // Cancelled at the provider as well: nobody bills it any more, so it still ends.
    const planKept = activeSubscription ? await keepActivePlan(activeSubscription, systemTenantId) : false;
    if (activeSubscription && planKept) {
        // The plan stays: a failed pre-expiry provider cancellation is no longer owed.
        if (activeSubscription.meta?.pendingProviderCancel) {
            await updateItemFromDb({
                category: "subscriptions",
                id: activeSubscription._id.toString(),
                data: {},
                customUpdateField: { $unset: { "meta.pendingProviderCancel": "" } },
                models: basicModels,
                filterValues: { tenantId: systemTenantId, status: "active" },
            });
        }

        // Broadcast active subscription update to tenant owner
        await secureBroadcast({
            event: "category:itemUpdated",
            category: "subscriptions",
            itemId: activeSubscription._id.toString(),
            tenantId: userTenantId,
        });

        console.log(
            `Cleared cancelAt on active subscription ${activeSubscription._id} - user retains access`
        );
    }

    // 6. CLEANUP: Delete related checkout sessions (if any)
    const relatedCheckoutSessions = await getDataFromDb<CheckoutSessionDoc>({
        category: "checkoutSessions",
        data: {
            tenantId: systemTenantId,
            targetModel: "Subscription",
            targetId: subscription._id,
        },
        models: basicModels,
    });

    const firstRelatedSession = relatedCheckoutSessions?.[0];
    if (firstRelatedSession) {
        for (const session of relatedCheckoutSessions) {
            await deleteItemFromDb({
                category: "checkoutSessions",
                id: session._id.toString(),
                models: basicModels,
                filterValues: { tenantId: systemTenantId },
            });
        }
        console.log(
            `Deleted ${relatedCheckoutSessions.length} related checkout session(s)`
        );

        // Broadcast once after all deletions - frontend will refetch
        await secureBroadcast({
            event: "category:itemDeleted",
            category: "checkoutSessions",
            itemId: firstRelatedSession._id.toString(),
            tenantId: userTenantId,
        });
    }

    // 7. DELETE: Remove the scheduled subscription
    await deleteItemFromDb({
        category: "subscriptions",
        id: subscription._id.toString(),
        models: basicModels,
        // Never delete one that was activated in the meantime
        filterValues: { tenantId: systemTenantId, status: "scheduled" },
    });

    // 8. BROADCAST: Notify tenant owner to refresh data
    await secureBroadcast({
        event: "category:itemDeleted",
        category: "subscriptions",
        itemId: subscription._id.toString(),
        tenantId: subscription.parent_id.toString(),
    });

    const key = activeSubscription && !planKept ? "success.scheduledSubscriptionCanceledPlanEnds" : "success.scheduledSubscriptionCanceled";
    return { message: serverT(key, { planName: subscription.planName }) };
}

/** Clears the end date of the active plan; false when its provider subscription is cancelled, also at this very moment. */
async function keepActivePlan(active: SubscriptionDoc, systemTenantId: string): Promise<boolean> {
    if (active.paypalCancelledAt) return false;
    const write = await updateItemFromDb({
        category: "subscriptions",
        id: active._id.toString(),
        data: { cancelAt: null },
        models: basicModels,
        filterValues: { tenantId: systemTenantId, paypalCancelledAt: null },
    });
    return readProperty(write, "matchedCount") !== 0;
}

export const POST = apiHandler(
    { POST: cancelScheduledSubscription },
    {
        auth: {
            action: "delete",
            // A workspace owner is an ordinary system user: the workspace
            // permission below decides who may do this.
            systemRoles: ["owner", "user"],
            requiredPermissions: ["subscriptions:delete"],
            // Membership is checked against the workspace the request acts on
            // (same source as /api/payments/subscription); the handler reads ctx.tenantId.
            tenantIdFrom: activeTenantIdFromBody,
        },
    },
);

import { requireSystemTenantId } from "@/lib/systemTenant";
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { serverT } from "@moix197/i18n/server";
import { UserFacingError, getRequestContext } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { getDataFromDb, deleteItemFromDb, updateItemFromDb } from "@moix197/db/server";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { isObjectIdString } from "@moix197/helpers";
import type { CheckoutSessionDoc, SubscriptionDoc } from "@moix197/payments/server";
import { parseRequestBody } from "@/lib/parseRequestBody";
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
    const userTenantId = ctx.tenantId as string;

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

    if (!subscriptions || subscriptions.length === 0) {
        throw new UserFacingError({ key: "errors.subscriptionNotFound", statusCode: 404 });
    }

    const subscription = subscriptions[0];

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

    if (activeSubscriptions && activeSubscriptions.length > 0) {
        await updateItemFromDb({
            category: "subscriptions",
            id: activeSubscriptions[0]._id.toString(),
            data: {
                cancelAt: null, // Clear the cancellation date
            },
            models: basicModels,
            filterValues: { tenantId: systemTenantId },
        });

        // Broadcast active subscription update to tenant owner
        await secureBroadcast({
            event: "category:itemUpdated",
            category: "subscriptions",
            itemId: activeSubscriptions[0]._id.toString(),
            tenantId: userTenantId,
        });

        console.log(
            `Cleared cancelAt on active subscription ${activeSubscriptions[0]._id} - user retains access`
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

    if (relatedCheckoutSessions && relatedCheckoutSessions.length > 0) {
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
            itemId: relatedCheckoutSessions[0]._id.toString(),
            tenantId: userTenantId,
        });
    }

    // 7. DELETE: Remove the scheduled subscription
    await deleteItemFromDb({
        category: "subscriptions",
        id: subscription._id.toString(),
        models: basicModels,
        filterValues: { tenantId: systemTenantId },
    });

    // 8. BROADCAST: Notify tenant owner to refresh data
    await secureBroadcast({
        event: "category:itemDeleted",
        category: "subscriptions",
        itemId: subscription._id.toString(),
        tenantId: subscription.parent_id.toString(),
    });

    return {
        message: serverT("success.scheduledSubscriptionCanceled", { planName: subscription.planName }),
    };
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
            tenantIdFrom: (ctx) => {
                const id = (ctx.body as { activeTenant?: { _id?: unknown } } | null)
                    ?.activeTenant?._id;
                return typeof id === "string" ? id : undefined;
            },
        },
    },
);

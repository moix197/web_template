import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { basicModels } from "@/data/models/models";
import { requireUserWithRole } from "@moix197/web_auth";
import { getDataFromDb, deleteItemFromDb, updateItemFromDb } from "@moix197/db/server";
import { secureBroadcast } from "@moix197/helpers/src/secureBroadcast";
import { isObjectIdString } from "@moix197/helpers";

interface CancelScheduledRequest {
    subscriptionId: string;
    activeTenant: { _id: string };
}

interface CancelScheduledResponse {
    err?: boolean;
    message: string;
}

async function cancelScheduledSubscription(
    req: Request
): Promise<CancelScheduledResponse> {
    const body = (await req.json()) as CancelScheduledRequest;
    if (!isObjectIdString(body?.subscriptionId)) {
        return { err: true, message: "A valid subscriptionId is required" };
    }

    // 1. SECURITY: Authenticate user - ONLY owners can cancel subscriptions
    const { userToken, userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner"],
        requiredPermissions: ["subscriptions:delete"],
        models: basicModels,
        action: "delete",
        category: "subscriptions",
        data: { tenantId: body?.activeTenant?._id },
        secret: process.env.NEXTAUTH_SECRET!,
        populate: {
            path: "tenantId",
        },
    });

    const systemTenantId = process.env.SYSTEM_TENANT_ID!;
    const userTenantId = body.activeTenant._id;

    // 2. SECURITY: Verify subscription exists and belongs to this tenant
    const subscriptions = await getDataFromDb({
        category: "subscriptions",
        data: {
            _id: body.subscriptionId,
            tenantId: systemTenantId,
            parent_id: userTenantId,
        },
        models: basicModels,
    });

    if (!subscriptions || subscriptions.length === 0) {
        return {
            err: true,
            message: "Subscription not found or you don't have access to it",
        };
    }

    const subscription = subscriptions[0];

    // 3. SECURITY: ONLY allow canceling scheduled subscriptions
    if (subscription.status !== "scheduled") {
        return {
            err: true,
            message: `Cannot cancel subscription with status "${subscription.status}". Only scheduled subscriptions can be canceled.`,
        };
    }

    // 4. GRACE PERIOD: Calculate time until scheduled activation
    const scheduledDate = subscription.scheduledActivationDate;
    if (scheduledDate) {
        const now = new Date();
        const hoursUntilActivation =
            (scheduledDate.getTime() - now.getTime()) / (1000 * 60 * 60);

        if (hoursUntilActivation < 48) {
            return {
                err: true,
                message: `Cannot cancel scheduled change - less than 48 hours until activation (${Math.round(
                    hoursUntilActivation
                )} hours remaining). Grace period has expired.`,
            };
        }
    }

    // 5. RESTORE: Find active subscription and clear cancelAt
    const activeSubscriptions = await getDataFromDb({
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
    const relatedCheckoutSessions = await getDataFromDb({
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
    });

    // 8. BROADCAST: Notify tenant owner to refresh data
    await secureBroadcast({
        event: "category:itemDeleted",
        category: "subscriptions",
        itemId: subscription._id.toString(),
        tenantId: subscription.parent_id.toString(),
    });

    return {
        message: `Scheduled subscription change to ${subscription.planName} has been canceled successfully`,
    };
}

export const POST = apiHandler({ POST: cancelScheduledSubscription });

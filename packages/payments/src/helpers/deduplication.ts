import { getDataFromDb } from "@moix197/db/server";
import {
    toDate,
    type CheckoutSessionDoc,
    type DbId,
    type ModelRegistry,
    type SubscriptionDoc,
    type UpdateItemFromDb,
} from "../documents";

/**
 * A checkout session as this helper reads it. `externalSubscriptionId` is NOT
 * a CheckoutSession schema field (the provider id lives in
 * `providerSessionId`), so it is always absent on real rows.
 */
type DedupCheckoutSession = CheckoutSessionDoc & {
    externalSubscriptionId?: string;
};

/**
 * Find an existing payment session to prevent duplicate subscriptions.
 *
 * Checks for existing pending sessions and returns them if valid (not expired).
 * Every read is pinned to `filters.tenantId` (the server tenant that owns the
 * subscription and its checkout session: SYSTEM for platform subscriptions).
 *
 * @param type - only "subscription" (recurring billing) is supported
 * @param filters - Search criteria (tenantId, planId, parent_id)
 * @param models - Database models
 * @returns Existing session data or null if should create new
 */
export async function findOrReturnExistingPaymentSession(
    {
        filters,
        models,
    }: {
        type: "subscription";
        filters: {
            tenantId: string;
            planId?: string;
            parent_id?: string;
        };
        models: ModelRegistry;
    },
    deps?: {
        updateItemFromDb?: UpdateItemFromDb;
    }
): Promise<{
    shouldCreateNew: boolean;
    existingSession?: {
        id: DbId;
        externalId: string | undefined;
        approvalUrl?: string | null;
        status: string;
    };
} | null> {
    // Subscription deduplication
    // Look for existing pending subscriptions in BOTH states:
    // - payment_session_pending: PayPal session not yet created
    // - pending_activation: PayPal session created, waiting for user approval
    // Must match planId AND parent_id to ensure we only reuse sessions for the same user's plan
    const existingSubscriptions: SubscriptionDoc[] = await getDataFromDb({
        category: "subscriptions",
        data: {
            tenantId: filters.tenantId,
            ...(filters.planId ? { planId: filters.planId } : {}),
            ...(filters.parent_id ? { parent_id: filters.parent_id } : {}),
            status: {
                $in: ["payment_session_pending", "pending_activation"],
            },
        },
        models,
    });

    if (!existingSubscriptions || existingSubscriptions.length === 0) {
        return { shouldCreateNew: true };
    }

    const subscription = existingSubscriptions[0];

    // Check for valid checkout session linked to this subscription
    const existingCheckoutSessions: DedupCheckoutSession[] = await getDataFromDb({
        category: "checkoutSessions",
        data: {
            tenantId: filters.tenantId,
            targetModel: "Subscription",
            targetId: subscription._id,
            status: {
                $in: ["pending", "expired"],
            },
        },
        models,
    });

    if (
        !existingCheckoutSessions ||
        existingCheckoutSessions.length === 0
    ) {
        return { shouldCreateNew: true };
    }

    const session = existingCheckoutSessions[0];

    if (session?.status == "expired") {
        // Clean up: Mark subscription as expired to prevent orphaned records
        if (deps?.updateItemFromDb) {
            try {
                await deps.updateItemFromDb({
                    category: "subscriptions",
                    id: subscription._id.toString(),
                    data: { status: "expired" },
                    models,
                    filterValues: { tenantId: filters.tenantId },
                });
                console.log(
                    `Marked subscription ${subscription._id} as expired due to expired checkoutSession`
                );
            } catch (error) {
                console.error(
                    "Failed to mark subscription as expired:",
                    error
                );
                // Continue anyway - don't block the flow
            }
        }

        return {
            shouldCreateNew: true,
            existingSession: {
                id: session._id,
                externalId: session.externalSubscriptionId || "",
                status: "expired",
            },
        };
    }

    // Valid session exists, return it
    return {
        shouldCreateNew: false,
        existingSession: {
            id: session._id,
            externalId: session.externalSubscriptionId || "",
            approvalUrl: session.approvalUrl,
            status: session.status,
        },
    };
}

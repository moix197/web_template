import { getDataFromDb } from "@moix197/db/server";
import type {
    CheckoutSessionDoc,
    DbId,
    InvoiceDoc,
    ModelRegistry,
    SubscriptionDoc,
    UpdateItemFromDb,
} from "../documents";

/**
 * A checkout session as this helper reads it. `externalOrderId` /
 * `externalSubscriptionId` are NOT CheckoutSession schema fields (the provider
 * id lives in `providerSessionId`), so they are always absent on real rows.
 */
type DedupCheckoutSession = CheckoutSessionDoc & {
    externalOrderId?: string;
    externalSubscriptionId?: string;
};

/**
 * Find existing payment session to prevent duplicate orders/subscriptions
 *
 * Checks for existing pending sessions and returns them if valid (not expired)
 *
 * @param type - "order" for one-time payments, "subscription" for recurring billing
 * @param filters - Search criteria (tenantId, planId, contactId, etc.)
 * @param models - Database models
 * @returns Existing session data or null if should create new
 */
export async function findOrReturnExistingPaymentSession(
    {
        type,
        filters,
        models,
    }: {
        type: "order" | "subscription";
        filters: {
            tenantId: string;
            planId?: string;
            contactId?: string;
            amount?: number;
            provider?: string;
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
    const SESSION_EXPIRY_MINUTES = 30;

    if (type === "order") {
        // One-time payment deduplication
        // Look for existing pending invoice with matching criteria
        const existingInvoices: InvoiceDoc[] = await getDataFromDb({
            category: "invoices",
            data: {
                tenantId: filters.tenantId,
                ...(filters.contactId ? { contactId: filters.contactId } : {}),
                ...(filters.planId ? { parentId: filters.planId } : {}),
                ...(filters.amount ? { totalAmount: filters.amount } : {}),
                ...(filters.provider
                    ? { "merchantAccountId.provider": filters.provider }
                    : {}),
                status: "pending",
            },
            models,
        });

        if (!existingInvoices || existingInvoices.length === 0) {
            return { shouldCreateNew: true };
        }

        // Check for valid checkout session linked to this invoice
        const invoiceId = existingInvoices[0]._id;
        const existingCheckoutSessions: DedupCheckoutSession[] = await getDataFromDb({
            category: "checkoutSessions",
            data: {
                targetModel: "Invoice",
                targetId: invoiceId,
                status: "pending",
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

        // Check if session is expired
        // No createdAt → Invalid Date → NaN age → never treated as expired.
        const sessionAge = Date.now() - new Date(session.createdAt ?? Number.NaN).getTime();
        const isExpired = sessionAge > SESSION_EXPIRY_MINUTES * 60 * 1000;

        if (isExpired) {
            // Mark as expired and create new
            // Note: Actual update should be done in the route
            return {
                shouldCreateNew: true,
                existingSession: {
                    id: session._id,
                    externalId: session.externalOrderId,
                    status: "expired",
                },
            };
        }

        // Valid session exists, return it
        return {
            shouldCreateNew: false,
            existingSession: {
                id: session._id,
                externalId: session.externalOrderId,
                approvalUrl: session.approvalUrl,
                status: session.status,
            },
        };
    } else {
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
}

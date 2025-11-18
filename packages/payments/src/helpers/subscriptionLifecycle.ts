// Subscription lifecycle business logic
// Called by BullMQ workers to process subscription state transitions

import { calculatePeriodEnd } from "./periods";
import {
    getExpiredSubscriptionsQuery,
    getScheduledSubscriptionsQuery,
    getSubscriptionsPendingPayPalCancellationQuery,
    executeSubscriptionQuery,
} from "./subscriptionQueries";
import { cancelPayPalSubscription } from "./subscription";

interface LifecycleDependencies {
    getDataFromDb: any;
    updateItemFromDb: any;
    initializePaymentProvider: any;
    secureBroadcast: any;
    models: any;
    systemTenantId: string;
}

interface LifecycleResult {
    processed: number;
    failed: number;
    errors: any[];
}

/**
 * Cancel expired subscriptions
 *
 * Finds subscriptions where:
 * - status: "active"
 * - cancelAt <= now()
 *
 * Action: Set status to "cancelled"
 *
 * @returns Number of subscriptions processed and failed
 */
export async function cancelExpiredSubscriptions(
    deps: LifecycleDependencies
): Promise<LifecycleResult> {
    const { getDataFromDb, updateItemFromDb, secureBroadcast, models, systemTenantId } =
        deps;

    const result: LifecycleResult = {
        processed: 0,
        failed: 0,
        errors: [],
    };

    try {
        // Get expired subscriptions
        const subscriptions = await executeSubscriptionQuery(
            getExpiredSubscriptionsQuery,
            systemTenantId,
            getDataFromDb,
            models
        );

        console.log(
            `[cancelExpiredSubscriptions] Found ${subscriptions.length} expired subscriptions`
        );

        // Process each subscription
        for (const subscription of subscriptions) {
            try {
                // Update status to cancelled
                await updateItemFromDb({
                    category: "subscriptions",
                    id: subscription._id.toString(),
                    data: { status: "cancelled" },
                    models,
                });

                // Broadcast update via websocket
                await secureBroadcast({
                    event: "subscription:cancelled",
                    data: {
                        _id: subscription._id.toString(),
                        status: "cancelled",
                    },
                    tenantId: systemTenantId,
                });

                console.log(
                    `[cancelExpiredSubscriptions] Cancelled subscription: ${subscription._id}`
                );

                result.processed++;
            } catch (error) {
                console.error(
                    `[cancelExpiredSubscriptions] Failed to cancel subscription ${subscription._id}:`,
                    error
                );
                result.failed++;
                result.errors.push({
                    subscriptionId: subscription._id,
                    error: error instanceof Error ? error.message : "Unknown error",
                });
            }
        }

        console.log(
            `[cancelExpiredSubscriptions] Complete. Processed: ${result.processed}, Failed: ${result.failed}`
        );

        return result;
    } catch (error) {
        console.error(
            "[cancelExpiredSubscriptions] Fatal error:",
            error
        );
        throw error;
    }
}

/**
 * Activate scheduled subscriptions
 *
 * Finds subscriptions where:
 * - status: "scheduled"
 * - scheduledActivationDate <= now()
 *
 * Action: Set status to "active", calculate currentPeriodStart/End
 *
 * @returns Number of subscriptions processed and failed
 */
export async function activateScheduledSubscriptions(
    deps: LifecycleDependencies
): Promise<LifecycleResult> {
    const { getDataFromDb, updateItemFromDb, secureBroadcast, models, systemTenantId } =
        deps;

    const result: LifecycleResult = {
        processed: 0,
        failed: 0,
        errors: [],
    };

    try {
        // Get scheduled subscriptions ready for activation
        const subscriptions = await executeSubscriptionQuery(
            getScheduledSubscriptionsQuery,
            systemTenantId,
            getDataFromDb,
            models
        );

        console.log(
            `[activateScheduledSubscriptions] Found ${subscriptions.length} scheduled subscriptions ready for activation`
        );

        // Process each subscription
        for (const subscription of subscriptions) {
            try {
                const now = new Date();

                // Calculate period dates
                const currentPeriodStart = now;
                const currentPeriodEnd = calculatePeriodEnd(
                    subscription.interval || "month",
                    subscription.intervalCount || 1,
                    currentPeriodStart
                );

                // Update subscription
                await updateItemFromDb({
                    category: "subscriptions",
                    id: subscription._id.toString(),
                    data: {
                        status: "active",
                        currentPeriodStart,
                        currentPeriodEnd,
                        startAt: now,
                    },
                    models,
                });

                // Broadcast update via websocket
                await secureBroadcast({
                    event: "subscription:activated",
                    data: {
                        _id: subscription._id.toString(),
                        status: "active",
                        currentPeriodStart,
                        currentPeriodEnd,
                    },
                    tenantId: systemTenantId,
                });

                console.log(
                    `[activateScheduledSubscriptions] Activated subscription: ${subscription._id}`
                );

                result.processed++;
            } catch (error) {
                console.error(
                    `[activateScheduledSubscriptions] Failed to activate subscription ${subscription._id}:`,
                    error
                );
                result.failed++;
                result.errors.push({
                    subscriptionId: subscription._id,
                    error: error instanceof Error ? error.message : "Unknown error",
                });
            }
        }

        console.log(
            `[activateScheduledSubscriptions] Complete. Processed: ${result.processed}, Failed: ${result.failed}`
        );

        return result;
    } catch (error) {
        console.error(
            "[activateScheduledSubscriptions] Fatal error:",
            error
        );
        throw error;
    }
}

/**
 * Cancel PayPal subscriptions before expiry (48 hour grace period)
 *
 * Finds subscriptions where:
 * - status: "active"
 * - cancelAt is set (downgrade scheduled)
 * - cancelAt - 48 hours <= now() (within 48 hour window)
 * - paypalCancelledAt is null (not already cancelled)
 *
 * Action: Call PayPal cancel API, set paypalCancelledAt
 *
 * Purpose: Allow users to cancel scheduled downgrades up to 48 hours before
 * activation, while ensuring PayPal subscription is cancelled before period end
 *
 * @returns Number of subscriptions processed and failed
 */
export async function cancelPayPalSubscriptionsBeforeExpiry(
    deps: LifecycleDependencies
): Promise<LifecycleResult> {
    const { getDataFromDb, updateItemFromDb, initializePaymentProvider, models, systemTenantId } =
        deps;

    const result: LifecycleResult = {
        processed: 0,
        failed: 0,
        errors: [],
    };

    try {
        // Get subscriptions pending PayPal cancellation
        const subscriptions = await executeSubscriptionQuery(
            getSubscriptionsPendingPayPalCancellationQuery,
            systemTenantId,
            getDataFromDb,
            models
        );

        console.log(
            `[cancelPayPalSubscriptionsBeforeExpiry] Found ${subscriptions.length} subscriptions pending PayPal cancellation`
        );

        // Process each subscription
        for (const subscription of subscriptions) {
            try {
                // Use existing helper to cancel PayPal subscription
                const cancelResult = await cancelPayPalSubscription(
                    {
                        subscriptionId: subscription._id.toString(),
                        systemTenantId,
                        reason: "Scheduled cancellation - 48 hour grace period",
                        updateCancelAt: false, // Don't update cancelAt, just set paypalCancelledAt
                        models,
                    },
                    {
                        getDataFromDb,
                        updateItemFromDb,
                        initializePaymentProvider,
                    }
                );

                if (cancelResult.success) {
                    console.log(
                        `[cancelPayPalSubscriptionsBeforeExpiry] Cancelled PayPal subscription: ${subscription._id}`
                    );
                    result.processed++;
                } else {
                    console.error(
                        `[cancelPayPalSubscriptionsBeforeExpiry] Failed to cancel PayPal subscription ${subscription._id}:`,
                        cancelResult.message
                    );
                    result.failed++;
                    result.errors.push({
                        subscriptionId: subscription._id,
                        error: cancelResult.message || "Unknown error",
                    });
                }
            } catch (error) {
                console.error(
                    `[cancelPayPalSubscriptionsBeforeExpiry] Failed to process subscription ${subscription._id}:`,
                    error
                );
                result.failed++;
                result.errors.push({
                    subscriptionId: subscription._id,
                    error: error instanceof Error ? error.message : "Unknown error",
                });
            }
        }

        console.log(
            `[cancelPayPalSubscriptionsBeforeExpiry] Complete. Processed: ${result.processed}, Failed: ${result.failed}`
        );

        return result;
    } catch (error) {
        console.error(
            "[cancelPayPalSubscriptionsBeforeExpiry] Fatal error:",
            error
        );
        throw error;
    }
}

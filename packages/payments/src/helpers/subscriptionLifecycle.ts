// Subscription lifecycle business logic
// Called by BullMQ workers to process subscription state transitions

import { calculatePeriodEnd } from "./periods";
import {
    getExpiredSubscriptionsQuery,
    getScheduledSubscriptionsQuery,
    getSubscriptionsPendingPayPalCancellationQuery,
    getTrialSubscriptionsQuery,
    getPendingActivationSubscriptionsQuery,
    getAllActiveSubscriptionsQuery,
    executeSubscriptionQuery,
} from "./subscriptionQueries";
import { cancelPayPalSubscription } from "./subscription";
import { checkDateNotification } from "@moix197/helpers";

interface LifecycleDependencies {
    getDataFromDb: any;
    updateItemFromDb: any;
    initializePaymentProvider: any;
    secureBroadcast: any;
    sendEmails: any; // from @moix197/mailer/server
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
    deps: LifecycleDependencies,
): Promise<LifecycleResult> {
    const {
        getDataFromDb,
        updateItemFromDb,
        secureBroadcast,
        models,
        systemTenantId,
    } = deps;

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
            models,
        );

        console.log(
            `[cancelExpiredSubscriptions] Found ${subscriptions.length} expired subscriptions`,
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
                    `[cancelExpiredSubscriptions] Cancelled subscription: ${subscription._id}`,
                );

                result.processed++;
            } catch (error) {
                console.error(
                    `[cancelExpiredSubscriptions] Failed to cancel subscription ${subscription._id}:`,
                    error,
                );
                result.failed++;
                result.errors.push({
                    subscriptionId: subscription._id,
                    error:
                        error instanceof Error
                            ? error.message
                            : "Unknown error",
                });
            }
        }

        console.log(
            `[cancelExpiredSubscriptions] Complete. Processed: ${result.processed}, Failed: ${result.failed}`,
        );

        return result;
    } catch (error) {
        console.error("[cancelExpiredSubscriptions] Fatal error:", error);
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
    deps: LifecycleDependencies,
): Promise<LifecycleResult> {
    const {
        getDataFromDb,
        updateItemFromDb,
        secureBroadcast,
        models,
        systemTenantId,
    } = deps;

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
            models,
        );

        console.log(
            `[activateScheduledSubscriptions] Found ${subscriptions.length} scheduled subscriptions ready for activation`,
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
                    currentPeriodStart,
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

                // Check if this is the default/free plan - if so, pause the tenant
                const defaultPlanId = process.env.SYSTEM_DEFAULT_PLAN_ID;
                if (
                    defaultPlanId &&
                    subscription.planId?.toString() === defaultPlanId
                ) {
                    const tenantId = subscription.parent_id.toString();

                    await updateItemFromDb({
                        category: "tenants",
                        id: tenantId,
                        data: { status: "paused" },
                        models,
                    });

                    // Broadcast tenant status change to frontend
                    await secureBroadcast({
                        event: "tenant:updated",
                        data: {
                            _id: tenantId,
                            status: "paused",
                        },
                        tenantId: tenantId,
                    });

                    console.log(
                        `[activateScheduledSubscriptions] Set tenant ${tenantId} to paused (default plan activated)`,
                    );
                }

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
                    `[activateScheduledSubscriptions] Activated subscription: ${subscription._id}`,
                );

                result.processed++;
            } catch (error) {
                console.error(
                    `[activateScheduledSubscriptions] Failed to activate subscription ${subscription._id}:`,
                    error,
                );
                result.failed++;
                result.errors.push({
                    subscriptionId: subscription._id,
                    error:
                        error instanceof Error
                            ? error.message
                            : "Unknown error",
                });
            }
        }

        console.log(
            `[activateScheduledSubscriptions] Complete. Processed: ${result.processed}, Failed: ${result.failed}`,
        );

        return result;
    } catch (error) {
        console.error("[activateScheduledSubscriptions] Fatal error:", error);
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
    deps: LifecycleDependencies,
): Promise<LifecycleResult> {
    const {
        getDataFromDb,
        updateItemFromDb,
        initializePaymentProvider,
        models,
        systemTenantId,
    } = deps;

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
            models,
        );

        console.log(
            `[cancelPayPalSubscriptionsBeforeExpiry] Found ${subscriptions.length} subscriptions pending PayPal cancellation`,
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
                    },
                );

                if (cancelResult.success) {
                    console.log(
                        `[cancelPayPalSubscriptionsBeforeExpiry] Cancelled PayPal subscription: ${subscription._id}`,
                    );
                    result.processed++;
                } else {
                    console.error(
                        `[cancelPayPalSubscriptionsBeforeExpiry] Failed to cancel PayPal subscription ${subscription._id}:`,
                        cancelResult.message,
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
                    error,
                );
                result.failed++;
                result.errors.push({
                    subscriptionId: subscription._id,
                    error:
                        error instanceof Error
                            ? error.message
                            : "Unknown error",
                });
            }
        }

        console.log(
            `[cancelPayPalSubscriptionsBeforeExpiry] Complete. Processed: ${result.processed}, Failed: ${result.failed}`,
        );

        return result;
    } catch (error) {
        console.error(
            "[cancelPayPalSubscriptionsBeforeExpiry] Fatal error:",
            error,
        );
        throw error;
    }
}

/**
 * Generate trial expired email body
 * Clearly explains read-only access state
 */
function generateTrialExpiredEmailBody(
    tenantName: string,
    tenantSlug: string,
    tenantId: string,
    recipientName: string,
): string {
    return `
        <div style="font-family: sans-serif; padding: 20px;">
            <h2>Your Free Trial Has Expired</h2>
            <p>Hi ${recipientName},</p>
            <p>Your free trial for <strong>${tenantName}</strong> has expired.</p>

            <div style="background: #fef3c7; border-left: 4px solid #f59e0b; padding: 16px; margin: 20px 0; border-radius: 4px;">
                <p style="margin: 0; color: #92400e; font-weight: 600;">⚠️ Your workspace is now in read-only mode</p>
                <p style="margin: 8px 0 0 0; color: #92400e; font-size: 14px;">
                    You can <strong>view existing data</strong> but cannot create, edit, or delete anything until you upgrade.
                </p>
            </div>

            <p style="margin-top: 20px;">
                Upgrade now to restore full access to your workspace and continue managing your data.
            </p>

            <a href="${process.env.NEXT_PUBLIC_APP_URL}/dashboard/${tenantSlug}/tenants/${tenantId}"
               style="background:#3b82f6;color:white;padding:12px 24px;text-decoration:none;border-radius:8px;display:inline-block;margin-top:16px;">
                Upgrade to Restore Full Access
            </a>

            <p style="margin-top: 24px; color: #666; font-size: 14px;">
                Need help? Contact our support team.
            </p>
        </div>
    `;
}

/**
 * Generate trial warning email body
 */
function generateTrialWarningEmailBody(
    tenantName: string,
    tenantSlug: string,
    tenantId: string,
    recipientName: string,
    daysRemaining: number,
    expiryDate: string,
): string {
    return `
        <div style="font-family: sans-serif; padding: 20px;">
            <h2>Your Free Trial Expires Soon</h2>
            <p>Hi ${recipientName},</p>
            <p>Your free trial for ${tenantName} will expire in <strong>${daysRemaining} days</strong> on ${expiryDate}.</p>
            <p>Upgrade now to continue enjoying all features without interruption.</p>
            <a href="${process.env.NEXT_PUBLIC_APP_URL}/dashboard/${tenantSlug}/tenants/${tenantId}"
               style="background:#3b82f6;color:white;padding:12px 24px;text-decoration:none;border-radius:8px;display:inline-block;margin-top:16px;">
                View Plans & Upgrade
            </a>
            <p style="margin-top: 24px; color: #666; font-size: 14px;">
                Questions? Contact our support team.
            </p>
        </div>
    `;
}

/**
 * Create trial notification for tenant owners
 * @param subscription - The subscription with trial data
 * @param notificationType - "warning" or "expired"
 * @param daysRemaining - Days until expiry (for warnings)
 * @param models - Database models
 */
async function createTrialNotification(
    subscription: any,
    notificationType: "warning" | "expired",
    daysRemaining: number | null,
    models: any,
): Promise<void> {
    try {
        const { resolveRecipients, getUserDisplay } =
            await import("@moix197/server-helpers/recipientHelpers");

        const tenantId = subscription.parent_id._id;
        const tenantSlug = subscription.parent_id.slug;
        const tenantName = subscription.parent_id.name;

        // Resolve tenant owners using role-based resolution
        const recipientIds = await resolveRecipients(
            {
                type: "roles",
                roles: ["owner"],
            },
            {
                tenantId: tenantId,
            },
            null, // No user context
            models,
        );

        if (recipientIds.length === 0) {
            console.warn(
                `[TrialExpiry] No owners found for tenant ${tenantId}`,
            );
            return;
        }

        // Prepare notification content
        let title: string;
        let message: string;
        let type: "warning" | "error";
        let priority: "high";

        if (notificationType === "warning") {
            title = "Free Trial Expiring Soon";
            message = `Your free trial for ${tenantName} expires in ${daysRemaining} days. Upgrade now to continue without interruption.`;
            type = "warning";
            priority = "high";
        } else {
            title = "Free Trial Expired";
            message = `Your free trial for ${tenantName} has expired. Your workspace is now in read-only mode. Upgrade to restore full access.`;
            type = "error";
            priority = "high";
        }

        // System sender (no specific user)
        const systemSender = {
            name: "System",
            email: "noreply@system.com",
        };

        // Create notification for each owner
        const NotificationModel = models.notifications;
        if (!NotificationModel) {
            console.error("[TrialExpiry] Notification model not found");
            return;
        }

        for (const recipientId of recipientIds) {
            const recipientDisplay = await getUserDisplay(recipientId, models);

            await NotificationModel.create({
                tenantId: tenantId,
                recipientId: recipientId,
                recipientDisplay,
                senderId: recipientId, // Use same as recipient for system notifications
                senderDisplay: systemSender,
                title,
                message,
                type,
                priority,
                relatedItem: {
                    category: "tenants",
                    itemId: tenantId,
                    itemTitle: tenantName,
                },
                read: false,
            });
        }

        console.log(
            `[TrialExpiry] Created ${recipientIds.length} ${notificationType} notification(s) for tenant ${tenantId}`,
        );
    } catch (error) {
        console.error(`[TrialExpiry] Failed to create notification:`, error);
        // Don't throw - notification failure shouldn't block the job
    }
}

/**
 * Get warning intervals from env or use defaults
 * @returns Array of warning intervals in days (e.g., [7, 3, 1])
 */
function getWarningIntervals(): number[] {
    const envIntervals = process.env.TRIAL_WARNING_INTERVALS;
    if (envIntervals) {
        return envIntervals.split(",").map((n) => parseInt(n.trim()));
    }
    // Default: send warnings at 7, 3, and 1 days before expiry
    return [7, 3, 1];
}

/**
 * Expire trial subscriptions
 *
 * Finds expired trials and:
 * 1. Sends warning emails (configurable days before expiry)
 * 2. Cancels subscription and freezes tenant when trial expires
 *
 * @param deps - Dependencies (models, email, etc.)
 */
export async function expireTrials(deps: LifecycleDependencies): Promise<{
    success: boolean;
    warningsSent: number;
    subscriptionsCancelled: number;
    tenantsFrozen: number;
}> {
    const {
        models,
        sendEmails,
        updateItemFromDb,
        getDataFromDb,
        systemTenantId,
    } = deps;
    console.log("[TrialExpiry] Starting trial expiry check...");

    try {
        const now = new Date();
        const warningIntervals = getWarningIntervals(); // e.g., [7, 3, 1]

        console.log(
            `[TrialExpiry] Warning intervals: ${warningIntervals.join(
                ", ",
            )} days`,
        );

        // Find all active trial subscriptions using helper pattern
        const trialSubscriptions = await getDataFromDb({
            category: "subscriptions",
            data: getTrialSubscriptionsQuery(systemTenantId),
            models,
            populate: { path: "parent_id" }, // Proper populate handling
        });

        console.log(
            `[TrialExpiry] Found ${trialSubscriptions.length} trial subscriptions`,
        );

        let warningsSent = 0;
        let subscriptionsCancelled = 0;
        let tenantsFrozen = 0;

        for (const subscription of trialSubscriptions) {
            const trialEndDate = new Date(subscription.meta?.trial?.endDate);
            const sentWarningDays =
                subscription.meta?.trial?.warningsSent || [];

            // Use generic date notification helper
            const notificationCheck = checkDateNotification(
                trialEndDate,
                warningIntervals,
                sentWarningDays,
                1, // 1-day buffer for 15-minute jobs
            );

            console.log(
                `[TrialExpiry] Processing subscription ${subscription._id}:`,
                {
                    trialEndDate: trialEndDate.toISOString(),
                    daysRemaining: notificationCheck.daysRemaining,
                    warningIntervals,
                    sentWarningDays,
                    isExpired: trialEndDate < now,
                    shouldNotify: notificationCheck.shouldNotify,
                    interval: notificationCheck.interval,
                },
            );

            // Skip if already processed (idempotency check)
            if (subscription.meta?.trial?.expiredAt) {
                console.log(
                    `[TrialExpiry] Subscription ${subscription._id} already processed, skipping`,
                );
                continue;
            }

            // Case 1: Trial has expired - cancel subscription and freeze tenant
            if (trialEndDate < now) {
                console.log(
                    `[TrialExpiry] Trial expired for subscription ${subscription._id} (tenant: ${subscription.parent_id._id})`,
                );

                // Update subscription status to cancelled + mark as processed
                await updateItemFromDb({
                    category: "subscriptions",
                    id: subscription._id.toString(),
                    data: {
                        status: "cancelled",
                        cancelAt: now,
                        "meta.trial.expiredAt": now, // Idempotency flag + analytics
                    },
                    models,
                });
                subscriptionsCancelled++;

                // Freeze tenant (set status = inactive)
                await updateItemFromDb({
                    category: "tenants",
                    id: subscription.parent_id._id.toString(),
                    data: { status: "paused" },
                    models,
                });
                tenantsFrozen++;

                // Send trial expired email using injected dependency
                try {
                    const emailBody = generateTrialExpiredEmailBody(
                        subscription.parent_id.name,
                        subscription.parent_id.slug,
                        subscription.parent_id._id.toString(),
                        subscription.billToDisplay.name,
                    );

                    await sendEmails({
                        recipients: [subscription.billToDisplay.email],
                        subject: "Your free trial has expired",
                        body: emailBody,
                        template: "custom",
                        strategy: "sequential",
                        models,
                    });

                    // Send notification to tenant owners
                    await createTrialNotification(
                        subscription,
                        "expired",
                        null,
                        models,
                    );
                } catch (emailError) {
                    console.error(
                        `[TrialExpiry] Failed to send expiry email:`,
                        emailError,
                    );
                    // Don't throw - email failure shouldn't block cancellation
                }

                console.log(
                    `[TrialExpiry] Cancelled subscription and froze tenant ${subscription.parent_id._id}`,
                );
            }
            // Case 2: Trial expires in N days - send warning email using generic helper
            else if (notificationCheck.shouldNotify && trialEndDate > now) {
                const interval = notificationCheck.interval!;
                const daysRemaining = notificationCheck.daysRemaining;

                console.log(
                    `[TrialExpiry] Sending ${interval}-day warning for subscription ${subscription._id}`,
                );

                try {
                    const emailBody = generateTrialWarningEmailBody(
                        subscription.parent_id.name,
                        subscription.parent_id.slug,
                        subscription.parent_id._id.toString(),
                        subscription.billToDisplay.name,
                        daysRemaining,
                        trialEndDate.toLocaleDateString(),
                    );

                    await sendEmails({
                        recipients: [subscription.billToDisplay.email],
                        subject: `Your free trial expires in ${daysRemaining} days`,
                        body: emailBody,
                        template: "custom",
                        strategy: "sequential",
                        models,
                    });

                    // Send notification to tenant owners
                    await createTrialNotification(
                        subscription,
                        "warning",
                        daysRemaining,
                        models,
                    );

                    // Track that this warning was sent
                    await updateItemFromDb({
                        category: "subscriptions",
                        id: subscription._id.toString(),
                        data: {
                            "meta.trial.warningsSent": [
                                ...sentWarningDays,
                                interval,
                            ],
                        },
                        models,
                    });

                    warningsSent++;
                } catch (emailError) {
                    console.error(
                        `[TrialExpiry] Failed to send ${interval}-day warning email:`,
                        emailError,
                    );
                    // Don't throw - continue processing other subscriptions
                }
            }
        }

        console.log(
            `[TrialExpiry] Job complete - Warnings sent: ${warningsSent}, Subscriptions cancelled: ${subscriptionsCancelled}, Tenants frozen: ${tenantsFrozen}`,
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

/**
 * Activate subscriptions with pending_activation status that have a paid invoice
 *
 * Finds subscriptions where:
 * - status: "pending_activation"
 * - Has matching invoice with status: "paid"
 *
 * Action: Set status to "active", calculate currentPeriodStart/End
 *
 * Purpose: Fallback activation when BILLING.SUBSCRIPTION.ACTIVATED webhook fails
 *
 * @returns Number of subscriptions processed and failed
 */
export async function activatePaidSubscriptions(
    deps: LifecycleDependencies,
): Promise<LifecycleResult> {
    const {
        getDataFromDb,
        updateItemFromDb,
        secureBroadcast,
        models,
        systemTenantId,
    } = deps;

    const result: LifecycleResult = {
        processed: 0,
        failed: 0,
        errors: [],
    };

    try {
        // Get pending_activation subscriptions
        const subscriptions = await executeSubscriptionQuery(
            getPendingActivationSubscriptionsQuery,
            systemTenantId,
            getDataFromDb,
            models,
        );

        console.log(
            `[activatePaidSubscriptions] Found ${subscriptions.length} pending_activation subscriptions`,
        );

        // Process each subscription
        for (const subscription of subscriptions) {
            try {
                // Check for paid invoice matching this subscription
                const paidInvoices = await getDataFromDb({
                    category: "invoices",
                    data: {
                        $or: [
                            { subscriptionId: subscription._id },
                            {
                                parent_id: subscription._id,
                                parentModel: "Subscription",
                            },
                        ],
                        status: "paid",
                    },
                    models,
                });

                // Skip if no paid invoice found
                if (!paidInvoices || paidInvoices.length === 0) {
                    console.log(
                        `[activatePaidSubscriptions] No paid invoice for subscription ${subscription._id}, skipping`,
                    );
                    continue;
                }

                const now = new Date();

                // Cancel old active subscription for this tenant (only 1 active per tenant)
                const oldSubscriptions = await getDataFromDb({
                    category: "subscriptions",
                    data: {
                        tenantId: systemTenantId,
                        parent_id: subscription.parent_id,
                        parentModel: "Tenant",
                        status: "active",
                        _id: { $ne: subscription._id },
                    },
                    models,
                });

                const oldSub = oldSubscriptions?.[0];
                if (oldSub) {
                    await updateItemFromDb({
                        category: "subscriptions",
                        id: oldSub._id.toString(),
                        data: { status: "cancelled", cancelAt: now },
                        models,
                    });

                    await secureBroadcast({
                        event: "category:itemUpdated",
                        category: "subscriptions",
                        itemId: oldSub._id.toString(),
                        tenantId: oldSub.parent_id.toString(),
                    });

                    console.log(
                        `[activatePaidSubscriptions] Cancelled old subscription: ${oldSub._id}`,
                    );
                }

                // Calculate period dates (same logic as activateScheduledSubscriptions)
                const currentPeriodStart = now;
                const currentPeriodEnd = calculatePeriodEnd(
                    subscription.interval || "month",
                    subscription.intervalCount || 1,
                    currentPeriodStart,
                );

                // Update subscription to active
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
                    `[activatePaidSubscriptions] Activated subscription: ${subscription._id} (paid invoice found)`,
                );

                result.processed++;
            } catch (error) {
                console.error(
                    `[activatePaidSubscriptions] Failed to activate subscription ${subscription._id}:`,
                    error,
                );
                result.failed++;
                result.errors.push({
                    subscriptionId: subscription._id,
                    error:
                        error instanceof Error
                            ? error.message
                            : "Unknown error",
                });
            }
        }

        console.log(
            `[activatePaidSubscriptions] Complete. Processed: ${result.processed}, Failed: ${result.failed}`,
        );

        return result;
    } catch (error) {
        console.error("[activatePaidSubscriptions] Fatal error:", error);
        throw error;
    }
}

/**
 * Cleanup duplicate active subscriptions
 *
 * Finds cases where a tenant (parent_id) has more than one "active" subscription
 * and cancels all but the most recent one (by createdAt).
 *
 * If the remaining subscription is on the default/free plan (SYSTEM_DEFAULT_PLAN_ID),
 * the tenant status is set to "paused".
 *
 * @returns Number of subscriptions processed and failed
 */
export async function cleanupDuplicateActiveSubscriptions(
    deps: LifecycleDependencies,
): Promise<LifecycleResult> {
    const {
        getDataFromDb,
        updateItemFromDb,
        secureBroadcast,
        models,
        systemTenantId,
    } = deps;

    const result: LifecycleResult = {
        processed: 0,
        failed: 0,
        errors: [],
    };

    try {
        // Get all active subscriptions
        const subscriptions = await executeSubscriptionQuery(
            getAllActiveSubscriptionsQuery,
            systemTenantId,
            getDataFromDb,
            models,
        );

        console.log(
            `[cleanupDuplicateActiveSubscriptions] Found ${subscriptions.length} active subscriptions`,
        );

        if (subscriptions.length === 0) {
            return result;
        }

        // Group subscriptions by parent_id
        const groupedByParent: Map<string, any[]> = new Map();
        for (const subscription of subscriptions) {
            const parentId = subscription.parent_id?.toString();
            if (!parentId) continue;

            if (!groupedByParent.has(parentId)) {
                groupedByParent.set(parentId, []);
            }
            groupedByParent.get(parentId)!.push(subscription);
        }

        console.log(
            `[cleanupDuplicateActiveSubscriptions] Found ${groupedByParent.size} unique parents`,
        );

        // Process each group with duplicates
        for (const [parentId, parentSubscriptions] of groupedByParent) {
            if (parentSubscriptions.length <= 1) {
                // No duplicates, skip
                continue;
            }

            console.log(
                `[cleanupDuplicateActiveSubscriptions] Parent ${parentId} has ${parentSubscriptions.length} active subscriptions`,
            );

            // Sort by createdAt descending (most recent first)
            parentSubscriptions.sort(
                (a, b) =>
                    new Date(b.createdAt).getTime() -
                    new Date(a.createdAt).getTime(),
            );

            // Keep the first one (most recent), cancel the rest
            const keeper = parentSubscriptions[0];
            const duplicates = parentSubscriptions.slice(1);

            console.log(
                `[cleanupDuplicateActiveSubscriptions] Keeping most recent subscription: ${keeper._id}`,
            );

            // Cancel duplicates
            for (const duplicate of duplicates) {
                try {
                    const now = new Date();

                    await updateItemFromDb({
                        category: "subscriptions",
                        id: duplicate._id.toString(),
                        data: { status: "cancelled", cancelAt: now },
                        models,
                    });

                    // Broadcast update via websocket
                    await secureBroadcast({
                        event: "subscription:cancelled",
                        data: {
                            _id: duplicate._id.toString(),
                            status: "cancelled",
                        },
                        tenantId: systemTenantId,
                    });

                    console.log(
                        `[cleanupDuplicateActiveSubscriptions] Cancelled duplicate subscription: ${duplicate._id}`,
                    );

                    result.processed++;
                } catch (error) {
                    console.error(
                        `[cleanupDuplicateActiveSubscriptions] Failed to cancel subscription ${duplicate._id}:`,
                        error,
                    );
                    result.failed++;
                    result.errors.push({
                        subscriptionId: duplicate._id,
                        error:
                            error instanceof Error
                                ? error.message
                                : "Unknown error",
                    });
                }
            }

            // Check if keeper is on the default/free plan - if so, pause the tenant
            // Otherwise, if tenant is paused and keeper is on a paid plan, activate the tenant
            const defaultPlanId = process.env.SYSTEM_DEFAULT_PLAN_ID;
            const isDefaultPlan =
                defaultPlanId && keeper.planId?.toString() === defaultPlanId;

            if (isDefaultPlan) {
                try {
                    await updateItemFromDb({
                        category: "tenants",
                        id: parentId,
                        data: { status: "paused" },
                        models,
                    });

                    // Broadcast tenant status change to frontend
                    await secureBroadcast({
                        event: "tenant:updated",
                        data: {
                            _id: parentId,
                            status: "paused",
                        },
                        tenantId: parentId,
                    });

                    console.log(
                        `[cleanupDuplicateActiveSubscriptions] Set tenant ${parentId} to paused (default plan is the active one)`,
                    );
                } catch (error) {
                    console.error(
                        `[cleanupDuplicateActiveSubscriptions] Failed to pause tenant ${parentId}:`,
                        error,
                    );
                    // Don't add to failed count - subscription cleanup succeeded
                }
            } else {
                // Keeper is on a paid plan - check if tenant needs to be activated
                try {
                    const tenants = await getDataFromDb({
                        category: "tenants",
                        data: { _id: parentId },
                        models,
                    });

                    const tenant = tenants?.[0];
                    if (tenant && tenant.status === "paused") {
                        await updateItemFromDb({
                            category: "tenants",
                            id: parentId,
                            data: { status: "active" },
                            models,
                        });

                        // Broadcast tenant status change to frontend
                        await secureBroadcast({
                            event: "tenant:updated",
                            data: {
                                _id: parentId,
                                status: "active",
                            },
                            tenantId: parentId,
                        });

                        console.log(
                            `[cleanupDuplicateActiveSubscriptions] Set tenant ${parentId} to active (paid plan is the active one)`,
                        );
                    }
                } catch (error) {
                    console.error(
                        `[cleanupDuplicateActiveSubscriptions] Failed to activate tenant ${parentId}:`,
                        error,
                    );
                    // Don't add to failed count - subscription cleanup succeeded
                }
            }
        }

        console.log(
            `[cleanupDuplicateActiveSubscriptions] Complete. Processed: ${result.processed}, Failed: ${result.failed}`,
        );

        return result;
    } catch (error) {
        console.error("[cleanupDuplicateActiveSubscriptions] Fatal error:", error);
        throw error;
    }
}

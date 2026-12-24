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
import { cancelProviderSubscription } from "./subscription";
import { findProviderSubscriptionSession, markProviderSubscriptionAuthorized, storedProviderSubscription } from "./providerSubscriptionRef";
import { updateTenantStatusFromPlan, type UpdateTenantStatusDeps } from "./tenantStatus";
import { hasVerifiedPlatformPayment } from "./platformPaymentVerification";
import { endRefusedPeriodSwitch, providerCancelOwedFields, flagFailedScheduledCancel, markSubscriptionSuperseded, restoreSupersededSubscriptions } from "./supersededSubscriptions";
import { checkActivation } from "./activationGuard";
import { writeSystemAuditLog } from "./systemAudit";
import { SYSTEM_BILLING_AUDIT_ACTIONS } from "./billingAuditActions";
import { lapseTenantForNonPayment } from "./paymentRequiredLapse";
import {
    hasRunningActivePlan,
    pendingTenantSyncMarker,
    resolveTenantStatusForEndedSubscription,
    syncPendingTenantStatuses,
} from "./endedSubscriptionTenant";
import { checkDateNotification, escapeHtml } from "@moix197/helpers";
import { resolveTenantLanguage } from "@moix197/i18n/server";
import { translateString } from "@moix197/i18n";
import { getMailConfig } from "@moix197/mailer/config";
import type { InitializePaymentProvider } from "./subscription";
import {
    toDate,
    type AddItemToDb,
    type DbId,
    type GetDataFromDb,
    type ModelRegistry,
    type SecureBroadcast,
    type SubscriptionDoc,
    type UpdateItemFromDb,
} from "../documents";

/** The `sendEmails` call the trial emails make (`@moix197/mailer/server`). */
export type SendLifecycleEmails = (options: {
    recipients: string[];
    subject: string;
    body: string;
    template: "custom";
    strategy: "sequential";
    models: ModelRegistry;
}) => Promise<unknown>;

interface LifecycleDependencies {
    getDataFromDb: GetDataFromDb;
    updateItemFromDb: UpdateItemFromDb;
    initializePaymentProvider: InitializePaymentProvider;
    secureBroadcast: SecureBroadcast;
    sendEmails: SendLifecycleEmails; // from @moix197/mailer/server
    models: ModelRegistry;
    systemTenantId: string;
    /** System audit records (unpaid sweep); the workers always pass it. */
    addItemToDb?: AddItemToDb;
    /** Billing off for an industry: its tenants are never billed (`UpdateTenantStatusDeps`); absent = all billed. */
    isBillingEnabledForIndustry?: UpdateTenantStatusDeps["isBillingEnabledForIndustry"];
}

interface LifecycleResult {
    processed: number;
    failed: number;
    errors: Array<{ subscriptionId: DbId; error: string }>;
}

/** The populated tenant (`populate: { path: "parent_id" }`) of a trial subscription. */
interface TrialTenant {
    _id: DbId;
    name: string;
    slug: string;
    language?: string | null;
    industry?: string | null;
}

/** A trial subscription read with its tenant populated. */
type TrialSubscription = Omit<SubscriptionDoc, "parent_id"> & { parent_id: TrialTenant | null };

/** A notifications model: only `create` is used. */
interface NotificationModelLike {
    create(doc: Record<string, unknown>): Promise<unknown>;
}

function isNotificationModel(value: unknown): value is NotificationModelLike {
    return (
        (typeof value === "function" || (typeof value === "object" && value !== null)) &&
        "create" in value &&
        typeof value.create === "function"
    );
}

/**
 * `subscription.billToDisplay[key]`, throwing the same TypeError the property
 * read throws when the subscription has no bill-to (the caller's catch then
 * skips the emails for it).
 */
function trialBillTo(subscription: TrialSubscription, key: "name" | "email"): string {
    const billTo = subscription.billToDisplay;
    if (billTo === null || billTo === undefined) {
        throw new TypeError(`Cannot read properties of ${billTo} (reading '${key}')`);
    }
    return billTo[key];
}

/**
 * Cancel expired subscriptions
 *
 * Finds subscriptions where:
 * - status: "active"
 * - cancelAt <= now(), or a comp that ran out (`expiredCompClause`)
 *
 * Action: Set status to "cancelled" (with `meta.pendingTenantSync`, and
 * `meta.pendingProviderCancel` when the provider was not cancelled yet: a comp
 * that ran out, or a missed 48h pre-expiry cancel), then
 * re-derive the tenant: with no other active platform subscription it is
 * paused (read-only, like an expired trial) and the owner emailed
 * (`resolveTenantStatusForEndedSubscription`). Afterwards every due
 * `meta.pendingTenantSync` is finished (`syncPendingTenantStatuses`): a run
 * that died between the two writes, or a failed-payment suspension whose
 * unpaid grace ran out.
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
                // Update status to cancelled; the tenant sync it owes is
                // written in the same update (resumable, see above).
                const now = new Date();
                const write = await updateItemFromDb({
                    category: "subscriptions",
                    id: subscription._id.toString(),
                    data: {},
                    customUpdateField: {
                        $set: {
                            status: "cancelled",
                            "meta.pendingTenantSync": pendingTenantSyncMarker("cancelled", now, now),
                            ...providerCancelOwedFields(subscription, "period_ended", now),
                        },
                    },
                    models,
                    // Compare-and-set on the status and the end dates read: a payment or a
                    // new comp that landed meanwhile keeps the plan.
                    filterValues: {
                        tenantId: systemTenantId,
                        status: subscription.status,
                        cancelAt: subscription.cancelAt ?? null,
                        "meta.compedBy.until": subscription.meta?.compedBy?.until ?? null,
                    },
                });
                if (writeMissed(write)) continue;

                // Broadcast update via websocket
                await secureBroadcast({
                    event: "category:itemUpdated",
                    category: "subscriptions",
                    itemId: subscription._id.toString(),
                    tenantId: subscription.parent_id.toString(),
                });

                await resolveTenantStatusForEndedSubscription(subscription, deps);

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

        const pending = await syncPendingTenantStatuses(deps);
        result.failed += pending.errors.length;
        result.errors.push(...pending.errors);

        console.log(
            `[cancelExpiredSubscriptions] Complete. Processed: ${result.processed}, Failed: ${result.failed}, Tenant syncs finished: ${pending.synced}`,
        );

        return result;
    } catch (error) {
        console.error("[cancelExpiredSubscriptions] Fatal error:", error);
        throw error;
    }
}

/** A compare-and-set write that matched no document (another writer moved the row first). */
function writeMissed(write: unknown): boolean {
    return (write as { matchedCount?: unknown } | null)?.matchedCount === 0;
}

/** A scheduled plan with no price is free: it activates without a payment. */
function isFreeScheduledPlan(subscription: SubscriptionDoc): boolean {
    return typeof subscription.price === "number" && subscription.price <= 0;
}

/**
 * A scheduled PAID plan never activates on its own (no checkout and no
 * provider subscription exist for it): at its date it becomes
 * `payment_session_pending` (the state of any new unpaid subscription) with
 * `meta.awaitingCheckout`, the tenant is frozen and the owner is emailed to
 * complete checkout for it. Compare-and-set on `status: "scheduled"`: false
 * when another run already moved it.
 */
async function requireCheckoutForScheduledPlan(
    subscription: SubscriptionDoc,
    deps: LifecycleDependencies,
): Promise<boolean> {
    const { updateItemFromDb, secureBroadcast, models, systemTenantId } = deps;
    const write = await updateItemFromDb({
        category: "subscriptions",
        id: subscription._id.toString(),
        data: {
            status: "payment_session_pending",
            meta: { awaitingCheckout: { reason: "scheduled_downgrade", since: new Date() } },
        },
        models,
        filterValues: { tenantId: systemTenantId, status: "scheduled" },
    });
    if (writeMissed(write)) return false;
    await secureBroadcast({
        event: "category:itemUpdated",
        category: "subscriptions",
        itemId: subscription._id.toString(),
        tenantId: subscription.parent_id.toString(),
    });
    await lapseTenantForNonPayment(subscription, "scheduled_downgrade", deps);
    console.log(
        `[activateScheduledSubscriptions] Scheduled paid plan ${subscription._id} needs checkout; tenant paused`,
    );
    return true;
}

/**
 * Activate scheduled subscriptions
 *
 * Finds subscriptions where:
 * - status: "scheduled"
 * - scheduledActivationDate <= now()
 *
 * Action: a FREE plan (price 0) is set "active" with a new period; a PAID
 * plan is not activated (see `requireCheckoutForScheduledPlan`). Neither
 * happens while another plan of the workspace runs on (`hasRunningActivePlan`).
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
        isBillingEnabledForIndustry,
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
                if (await hasRunningActivePlan(subscription, deps)) continue;
                if (!isFreeScheduledPlan(subscription)) {
                    if (await requireCheckoutForScheduledPlan(subscription, deps)) result.processed++;
                    continue;
                }

                const now = new Date();

                // Calculate period dates
                const currentPeriodStart = now;
                const currentPeriodEnd = calculatePeriodEnd(
                    subscription.interval || "month",
                    subscription.intervalCount || 1,
                    currentPeriodStart,
                );

                // Update subscription
                const write = await updateItemFromDb({
                    category: "subscriptions",
                    id: subscription._id.toString(),
                    data: {
                        status: "active",
                        currentPeriodStart,
                        currentPeriodEnd,
                        startAt: now,
                    },
                    models,
                    filterValues: { tenantId: systemTenantId, status: "scheduled" },
                });
                if (writeMissed(write)) continue;

                // Update tenant status based on plan (paused for free, active for paid)
                await updateTenantStatusFromPlan(
                    {
                        planId: subscription.planId?.toString(),
                        tenantId: subscription.parent_id.toString(),
                        models,
                    },
                    { getDataFromDb, updateItemFromDb, secureBroadcast, isBillingEnabledForIndustry },
                );

                // Broadcast update via websocket
                await secureBroadcast({
                    event: "category:itemUpdated",
                    category: "subscriptions",
                    itemId: subscription._id.toString(),
                    tenantId: subscription.parent_id.toString(),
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
 * Action: Call the provider's cancel API, set paypalCancelledAt. A failure
 * flags the row (`flagFailedScheduledCancel`) for the operator and for
 * retries after the row has ended.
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
                const cancelResult = await cancelProviderSubscription(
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
                    // Marks it done: the pending-cancellation query skips rows with paypalCancelledAt.
                    await updateItemFromDb({
                        category: "subscriptions",
                        id: subscription._id.toString(),
                        data: { paypalCancelledAt: new Date() },
                        models,
                        filterValues: { tenantId: systemTenantId },
                    });
                    if (subscription.meta?.pendingProviderCancel) {
                        await updateItemFromDb({
                            category: "subscriptions",
                            id: subscription._id.toString(),
                            data: {},
                            customUpdateField: { $unset: { "meta.pendingProviderCancel": "" } },
                            models,
                            filterValues: { tenantId: systemTenantId },
                        });
                    }
                    console.log(
                        `[cancelPayPalSubscriptionsBeforeExpiry] Cancelled PayPal subscription: ${subscription._id}`,
                    );
                    result.processed++;
                } else {
                    console.error(
                        `[cancelPayPalSubscriptionsBeforeExpiry] Failed to cancel PayPal subscription ${subscription._id}:`,
                        cancelResult.message,
                    );
                    await flagFailedScheduledCancel(subscription, cancelResult, deps);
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
 * Generate trial expired email body (English)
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
               style="background:${getMailConfig().accentColor};color:white;padding:12px 24px;text-decoration:none;border-radius:8px;display:inline-block;margin-top:16px;">
                Upgrade to Restore Full Access
            </a>

            <p style="margin-top: 24px; color: #666; font-size: 14px;">
                Need help? Contact our support team.
            </p>
        </div>
    `;
}

/**
 * Generate trial expired email body (Spanish)
 */
function generateTrialExpiredEmailBodyEs(
    tenantName: string,
    tenantSlug: string,
    tenantId: string,
    recipientName: string,
): string {
    return `
        <div style="font-family: sans-serif; padding: 20px;">
            <h2>Tu Período de Prueba Ha Expirado</h2>
            <p>Hola ${recipientName},</p>
            <p>Tu período de prueba gratuito para <strong>${tenantName}</strong> ha expirado.</p>

            <div style="background: #fef3c7; border-left: 4px solid #f59e0b; padding: 16px; margin: 20px 0; border-radius: 4px;">
                <p style="margin: 0; color: #92400e; font-weight: 600;">⚠️ Tu espacio de trabajo está ahora en modo de solo lectura</p>
                <p style="margin: 8px 0 0 0; color: #92400e; font-size: 14px;">
                    Puedes <strong>ver los datos existentes</strong> pero no puedes crear, editar ni eliminar nada hasta que actualices.
                </p>
            </div>

            <p style="margin-top: 20px;">
                Actualiza ahora para restaurar el acceso completo a tu espacio de trabajo y seguir gestionando tus datos.
            </p>

            <a href="${process.env.NEXT_PUBLIC_APP_URL}/dashboard/${tenantSlug}/tenants/${tenantId}"
               style="background:${getMailConfig().accentColor};color:white;padding:12px 24px;text-decoration:none;border-radius:8px;display:inline-block;margin-top:16px;">
                Actualizar para Restaurar el Acceso Completo
            </a>

            <p style="margin-top: 24px; color: #666; font-size: 14px;">
                ¿Necesitas ayuda? Contacta a nuestro equipo de soporte.
            </p>
        </div>
    `;
}

/**
 * Generate trial warning email body (English)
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
               style="background:${getMailConfig().accentColor};color:white;padding:12px 24px;text-decoration:none;border-radius:8px;display:inline-block;margin-top:16px;">
                View Plans & Upgrade
            </a>
            <p style="margin-top: 24px; color: #666; font-size: 14px;">
                Questions? Contact our support team.
            </p>
        </div>
    `;
}

/**
 * Generate trial warning email body (Spanish)
 */
function generateTrialWarningEmailBodyEs(
    tenantName: string,
    tenantSlug: string,
    tenantId: string,
    recipientName: string,
    daysRemaining: number,
    expiryDate: string,
): string {
    return `
        <div style="font-family: sans-serif; padding: 20px;">
            <h2>Tu Período de Prueba Expira Pronto</h2>
            <p>Hola ${recipientName},</p>
            <p>Tu período de prueba gratuito para ${tenantName} vencerá en <strong>${daysRemaining} días</strong> el ${expiryDate}.</p>
            <p>Actualiza ahora para seguir disfrutando de todas las funciones sin interrupciones.</p>
            <a href="${process.env.NEXT_PUBLIC_APP_URL}/dashboard/${tenantSlug}/tenants/${tenantId}"
               style="background:${getMailConfig().accentColor};color:white;padding:12px 24px;text-decoration:none;border-radius:8px;display:inline-block;margin-top:16px;">
                Ver Planes y Actualizar
            </a>
            <p style="margin-top: 24px; color: #666; font-size: 14px;">
                ¿Preguntas? Contacta a nuestro equipo de soporte.
            </p>
        </div>
    `;
}

/**
 * Pure content builder for trial expired email — exported for unit testing.
 * No DB calls, no side effects.
 *
 * NOTE: subscription.parent_id is populated via { path: "parent_id" } with no
 * select projection (line 577), so the full tenant document is always fetched.
 * If a future change adds a select projection to that populate call, the
 * parent_id.language field may be absent and locale resolution will fall back to "en".
 */
export function buildTrialExpiredContent(
    tenantName: string,
    tenantSlug: string,
    tenantId: string,
    recipientName: string,
    tenant: { language?: string | null } | null | undefined,
) {
    const locale = resolveTenantLanguage(tenant);
    // Tenant and bill-to names are user-controlled: escape for the HTML body only.
    const html = [escapeHtml(tenantName), escapeHtml(tenantSlug), escapeHtml(tenantId), escapeHtml(recipientName)] as const;
    return {
        subject: translateString(
            {
                en: "Your free trial has expired",
                es: "Tu período de prueba gratuito ha expirado",
            },
            locale,
        ),
        body: translateString(
            {
                en: generateTrialExpiredEmailBody(...html),
                es: generateTrialExpiredEmailBodyEs(...html),
            },
            locale,
        ),
    };
}

/**
 * Pure content builder for trial warning email — exported for unit testing.
 * No DB calls, no side effects.
 *
 * NOTE: subscription.parent_id is populated via { path: "parent_id" } with no
 * select projection (line 577), so the full tenant document is always fetched.
 * If a future change adds a select projection to that populate call, the
 * parent_id.language field may be absent and locale resolution will fall back to "en".
 */
export function buildTrialWarningContent(
    tenantName: string,
    tenantSlug: string,
    tenantId: string,
    recipientName: string,
    daysRemaining: number,
    expiryDate: string,
    tenant: { language?: string | null } | null | undefined,
) {
    const locale = resolveTenantLanguage(tenant);
    // Tenant and bill-to names are user-controlled: escape for the HTML body only.
    const html = [
        escapeHtml(tenantName),
        escapeHtml(tenantSlug),
        escapeHtml(tenantId),
        escapeHtml(recipientName),
        daysRemaining,
        escapeHtml(expiryDate),
    ] as const;
    return {
        subject: translateString(
            {
                en: `Your free trial expires in ${daysRemaining} days`,
                es: `Tu período de prueba gratuito expira en ${daysRemaining} días`,
            },
            locale,
        ),
        body: translateString(
            {
                en: generateTrialWarningEmailBody(...html),
                es: generateTrialWarningEmailBodyEs(...html),
            },
            locale,
        ),
    };
}

/**
 * Create trial notification for tenant owners
 * @param tenant - The trial subscription's populated tenant
 * @param notificationType - "warning" or "expired"
 * @param daysRemaining - Days until expiry (for warnings)
 * @param models - Database models
 */
async function createTrialNotification(
    tenant: TrialTenant,
    notificationType: "warning" | "expired",
    daysRemaining: number | null,
    models: ModelRegistry,
): Promise<void> {
    try {
        const { resolveRecipients, getUserDisplay } =
            await import("@moix197/server-helpers");

        const tenantId = tenant._id;
        const tenantSlug = tenant.slug;
        const tenantName = tenant.name;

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

            if (!isNotificationModel(NotificationModel)) {
                // The same failure calling a missing `create` raises.
                throw new TypeError("NotificationModel.create is not a function");
            }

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
        secureBroadcast,
        systemTenantId,
        isBillingEnabledForIndustry,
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
        const trialSubscriptions = await getDataFromDb<TrialSubscription>({
            category: "subscriptions",
            data: getTrialSubscriptionsQuery(systemTenantId),
            models,
            populate: { path: "parent_id" }, // Proper populate handling
            unbounded: true, // cron sweep: must see every row, not DB_MAX_QUERY_LIMIT
        });

        console.log(
            `[TrialExpiry] Found ${trialSubscriptions.length} trial subscriptions`,
        );

        let warningsSent = 0;
        let subscriptionsCancelled = 0;
        let tenantsFrozen = 0;

        for (const subscription of trialSubscriptions) {
            const trialEndDate = toDate(subscription.meta?.trial?.endDate);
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

            // Orphaned trial (tenant populate = null, e.g. tenant deleted): nothing to
            // freeze or email. Skip it so one bad row never aborts the whole sweep.
            if (!subscription.parent_id) {
                console.warn(
                    `[TrialExpiry] Subscription ${subscription._id} has no tenant (orphaned trial); skipping`,
                );
                continue;
            }

            // Billing off for the tenant's industry: never warned, expired or counted.
            const tenantIndustry = subscription.parent_id.industry;
            if (isBillingEnabledForIndustry && !isBillingEnabledForIndustry(tenantIndustry)) {
                console.log(
                    `[TrialExpiry] Tenant ${subscription.parent_id._id} has billing off; skipping subscription ${subscription._id}`,
                );
                continue;
            }

            // Case 1: Trial has expired - cancel subscription and freeze tenant
            if (trialEndDate < now) {
                console.log(
                    `[TrialExpiry] Trial expired for subscription ${subscription._id} (tenant: ${subscription.parent_id._id})`,
                );

                // Update subscription status to cancelled + mark as processed.
                // CAS: still the trial read (not converted to paid, not expired by another run).
                const write = await updateItemFromDb({
                    category: "subscriptions",
                    id: subscription._id.toString(),
                    data: {
                        status: "cancelled",
                        cancelAt: now,
                        "meta.trial.expiredAt": now, // Idempotency flag + analytics
                    },
                    models,
                    filterValues: {
                        tenantId: systemTenantId,
                        status: subscription.status,
                        "meta.trial.isTrial": true,
                        "meta.trial.expiredAt": null,
                    },
                });
                if (writeMissed(write)) continue;
                subscriptionsCancelled++;

                // Freeze tenant (trial expired = no active plan)
                const tenantResult = await updateTenantStatusFromPlan(
                    {
                        planId: null, // No active plan after trial expires
                        tenantId: subscription.parent_id._id.toString(),
                        models,
                    },
                    { getDataFromDb, updateItemFromDb, secureBroadcast, isBillingEnabledForIndustry },
                );
                if (tenantResult.updated) {
                    tenantsFrozen++;
                }

                // Send trial expired email using injected dependency
                try {
                    const expiredContent = buildTrialExpiredContent(
                        subscription.parent_id.name,
                        subscription.parent_id.slug,
                        subscription.parent_id._id.toString(),
                        trialBillTo(subscription, "name"),
                        subscription.parent_id,
                    );

                    await sendEmails({
                        recipients: [trialBillTo(subscription, "email")],
                        subject: expiredContent.subject,
                        body: expiredContent.body,
                        template: "custom",
                        strategy: "sequential",
                        models,
                    });

                    // Send notification to tenant owners
                    await createTrialNotification(
                        subscription.parent_id,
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
            // (`interval` is always set when `shouldNotify` is true).
            else if (notificationCheck.shouldNotify && notificationCheck.interval !== null && trialEndDate > now) {
                const interval = notificationCheck.interval;
                const daysRemaining = notificationCheck.daysRemaining;

                console.log(
                    `[TrialExpiry] Sending ${interval}-day warning for subscription ${subscription._id}`,
                );

                try {
                    const warningContent = buildTrialWarningContent(
                        subscription.parent_id.name,
                        subscription.parent_id.slug,
                        subscription.parent_id._id.toString(),
                        trialBillTo(subscription, "name"),
                        daysRemaining,
                        trialEndDate.toLocaleDateString(),
                        subscription.parent_id,
                    );

                    await sendEmails({
                        recipients: [trialBillTo(subscription, "email")],
                        subject: warningContent.subject,
                        body: warningContent.body,
                        template: "custom",
                        strategy: "sequential",
                        models,
                    });

                    // Send notification to tenant owners
                    await createTrialNotification(
                        subscription.parent_id,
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
                        filterValues: { tenantId: systemTenantId },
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
 * Billing period an activation starts. An upgrade (`meta.proratedAmount`)
 * keeps the period it was created with (the old plan's period end): its
 * proration paid only until then and the first full charge lands there. Any
 * other activation starts a new period now.
 */
function activationPeriod(subscription: SubscriptionDoc, now: Date): { currentPeriodStart: Date; currentPeriodEnd: Date } {
    const isUpgrade = typeof subscription.meta?.proratedAmount === "number";
    const periodEnd = subscription.currentPeriodEnd ? toDate(subscription.currentPeriodEnd) : null;
    if (isUpgrade && periodEnd && periodEnd.getTime() > now.getTime()) {
        return { currentPeriodStart: now, currentPeriodEnd: periodEnd };
    }
    return {
        currentPeriodStart: now,
        currentPeriodEnd: calculatePeriodEnd(subscription.interval || "month", subscription.intervalCount || 1, now),
    };
}

/**
 * A never-activated row the activation rule refuses (the tenant has a newer
 * active subscription) is marked `meta.activationRefused = { at, reason }` and
 * audited ONCE: `paid_activation_refused` for an operator to refund, or
 * `unpaid_activation_refused` when no valid payment backs it.
 */
async function recordRefusedActivation(
    subscription: SubscriptionDoc,
    reason: string,
    paid: boolean,
    deps: LifecycleDependencies,
): Promise<void> {
    if (subscription.meta?.activationRefused) return;
    const at = new Date();
    const write = await deps.updateItemFromDb({
        category: "subscriptions",
        id: subscription._id.toString(),
        data: {},
        customUpdateField: { $set: { "meta.activationRefused": { at, reason } } },
        filterValues: { tenantId: deps.systemTenantId, status: subscription.status },
        models: deps.models,
    });
    if (writeMissed(write)) return;
    const todo = paid
        ? "paid subscription not activated; refund it"
        : "authorized subscription not activated; its payment is missing, too small or refunded: check before refunding";
    console.error(`[activatePaidSubscriptions] ALERT: ${todo}`, {
        subscriptionId: subscription._id.toString(),
        reason,
    });
    if (!deps.addItemToDb) return;
    await writeSystemAuditLog(
        {
            systemTenantId: deps.systemTenantId,
            action: paid ? SYSTEM_BILLING_AUDIT_ACTIONS.paidActivationRefused : SYSTEM_BILLING_AUDIT_ACTIONS.unpaidActivationRefused,
            targetModel: "Subscription",
            targetId: subscription._id.toString(),
            targetTenantId: subscription.parent_id.toString(),
            reason: paid ? reason : `${reason}: ${todo}`,
            before: { status: subscription.status },
            after: { status: subscription.status, activationRefused: true },
        },
        { addItemToDb: deps.addItemToDb, models: deps.models },
    );
}

/**
 * Ends a paid or authorized row the activation rule refused, so the provider stops billing
 * it next to the newer plan (`cancel-superseded` job). Audited first: a
 * failure in between is retried by the next run.
 */
async function endRefusedActivation(
    subscription: SubscriptionDoc,
    reason: string,
    paid: boolean,
    newerActive: SubscriptionDoc | undefined,
    deps: LifecycleDependencies,
): Promise<void> {
    await recordRefusedActivation(subscription, reason, paid, deps);
    if (!newerActive) return;
    // A PayPal charge proves the payer authorized the subscription; a
    // MercadoPago proration is a separate payment and doesn't.
    if (storedProviderSubscription(subscription)?.provider === "paypal") {
        await markProviderSubscriptionAuthorized(subscription, null, deps);
    }
    await markSubscriptionSuperseded(
        {
            subscription,
            supersededBy: newerActive._id,
            reason: "newer_subscription_active",
            systemTenantId: deps.systemTenantId,
            models: deps.models,
            fromStatus: subscription.status,
        },
        deps,
    );
}

/**
 * Records the authorization on the subscription and its still-`pending`
 * checkout session (compare-and-set) once the fallback activated it, as the
 * activation webhook does.
 */
async function approveActivatedCheckoutSession(
    subscription: SubscriptionDoc,
    deps: Pick<LifecycleDependencies, "getDataFromDb" | "updateItemFromDb" | "models" | "systemTenantId">,
): Promise<void> {
    const session = await findProviderSubscriptionSession(subscription._id, deps.systemTenantId, deps.getDataFromDb, deps.models);
    await markProviderSubscriptionAuthorized(subscription, session, deps);
    if (!session || session.status !== "pending") return;
    await deps.updateItemFromDb({
        category: "checkoutSessions",
        id: session._id.toString(),
        data: { status: "approved" },
        filterValues: { tenantId: deps.systemTenantId, status: "pending" },
        models: deps.models,
    });
}

/**
 * Activate subscriptions with pending_activation status that have a paid invoice
 *
 * Finds subscriptions where:
 * - status: "pending_activation"
 * - Has matching invoice with status: "paid"
 *
 * Action: Set status to "active", calculate currentPeriodStart/End. A paid or
 * provider-authorized row that a newer active plan overtook ends instead (also
 * while it still waits for a payment), so the provider never bills both.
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
        isBillingEnabledForIndustry,
    } = deps;

    const result: LifecycleResult = {
        processed: 0,
        failed: 0,
        errors: [],
    };

    try {
        // pending_activation subscriptions, plus authorized ones still waiting for a payment
        const subscriptions = await executeSubscriptionQuery(
            getPendingActivationSubscriptionsQuery,
            systemTenantId,
            getDataFromDb,
            models,
        );

        console.log(
            `[activatePaidSubscriptions] Found ${subscriptions.length} subscriptions awaiting activation`,
        );

        // Process each subscription
        for (const subscription of subscriptions) {
            try {
                // SECURITY: only a platform-issued (SYSTEM tenant) invoice backed by
                // a verified provider payment activates; a status edit never does.
                const paid = await hasVerifiedPlatformPayment({
                    subscription,
                    systemTenantId,
                    getDataFromDb,
                    models,
                });
                // An authorized row bills at the provider even when its charge
                // was too small or refunded: it still ends when refused below.
                if (!paid && !storedProviderSubscription(subscription)?.authorizedAt) {
                    console.log(
                        `[activatePaidSubscriptions] No verified platform payment for subscription ${subscription._id}, skipping`,
                    );
                    continue;
                }

                const now = new Date();

                // Same rule as the activation webhook: never supersede a NEWER
                // active subscription (e.g. a later checkout or an operator comp).
                const { refusal, others: oldSubscriptions, periodSwitchFrom } = await checkActivation(subscription, systemTenantId, deps);
                if (periodSwitchFrom) {
                    await endRefusedPeriodSwitch({ subscription, activeSubscription: periodSwitchFrom, systemTenantId, models }, deps);
                    continue;
                }
                if (refusal) {
                    await endRefusedActivation(subscription, refusal, paid, oldSubscriptions[0], deps);
                    continue;
                }
                // A row still waiting for its payment is activated by its payment event, not here.
                if (!paid || subscription.status !== "pending_activation") {
                    console.log(
                        `[activatePaidSubscriptions] No verified platform payment for subscription ${subscription._id}, skipping`,
                    );
                    continue;
                }

                // The old subscription is ended here and its provider
                // subscription cancelled by the cancel-superseded job.
                const superseded: SubscriptionDoc[] = [];
                for (const oldSub of oldSubscriptions ?? []) {
                    const ended = await markSubscriptionSuperseded(
                        {
                            subscription: oldSub,
                            supersededBy: subscription._id,
                            reason: "replaced_by_paid_activation",
                            systemTenantId,
                            models,
                            now,
                        },
                        { updateItemFromDb, secureBroadcast },
                    );
                    if (!ended) continue;
                    superseded.push(oldSub);
                    console.log(
                        `[activatePaidSubscriptions] Cancelled old subscription: ${oldSub._id}`,
                    );
                }

                const { currentPeriodStart, currentPeriodEnd } = activationPeriod(subscription, now);

                // Update subscription to active
                const activation = await updateItemFromDb({
                    category: "subscriptions",
                    id: subscription._id.toString(),
                    data: {
                        status: "active",
                        currentPeriodStart,
                        currentPeriodEnd,
                        startAt: now,
                        // A verified payment supersedes any comp marker.
                        meta: { compedBy: null },
                    },
                    // Compare-and-set: only a still-pending SYSTEM subscription.
                    filterValues: {
                        tenantId: systemTenantId,
                        status: "pending_activation",
                    },
                    models,
                });

                if (writeMissed(activation)) {
                    await handleMissedPaidActivation(subscription, superseded, now, deps, result);
                    continue;
                }

                // Same tenant sync as the activation webhook: a paid plan
                // unfreezes a tenant paused while it awaited payment.
                await approveActivatedCheckoutSession(subscription, deps);
                await updateTenantStatusFromPlan(
                    {
                        planId: subscription.planId?.toString(),
                        tenantId: subscription.parent_id.toString(),
                        models,
                    },
                    { getDataFromDb, updateItemFromDb, secureBroadcast, isBillingEnabledForIndustry },
                );

                // Broadcast update via websocket
                await secureBroadcast({
                    event: "category:itemUpdated",
                    category: "subscriptions",
                    itemId: subscription._id.toString(),
                    tenantId: subscription.parent_id.toString(),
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
 * The activation compare-and-set of `activatePaidSubscriptions` matched
 * nothing: the row left `pending_activation` meanwhile. The plans it just
 * superseded are restored (unless the row is active after all), and a row
 * that did not end up active is reported as failed.
 */
async function handleMissedPaidActivation(
    subscription: SubscriptionDoc,
    superseded: SubscriptionDoc[],
    now: Date,
    deps: LifecycleDependencies,
    result: LifecycleResult,
): Promise<void> {
    const restored = await restoreSupersededSubscriptions(
        { subscriptions: superseded, supersededBy: subscription._id, now, systemTenantId: deps.systemTenantId, models: deps.models },
        deps,
    );
    const current = (await deps.getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: { _id: subscription._id, tenantId: deps.systemTenantId },
        models: deps.models,
    }))?.[0];
    if (current?.status === "active") {
        console.log(`[activatePaidSubscriptions] ${subscription._id} was activated meanwhile by another writer`);
        return;
    }
    const error = `Activation missed: subscription is ${current?.status ?? "gone"}; ${restored} superseded plan(s) restored`;
    console.warn(`[activatePaidSubscriptions] ${subscription._id}: ${error}`);
    result.failed++;
    result.errors.push({ subscriptionId: subscription._id, error });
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
        isBillingEnabledForIndustry,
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
        const groupedByParent: Map<string, SubscriptionDoc[]> = new Map();
        for (const subscription of subscriptions) {
            const parentId = subscription.parent_id?.toString();
            if (!parentId) continue;

            const group = groupedByParent.get(parentId);
            if (group) group.push(subscription);
            else groupedByParent.set(parentId, [subscription]);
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
                (a, b) => toDate(b.createdAt).getTime() - toDate(a.createdAt).getTime(),
            );

            // Keep the first one (most recent), cancel the rest
            const [keeper, ...duplicates] = parentSubscriptions;
            if (!keeper) continue; // never empty: checked above

            console.log(
                `[cleanupDuplicateActiveSubscriptions] Keeping most recent subscription: ${keeper._id}`,
            );

            // Cancel duplicates
            for (const duplicate of duplicates) {
                try {
                    // Ended here; its provider subscription is cancelled by
                    // the cancel-superseded job.
                    const ended = await markSubscriptionSuperseded(
                        {
                            subscription: duplicate,
                            supersededBy: keeper._id,
                            reason: "duplicate_active",
                            systemTenantId,
                            models,
                        },
                        { updateItemFromDb, secureBroadcast },
                    );
                    if (!ended) continue;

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

            // Update tenant status based on keeper's plan (paused for free, active for paid)
            try {
                await updateTenantStatusFromPlan(
                    {
                        planId: keeper.planId?.toString(),
                        tenantId: parentId,
                        models,
                    },
                    { getDataFromDb, updateItemFromDb, secureBroadcast, isBillingEnabledForIndustry },
                );
            } catch (error) {
                console.error(
                    `[cleanupDuplicateActiveSubscriptions] Failed to update tenant ${parentId} status:`,
                    error,
                );
                // Don't add to failed count - subscription cleanup succeeded
            }
        }

        console.log(
            `[cleanupDuplicateActiveSubscriptions] Complete. Processed: ${result.processed}, Failed: ${result.failed}`,
        );

        return result;
    } catch (error) {
        console.error(
            "[cleanupDuplicateActiveSubscriptions] Fatal error:",
            error,
        );
        throw error;
    }
}

/**
 * Provider-agnostic webhook dispatcher.
 *
 * Receives a {@link CanonicalPaymentEvent} (already parsed and verified by a
 * PaymentProvider) and performs all DB-writing business logic: subscription
 * state transitions, invoice/transaction creation, tenant status updates, and
 * WebhookEvent dedup.  No PayPal-specific knowledge lives here — this module
 * can be driven by any future provider whose `parseWebhookEvent` produces a
 * canonical event.
 *
 * All heavy-lifting helpers are REUSED, never re-implemented:
 *   - processPaymentWebhook       → ./webhook.ts
 *   - updateSubscriptionFromWebhook → ./webhook.ts
 *   - createRecurringInvoiceAndTransaction → ./webhook.ts
 *   - updateTenantStatusFromPlan   → ./tenantStatus.ts
 *
 * @package @moix197/payments
 */

import type { CanonicalPaymentEvent } from "../interface";
import type { PaymentStatus } from "@moix197/helpers";
import {
    processPaymentWebhook,
    parsePaymentReference,
    updateSubscriptionFromWebhook,
    createRecurringInvoiceAndTransaction,
} from "./webhook";
import { updateTenantStatusFromPlan } from "./tenantStatus";
import { isTerminalStatus, isObjectIdString } from "@moix197/helpers";
import {
    isRecord,
    type AddItemToDb,
    type DeleteItemFromDb,
    type GetDataFromDb,
    type InvoiceDoc,
    type ModelRegistry,
    type SecureBroadcast,
    type SubscriptionDoc,
    type TransactionDoc,
    type UpdateItemFromDb,
    type WebhookEventDoc,
} from "../documents";
import { readPayPalWebhookResource } from "./paypalPayload";
import { assertWriteMatched } from "./assertWriteMatched";

// ==================== TYPES ====================

export interface WebhookDispatchDeps {
    getDataFromDb: GetDataFromDb;
    addItemToDb: AddItemToDb;
    updateItemFromDb: UpdateItemFromDb;
    secureBroadcast: SecureBroadcast;
    /**
     * Map a raw provider status string to a PaymentStatus.
     * The PayPal route injects `provider.mapPaymentStatus`; other providers
     * supply their own mapping. Defaults to treating unknown strings as
     * "pending" when omitted.
     */
    mapPaymentStatus?: (status: string) => PaymentStatus;
    /**
     * Used to release the WebhookEvent dedup claim when processing throws, so
     * the provider's retry is re-processed instead of short-circuiting as
     * `already_processed`. When omitted the claim is only marked `failed`.
     */
    deleteItemFromDb?: DeleteItemFromDb;
    models: ModelRegistry;
}

export interface WebhookDispatchResult {
    status:
        | "processed"
        | "already_processed"
        | "ignored"
        | "error";
    transactionId?: string;
    invoiceStatus?: string;
    message?: string;
    /**
     * With `status: "error"`: the record may appear later (e.g. a refund that
     * arrives before its capture was recorded), so the dispatcher throws and
     * the provider retries. Other errors are acknowledged; neither is marked
     * `success`, so a redelivery is reprocessed.
     */
    retryable?: boolean;
}

/** Thrown for a retryable `error` result: the route answers 5xx so the provider retries. */
export class RetryableWebhookError extends Error {}

// ==================== DISPATCHER ====================

/**
 * Process a pre-verified, pre-parsed canonical webhook event.
 *
 * This is the canonical entry-point for all provider webhook processing.
 * It first attempts a WebhookEvent dedup insert keyed on
 * (tenantId, provider, providerEventId). A duplicate-key error (code 11000)
 * short-circuits with `"already_processed"`.
 *
 * The caller is responsible for:
 * - Verifying the webhook signature via `provider.verifyWebhookSignature`.
 * - Parsing the raw event via `provider.parseWebhookEvent`.
 * - Passing a `providerName` string (e.g. "paypal") for the dedup record.
 */
export async function dispatchWebhookEvent(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps,
    providerName: string = "unknown"
): Promise<WebhookDispatchResult> {
    const { addItemToDb, updateItemFromDb, models } = deps;

    // Event-level dedup: insert a WebhookEvent record. Duplicate-key (11000)
    // means the event was seen before — see `reclaimWebhookEvent`.
    let webhookEventRecord: WebhookEventDoc | null;
    try {
        webhookEventRecord = await addItemToDb<WebhookEventDoc>({
            category: "webhookEvents",
            data: {
                provider: providerName,
                providerEventId: event.providerEventId,
                eventType: event.type,
                processedAt: new Date(),
                resultStatus: "processing",
                tenantId: event.tenantId,
            },
            models,
        });
    } catch (err) {
        if (!isRecord(err) || err.code !== 11000) throw err;
        webhookEventRecord = await reclaimWebhookEvent(event, deps, providerName);
        if (!webhookEventRecord) return { status: "already_processed" };
    }

    const markWebhookEvent = async (resultStatus: "success" | "failed") => {
        if (!webhookEventRecord?._id) return;
        try {
            await updateItemFromDb({
                category: "webhookEvents",
                id: webhookEventRecord._id.toString(),
                data: { resultStatus },
                models,
                filterValues: { tenantId: event.tenantId },
            });
        } catch {
            // Best-effort bookkeeping — never block the webhook response
            // on a failure to update the dedup record.
        }
    };

    // Release the claim so the provider's retry (triggered by the non-2xx the
    // re-thrown error produces) is processed again rather than being swallowed
    // by the unique index as `already_processed`. Falls back to marking the
    // record `failed` when no delete dep is wired or the delete itself fails.
    const releaseWebhookEvent = async () => {
        if (webhookEventRecord?._id && deps.deleteItemFromDb) {
            try {
                await deps.deleteItemFromDb({
                    category: "webhookEvents",
                    id: webhookEventRecord._id.toString(),
                    models,
                    filterValues: { tenantId: event.tenantId },
                });
                return;
            } catch {
                // Fall through to best-effort "failed" bookkeeping.
            }
        }
        await markWebhookEvent("failed");
    };

    let result: WebhookDispatchResult;
    try {
        result = await dispatchEventInner(event, deps, providerName);
    } catch (err) {
        await releaseWebhookEvent();
        throw err;
    }
    // Only real outcomes consume the dedup claim. Retries stop once the provider
    // gives up or the signature check rejects the event as stale.
    if (result.status === "error" && result.retryable) {
        await releaseWebhookEvent();
        throw new RetryableWebhookError(result.message ?? "Webhook event not processable yet; retry later");
    }
    await markWebhookEvent(result.status === "error" ? "failed" : "success");
    return result;
}

/**
 * Tenant owning the refunded/reversed payment: the tenant prefix of the payment
 * reference (signed body or provider API, see CanonicalPaymentEvent), else the
 * event's own (system) tenant for platform billing. null = malformed reference.
 */
function resolvePaymentOwnerTenantId(event: CanonicalPaymentEvent, providerName: string): string | null {
    if (!event.paymentReference) return event.tenantId;
    const ref = parsePaymentReference({
        referenceString: event.paymentReference,
        provider: providerName === "mercadopago" ? "mercadopago" : "paypal",
    });
    return ref && isObjectIdString(ref.tenantId) ? ref.tenantId : null;
}

/**
 * A claim older than this while still `processing` belongs to an attempt that
 * died without releasing it (function timeout / crash).
 */
export const WEBHOOK_CLAIM_STALE_MS = 10 * 60 * 1000;

/**
 * Resolve a duplicate-key collision on the WebhookEvent claim.
 *
 * - `success` (or record gone) → null: a true replay, acknowledge it.
 * - `processing`, fresh → throw: another attempt is in flight; a non-2xx makes
 *   the provider retry later instead of the event being dropped if that
 *   attempt dies.
 * - `failed`, or `processing` but stale → take the claim over with a
 *   compare-and-set on (resultStatus, processedAt) and reprocess, so a
 *   consumed-but-unfinished claim never blocks the provider's retry.
 */
async function reclaimWebhookEvent(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps,
    providerName: string
): Promise<WebhookEventDoc | null> {
    const existing = (
        await deps.getDataFromDb<WebhookEventDoc>({
            category: "webhookEvents",
            data: {
                tenantId: event.tenantId,
                provider: providerName,
                providerEventId: event.providerEventId,
            },
            models: deps.models,
        })
    )?.[0];
    if (!existing || existing.resultStatus === "success") return null;

    const ageMs = Date.now() - new Date(existing.processedAt ?? 0).getTime();
    const isStale = !(ageMs < WEBHOOK_CLAIM_STALE_MS);
    if (existing.resultStatus === "processing" && !isStale) {
        throw new Error("Webhook event is already being processed; retry later");
    }

    const res = await deps.updateItemFromDb({
        category: "webhookEvents",
        id: existing._id.toString(),
        data: { resultStatus: "processing", processedAt: new Date() },
        filterValues: {
            tenantId: event.tenantId,
            resultStatus: existing.resultStatus,
            processedAt: existing.processedAt,
        },
        models: deps.models,
    });
    // Lost the takeover race to a concurrent retry.
    if (isRecord(res) && typeof res.matchedCount === "number" && res.matchedCount === 0) {
        throw new Error("Webhook event is already being processed; retry later");
    }
    return existing;
}

// ==================== INNER DISPATCH (no dedup) ====================

async function dispatchEventInner(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps,
    providerName: string = "unknown"
): Promise<WebhookDispatchResult> {
    switch (event.type) {
        case "subscription.activated":
            return dispatchSubscriptionActivated(event, deps);

        case "subscription.cancelled":
            return dispatchSubscriptionCancelled(event, deps);

        case "subscription.expired":
            return dispatchSubscriptionExpired(event, deps);

        case "subscription.suspended":
            return dispatchSubscriptionSuspended(event, deps, "Subscription suspended");

        case "subscription.payment_failed":
            return dispatchSubscriptionSuspended(event, deps, "Subscription payment failed — suspended");

        case "subscription.payment_completed":
            return dispatchSubscriptionPaymentCompleted(event, deps, providerName);

        case "payment.completed": {
            // One-time payment capture — needs invoice lookup
            // The captureId is stored on the event; we also need the raw body
            // to find customId / invoice reference. Fall through to the
            // PayPal-style refund-lookup helper below.
            return dispatchPaymentCompleted(event, deps);
        }

        case "payment.failed": {
            return dispatchPaymentFailed(event, deps);
        }

        case "payment.refunded":
        case "payment.reversed": {
            // One-time payments are stored under the customer tenant, not the event's system tenant.
            const ownerTenantId = resolvePaymentOwnerTenantId(event, providerName);
            if (!ownerTenantId) {
                return { status: "error", message: "Invalid payment reference on refund/reversal" };
            }
            const handler = event.type === "payment.refunded" ? handleRefund : handleReversal;
            return handler(event, ownerTenantId, deps.models, {
                getDataFromDb: deps.getDataFromDb,
                updateItemFromDb: deps.updateItemFromDb,
                secureBroadcast: deps.secureBroadcast,
            });
        }

        case "ignored":
            return {
                status: "ignored",
                message: `Event type '${event.type}' not processed`,
            };

        default:
            return {
                status: "ignored",
                message: `Unknown canonical event type`,
            };
    }
}

// ==================== SUBSCRIPTION HANDLERS ====================

async function dispatchSubscriptionActivated(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps
): Promise<WebhookDispatchResult> {
    const {
        getDataFromDb,
        updateItemFromDb,
        secureBroadcast,
        models,
    } = deps;
    const systemTenantId = event.tenantId;

    // Step 1: Resolve the Subscription record without writing (readOnly).
    // We need parent_id to scope the cancel query before flipping this sub to
    // active — otherwise the unique-active index can reject activation when an
    // old active sub still exists.
    const resolved = await updateSubscriptionFromWebhook(
        {
            providerSubscriptionId: event.providerSubscriptionId!,
            subscriptionData: {},
            tenantId: systemTenantId,
            models,
            readOnly: true,
        },
        { getDataFromDb, updateItemFromDb }
    );

    // A locally cancelled/expired subscription is never resurrected: the
    // dedup key is state-aware, so a re-notified `authorized` PreApproval
    // (e.g. metadata change before the provider-side cancel lands) must not
    // re-activate it and cancel the subscription that replaced it.
    if (isEndedSubscriptionStatus(resolved.subscription.status)) {
        return {
            status: "ignored",
            message: `Subscription already ${resolved.subscription.status}; activation ignored`,
        };
    }

    // Step 2: Cancel any other active subs for this tenant BEFORE activating.
    const oldSubscriptions = await getDataFromDb<SubscriptionDoc>({
        category: "subscriptions",
        data: {
            tenantId: systemTenantId,
            parent_id: resolved.subscription.parent_id,
            parentModel: "Tenant",
            status: "active",
            _id: { $ne: resolved.subscription._id },
        },
        models,
    });

    for (const oldSub of oldSubscriptions) {
        await updateItemFromDb({
            category: "subscriptions",
            id: oldSub._id.toString(),
            data: { status: "cancelled", cancelAt: new Date() },
            models,
            filterValues: { tenantId: systemTenantId },
        });
        await secureBroadcast({
            event: "category:itemUpdated",
            category: "subscriptions",
            itemId: oldSub._id.toString(),
            tenantId: oldSub.parent_id.toString(),
        });
    }

    // Step 3: Activate the new subscription.
    const result = await updateSubscriptionFromWebhook(
        {
            providerSubscriptionId: event.providerSubscriptionId!,
            subscriptionData: { status: "active" },
            updateCheckoutSession: true,
            tenantId: systemTenantId,
            models,
            preResolved: resolved,
        },
        { getDataFromDb, updateItemFromDb }
    );

    // Handle mid-trial upgrade: clear trial flag and unfreeze tenant
    if (result.subscription?.meta?.trial?.isTrial) {
        console.log(
            `[Webhook] Subscription ${result.subscription._id} was upgraded from trial`
        );
        await updateItemFromDb({
            category: "subscriptions",
            id: result.subscription._id.toString(),
            data: { "meta.trial.isTrial": false },
            models,
            filterValues: { tenantId: systemTenantId },
        });
        console.log(
            `[Webhook] Cleared trial flag for subscription ${result.subscription._id}`
        );
    }

    await updateTenantStatusFromPlan(
        {
            planId: result.subscription.planId?.toString(),
            tenantId: result.subscription.parent_id.toString(),
            models,
        },
        { getDataFromDb, updateItemFromDb, secureBroadcast }
    );

    await secureBroadcast({
        event: "category:itemUpdated",
        category: "subscriptions",
        itemId: result.subscription._id.toString(),
        tenantId: result.subscription.parent_id.toString(),
    });

    if (result.checkoutSession) {
        await secureBroadcast({
            event: "category:itemUpdated",
            category: "checkoutSessions",
            itemId: result.checkoutSession._id.toString(),
            tenantId: result.subscription.parent_id.toString(),
        });
    }

    return {
        status: "processed",
        message: "Subscription activated",
        invoiceStatus: result.subscription.status,
    };
}

async function dispatchSubscriptionCancelled(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps
): Promise<WebhookDispatchResult> {
    const { getDataFromDb, updateItemFromDb, secureBroadcast, models } = deps;
    const systemTenantId = event.tenantId;

    const result = await updateSubscriptionFromWebhook(
        {
            providerSubscriptionId: event.providerSubscriptionId!,
            subscriptionData: {},
            tenantId: systemTenantId,
            models,
        },
        { getDataFromDb, updateItemFromDb }
    );

    const updateData: { cancelAt?: SubscriptionDoc["currentPeriodEnd"] } = {};
    if (
        !result.subscription.cancelAt &&
        result.subscription.currentPeriodEnd
    ) {
        updateData.cancelAt = result.subscription.currentPeriodEnd;
    }

    if (Object.keys(updateData).length > 0) {
        await updateItemFromDb({
            category: "subscriptions",
            id: result.subscription._id.toString(),
            data: updateData,
            models,
            filterValues: { tenantId: systemTenantId },
        });
        console.log(
            `Set cancelAt to ${updateData.cancelAt} for subscription ${result.subscription._id} - user keeps access until then`
        );
        await secureBroadcast({
            event: "category:itemUpdated",
            category: "subscriptions",
            itemId: result.subscription._id.toString(),
            tenantId: result.subscription.parent_id.toString(),
        });
    }

    return {
        status: "processed",
        message:
            "Subscription will remain active until end of billing period",
        invoiceStatus: result.subscription.status,
    };
}

async function dispatchSubscriptionExpired(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps
): Promise<WebhookDispatchResult> {
    const { getDataFromDb, updateItemFromDb, secureBroadcast, models } = deps;
    const systemTenantId = event.tenantId;

    const result = await updateSubscriptionFromWebhook(
        {
            providerSubscriptionId: event.providerSubscriptionId!,
            subscriptionData: { status: "expired", cancelAt: new Date() },
            tenantId: systemTenantId,
            models,
        },
        { getDataFromDb, updateItemFromDb }
    );

    await secureBroadcast({
        event: "category:itemUpdated",
        category: "subscriptions",
        itemId: result.subscription._id.toString(),
        tenantId: result.subscription.parent_id.toString(),
    });

    return {
        status: "processed",
        message: "Subscription expired",
        invoiceStatus: result.subscription.status,
    };
}

async function dispatchSubscriptionSuspended(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps,
    message: string = "Subscription suspended"
): Promise<WebhookDispatchResult> {
    const { getDataFromDb, updateItemFromDb, secureBroadcast, models } = deps;
    const systemTenantId = event.tenantId;

    // For proration payment_failed events (MercadoPago one-off Preference),
    // providerSubscriptionId is absent — subscriptionId carries our MongoDB _id.
    // In that case, look up the subscription directly by _id rather than via
    // CheckoutSession (which is linked to the PreApproval, not the Preference).
    if (!event.providerSubscriptionId && event.subscriptionId) {
        const subs = await getDataFromDb<SubscriptionDoc>({
            category: "subscriptions",
            data: {
                _id: event.subscriptionId,
                tenantId: systemTenantId,
            },
            models,
        });

        if (!subs || subs.length === 0) {
            throw new Error(
                `Subscription not found for payment_failed event: ${event.subscriptionId}`
            );
        }

        const subscription = subs[0];
        await updateItemFromDb({
            category: "subscriptions",
            id: subscription._id.toString(),
            data: { status: "suspended" },
            models,
            filterValues: { tenantId: systemTenantId },
        });

        await secureBroadcast({
            event: "category:itemUpdated",
            category: "subscriptions",
            itemId: subscription._id.toString(),
            tenantId: subscription.parent_id.toString(),
        });

        return {
            status: "processed",
            message,
            invoiceStatus: subscription.status,
        };
    }

    const result = await updateSubscriptionFromWebhook(
        {
            providerSubscriptionId: event.providerSubscriptionId!,
            subscriptionData: { status: "suspended" },
            tenantId: systemTenantId,
            models,
        },
        { getDataFromDb, updateItemFromDb }
    );

    await secureBroadcast({
        event: "category:itemUpdated",
        category: "subscriptions",
        itemId: result.subscription._id.toString(),
        tenantId: result.subscription.parent_id.toString(),
    });

    return {
        status: "processed",
        message,
        invoiceStatus: result.subscription.status,
    };
}

async function dispatchSubscriptionPaymentCompleted(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps,
    providerName: string = "unknown"
): Promise<WebhookDispatchResult> {
    const {
        getDataFromDb,
        addItemToDb,
        updateItemFromDb,
        secureBroadcast,
        models,
    } = deps;
    const systemTenantId = event.tenantId;

    // Resolve the subscription record.
    //
    // PayPal path: providerSubscriptionId is set (the PayPal subscription id,
    //   which matches checkoutSession.providerSessionId).
    //
    // MercadoPago subscription_authorized_payment path: providerSubscriptionId is
    //   NOT set because the MP Payment API does not return the PreApproval id.
    //   Instead, the canonical event carries subscriptionId (our MongoDB _id,
    //   resolved from external_reference = "tenantId:subscriptionId").
    //
    // Webhook-before-session race: if neither providerSubscriptionId nor
    //   subscriptionId yields a record, updateSubscriptionFromWebhook throws
    //   "Subscription not found…". That throw propagates to the route, causing a
    //   non-2xx response so the provider retries the webhook.
    let subscription: SubscriptionDoc;

    if (event.providerSubscriptionId) {
        // Standard path: look up via provider session id on CheckoutSession.
        ({ subscription } = await updateSubscriptionFromWebhook(
            {
                providerSubscriptionId: event.providerSubscriptionId,
                subscriptionData: {},
                tenantId: systemTenantId,
                models,
            },
            { getDataFromDb, updateItemFromDb }
        ));
    } else if (event.subscriptionId) {
        // MP authorized_payment path: subscriptionId is our MongoDB _id.
        // Direct lookup by _id + tenantId (no CheckoutSession traversal needed).
        const subs = await getDataFromDb<SubscriptionDoc>({
            category: "subscriptions",
            data: {
                _id: event.subscriptionId,
                tenantId: systemTenantId,
            },
            models,
        });
        if (!subs || subs.length === 0) {
            // Explicit check — webhook arrived before CheckoutSession/Subscription
            // was committed. Non-2xx response triggers MP retry.
            throw new Error(
                `CheckoutSession not found: ${event.subscriptionId} (webhook-before-session race — MP will retry)`
            );
        }
        subscription = subs[0];
    } else {
        throw new Error(
            "subscription.payment_completed event is missing both providerSubscriptionId and subscriptionId"
        );
    }

    // GUARD: Update status to pending_activation on first payment only
    if (subscription.status === "payment_session_pending") {
        await updateItemFromDb({
            category: "subscriptions",
            id: subscription._id.toString(),
            data: { status: "pending_activation" },
            models,
            filterValues: { tenantId: systemTenantId },
        });
        await secureBroadcast({
            event: "category:itemUpdated",
            category: "subscriptions",
            itemId: subscription._id.toString(),
            tenantId: subscription.parent_id.toString(),
        });
        console.log(
            `✓ First payment completed - subscription ${subscription._id} moved to pending_activation`
        );
    }

    const { invoice, transaction } =
        await createRecurringInvoiceAndTransaction(
            {
                subscription,
                saleId: event.captureId!,
                amount: event.amount ?? 0,
                currency: event.currency ?? "USD",
                tenantId: systemTenantId,
                provider: (providerName === "mercadopago" || providerName === "paypal")
                    ? providerName
                    : "paypal",
                meta: event.raw,
                models,
            },
            { addItemToDb, updateItemFromDb, getDataFromDb }
        );

    return {
        status: "processed",
        transactionId: transaction._id.toString(),
        invoiceStatus: invoice.status,
        message: "Recurring payment processed",
    };
}

// ==================== ONE-TIME PAYMENT HANDLERS ====================

async function dispatchPaymentCompleted(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps
): Promise<WebhookDispatchResult> {
    const {
        getDataFromDb,
        addItemToDb,
        updateItemFromDb,
        mapPaymentStatus = defaultMapStatus,
        models,
    } = deps;
    const systemTenantId = event.tenantId;

    // For one-time payment capture events the invoice reference is encoded in
    // the raw body's custom_id (set at order-creation time). We derive it from
    // the captureId stored on the event, but the raw body is authoritative for
    // the invoice reference.
    const raw = event.raw;
    const resource = readPayPalWebhookResource(raw);

    let customId: string = "";
    if (resource?.custom_id) {
        customId = resource.custom_id;
    } else if (resource?.purchase_units?.[0]?.custom_id) {
        customId = resource.purchase_units[0].custom_id;
    }

    const referenceData = parsePaymentReference({
        referenceString: customId,
        provider: "paypal",
    });

    if (!referenceData) {
        return { status: "error", message: "Invalid custom_id format" };
    }

    const { tenantId, invoiceId } = referenceData;

    const invoices = await getDataFromDb<InvoiceDoc>({
        category: "invoices",
        data: { _id: invoiceId, tenantId },
        models,
    });

    if (!invoices || invoices.length === 0) {
        return { status: "error", message: "Invoice not found", retryable: true };
    }

    const invoice = invoices[0];
    const captureStatus = resource?.status ?? resource?.purchase_units?.[0]?.payments?.captures?.[0]?.status ?? "COMPLETED";
    const transactionStatus = mapPaymentStatus(captureStatus);

    const result = await processPaymentWebhook(
        {
            tenantId,
            invoiceId,
            captureId: event.captureId!,
            amount: event.amount ?? 0,
            currency: event.currency ?? "USD",
            status: transactionStatus,
            provider: "paypal",
            payerCustomerId: invoice.payerCustomerId.toString(),
            payerEmail: invoice.billToEmail,
            meta: raw,
            models,
        },
        { getDataFromDb, addItemToDb, updateItemFromDb }
    );

    console.log("PayPal one-time payment processed:", {
        transactionId: result.transaction._id,
        invoiceStatus: result.invoiceStatus,
        isNew: result.isNewTransaction,
    });

    return {
        status: "processed",
        transactionId: result.transaction._id.toString(),
        invoiceStatus: result.invoiceStatus,
    };
}

async function dispatchPaymentFailed(
    event: CanonicalPaymentEvent,
    deps: WebhookDispatchDeps
): Promise<WebhookDispatchResult> {
    const {
        getDataFromDb,
        addItemToDb,
        updateItemFromDb,
        mapPaymentStatus = defaultMapStatus,
        models,
    } = deps;

    const raw = event.raw;
    const resource = readPayPalWebhookResource(raw);

    let customId: string = "";
    if (resource?.custom_id) {
        customId = resource.custom_id;
    } else if (resource?.purchase_units?.[0]?.custom_id) {
        customId = resource.purchase_units[0].custom_id;
    }

    const referenceData = parsePaymentReference({
        referenceString: customId,
        provider: "paypal",
    });

    if (!referenceData) {
        return { status: "error", message: "Invalid custom_id format" };
    }

    const { tenantId, invoiceId } = referenceData;

    const invoices = await getDataFromDb<InvoiceDoc>({
        category: "invoices",
        data: { _id: invoiceId, tenantId },
        models,
    });

    if (!invoices || invoices.length === 0) {
        return { status: "error", message: "Invoice not found", retryable: true };
    }

    const invoice = invoices[0];
    const captureStatus = resource?.status ?? "DENIED";
    const transactionStatus = mapPaymentStatus(captureStatus);

    const result = await processPaymentWebhook(
        {
            tenantId,
            invoiceId,
            captureId: event.captureId!,
            amount: event.amount ?? 0,
            currency: event.currency ?? "USD",
            status: transactionStatus,
            provider: "paypal",
            payerCustomerId: invoice.payerCustomerId.toString(),
            payerEmail: invoice.billToEmail,
            meta: raw,
            models,
        },
        { getDataFromDb, addItemToDb, updateItemFromDb }
    );

    return {
        status: "processed",
        transactionId: result.transaction._id.toString(),
        invoiceStatus: result.invoiceStatus,
    };
}

// ==================== REFUND / REVERSAL HELPERS ====================

type RefundDeps = {
    getDataFromDb: WebhookDispatchDeps["getDataFromDb"];
    updateItemFromDb: WebhookDispatchDeps["updateItemFromDb"];
    secureBroadcast: WebhookDispatchDeps["secureBroadcast"];
};

async function handleRefund(
    event: CanonicalPaymentEvent,
    tenantId: string,
    models: ModelRegistry,
    deps: RefundDeps
): Promise<WebhookDispatchResult> {
    const { getDataFromDb, updateItemFromDb, secureBroadcast } = deps;

    const captureTxnId = event.captureId;
    if (!captureTxnId) {
        return {
            status: "error",
            message: "Refund event missing capture reference",
        };
    }

    const transactions = await getDataFromDb<TransactionDoc>({
        category: "transactions",
        data: { tenantId, transactionId: captureTxnId },
        models,
    });

    if (!transactions || transactions.length === 0) {
        return {
            status: "error",
            message: "Transaction not found for refund",
            retryable: true,
        };
    }

    const transaction = transactions[0];

    // Idempotency: already-refunded transaction short-circuits.
    if (transaction.status === "refunded") {
        return {
            status: "already_processed",
            transactionId: transaction._id.toString(),
            invoiceStatus: "refunded",
        };
    }

    assertWriteMatched(await updateItemFromDb({
        category: "transactions",
        id: transaction._id.toString(),
        data: { status: "refunded", meta: event.raw },
        models,
        filterValues: { tenantId },
    }), "refund transaction");

    const invoices = await getDataFromDb<InvoiceDoc>({
        category: "invoices",
        data: { _id: transaction.invoiceId, tenantId },
        models,
    });

    let invoiceStatus: "refunded" | undefined;
    if (invoices && invoices.length > 0) {
        const invoice = invoices[0];
        assertWriteMatched(await updateItemFromDb({
            category: "invoices",
            id: invoice._id.toString(),
            data: { status: "refunded" },
            models,
            filterValues: { tenantId },
        }), "refund invoice");
        invoiceStatus = "refunded";
        await secureBroadcast({
            event: "category:itemUpdated",
            category: "invoices",
            itemId: invoice._id.toString(),
            tenantId,
        });
    }

    await secureBroadcast({
        event: "category:itemUpdated",
        category: "transactions",
        itemId: transaction._id.toString(),
        tenantId,
    });

    return {
        status: "processed",
        transactionId: transaction._id.toString(),
        invoiceStatus,
        message: "Refund processed",
    };
}

async function handleReversal(
    event: CanonicalPaymentEvent,
    tenantId: string,
    models: ModelRegistry,
    deps: RefundDeps
): Promise<WebhookDispatchResult> {
    const { getDataFromDb, updateItemFromDb, secureBroadcast } = deps;

    const captureTxnId = event.captureId;
    if (!captureTxnId) {
        return {
            status: "error",
            message: "Reversal event missing capture reference",
        };
    }

    const transactions = await getDataFromDb<TransactionDoc>({
        category: "transactions",
        data: { tenantId, transactionId: captureTxnId },
        models,
    });

    if (!transactions || transactions.length === 0) {
        return {
            status: "error",
            message: "Transaction not found for reversal",
            retryable: true,
        };
    }

    const transaction = transactions[0];

    // Reversals map to "failed". Invoice status is intentionally left untouched.
    assertWriteMatched(await updateItemFromDb({
        category: "transactions",
        id: transaction._id.toString(),
        data: { status: "failed", meta: event.raw },
        models,
        filterValues: { tenantId },
    }), "reversal transaction");

    await secureBroadcast({
        event: "category:itemUpdated",
        category: "transactions",
        itemId: transaction._id.toString(),
        tenantId,
    });

    return {
        status: "processed",
        transactionId: transaction._id.toString(),
        message: "Payment reversal recorded",
    };
}

// ==================== DEFAULTS ====================

/** Subscription states that never transition back to `active`. */
function isEndedSubscriptionStatus(status: string | undefined): boolean {
    return status === "cancelled" || (!!status && isTerminalStatus(status));
}

function defaultMapStatus(status: string): PaymentStatus {
    switch (status.toUpperCase()) {
        case "COMPLETED":
        case "APPROVED":
            return "paid";
        case "DENIED":
        case "DECLINED":
        case "FAILED":
            return "failed";
        case "REFUNDED":
            return "refunded";
        case "VOIDED":
            return "void";
        default:
            return "pending";
    }
}

// PayPal webhook event handler — pure business logic, framework-agnostic.
//
// This file is the testable seam for the route at
// `apps/base-app/src/app/api/webhooks/paypal/route.ts`. The route is
// responsible for HTTP concerns (parsing the request, fetching the
// merchant account, verifying the signature with PayPalProvider, returning
// the response). Once the event is verified, the route delegates to
// `processPaypalWebhookEvent` here, passing real DB functions and a
// `secureBroadcast` implementation as DI dependencies.
//
// In tests, the same function is invoked with mocked DB functions and a
// no-op broadcast — no HTTP, no real PayPal calls, no network. Fixtures
// captured from the PayPal sandbox live in
// `packages/payments/src/__tests__/paypal-fixtures/`.

import type { PaymentStatus } from "@moix197/helpers";
import {
    processPaymentWebhook,
    parsePaymentReference,
    updateSubscriptionFromWebhook,
    createRecurringInvoiceAndTransaction,
} from "./webhook";
import { updateTenantStatusFromPlan } from "./tenantStatus";

// ==================== TYPES ====================

export interface PayPalWebhookEvent {
    id: string;
    event_type: string;
    resource: {
        id?: string;
        status?: string;
        amount?: {
            currency_code: string;
            value: string;
        };
        custom_id?: string;
        billing_agreement_id?: string;
        purchase_units?: Array<{
            payments?: {
                captures?: Array<{
                    id: string;
                    status: string;
                    amount: {
                        currency_code: string;
                        value: string;
                    };
                }>;
            };
            custom_id?: string;
        }>;
    };
}

export interface PaypalWebhookHandlerResponse {
    status: string;
    transactionId?: string;
    invoiceStatus?: string;
    message?: string;
}

export interface PaypalWebhookHandlerParams {
    event: PayPalWebhookEvent;
    systemTenantId: string;
    models: any;
}

export interface PaypalWebhookHandlerDeps {
    getDataFromDb: any;
    addItemToDb: any;
    updateItemFromDb: any;
    secureBroadcast: (args: {
        event: string;
        category: string;
        itemId: string;
        tenantId: string;
    }) => Promise<unknown> | unknown;
    mapPaymentStatus: (paypalStatus: string) => PaymentStatus;
}

// ==================== HANDLER ====================

/**
 * Process a verified PayPal webhook event. Caller is responsible for
 * signature verification and merchant-account lookup.
 *
 * Returns the response shape the route writes back to PayPal.
 */
export async function processPaypalWebhookEvent(
    params: PaypalWebhookHandlerParams,
    deps: PaypalWebhookHandlerDeps,
): Promise<PaypalWebhookHandlerResponse> {
    const { event: webhookEvent, systemTenantId, models } = params;
    const { addItemToDb, updateItemFromDb } = deps;

    // Event-level dedup: insert a WebhookEvent record keyed by
    // (tenantId, provider, providerEventId). A duplicate-key error means
    // this event has already been processed — short-circuit.
    let webhookEventRecord: any;
    try {
        webhookEventRecord = await addItemToDb({
            category: "webhookEvents",
            data: {
                provider: "paypal",
                providerEventId: webhookEvent.id,
                eventType: webhookEvent.event_type,
                processedAt: new Date(),
                resultStatus: "processing",
                tenantId: systemTenantId,
            },
            models,
        });
    } catch (err: any) {
        if (err?.code === 11000) {
            return { status: "already_processed" };
        }
        throw err;
    }

    const markWebhookEvent = async (resultStatus: "success" | "failed") => {
        if (!webhookEventRecord?._id) return;
        try {
            await updateItemFromDb({
                category: "webhookEvents",
                id: webhookEventRecord._id.toString(),
                data: { resultStatus },
                models,
            });
        } catch {
            // Best-effort bookkeeping — never block the webhook response
            // on a failure to update the dedup record.
        }
    };

    try {
        const result = await processPaypalWebhookEventInner(params, deps);
        await markWebhookEvent("success");
        return result;
    } catch (err) {
        await markWebhookEvent("failed");
        throw err;
    }
}

async function processPaypalWebhookEventInner(
    params: PaypalWebhookHandlerParams,
    deps: PaypalWebhookHandlerDeps,
): Promise<PaypalWebhookHandlerResponse> {
    const { event: webhookEvent, systemTenantId, models } = params;
    const {
        getDataFromDb,
        addItemToDb,
        updateItemFromDb,
        secureBroadcast,
        mapPaymentStatus,
    } = deps;

    const eventType = webhookEvent.event_type;

    // Handle subscription events
    if (eventType === "BILLING.SUBSCRIPTION.ACTIVATED") {
        // Step 1: Resolve the Subscription record without writing. We need
        // `parent_id` to scope the cancel query before flipping this sub to
        // active — otherwise the unique-active index can reject activation
        // when an old active sub still exists.
        const resolved = await updateSubscriptionFromWebhook(
            {
                providerSubscriptionId: webhookEvent.resource.id!,
                subscriptionData: {},
                tenantId: systemTenantId,
                models: models,
                readOnly: true,
            },
            { getDataFromDb, updateItemFromDb },
        );

        // Step 2: Cancel any other active subs for this tenant BEFORE
        // activating the new one. Clears unique-active index conflicts.
        const oldSubscriptions = await getDataFromDb({
            category: "subscriptions",
            data: {
                tenantId: systemTenantId,
                parent_id: resolved.subscription.parent_id,
                parentModel: "Tenant",
                status: "active",
                _id: { $ne: resolved.subscription._id },
            },
            models: models,
        });

        for (const oldSub of oldSubscriptions) {
            await updateItemFromDb({
                category: "subscriptions",
                id: oldSub._id.toString(),
                data: { status: "cancelled", cancelAt: new Date() },
                models: models,
            });

            await secureBroadcast({
                event: "category:itemUpdated",
                category: "subscriptions",
                itemId: oldSub._id.toString(),
                tenantId: oldSub.parent_id.toString(),
            });
        }

        // Step 3: Activate the new subscription. Pass preResolved so we
        // don't re-query — single lookup per webhook event.
        const result = await updateSubscriptionFromWebhook(
            {
                providerSubscriptionId: webhookEvent.resource.id!,
                subscriptionData: { status: "active" },
                updateCheckoutSession: true,
                tenantId: systemTenantId,
                models: models,
                preResolved: resolved,
            },
            { getDataFromDb, updateItemFromDb },
        );

        // Handle mid-trial upgrade: clear trial flag and unfreeze tenant
        if (result.subscription?.meta?.trial?.isTrial) {
            console.log(
                `[Webhook] Subscription ${result.subscription._id} was upgraded from trial`,
            );

            // Clear trial flag (keep dates for analytics)
            await updateItemFromDb({
                category: "subscriptions",
                id: result.subscription._id.toString(),
                data: {
                    "meta.trial.isTrial": false,
                },
                models: models,
            });

            console.log(
                `[Webhook] Cleared trial flag for subscription ${result.subscription._id}`,
            );

            await updateTenantStatusFromPlan(
                {
                    planId: result.subscription.planId?.toString(),
                    tenantId: result.subscription.parent_id.toString(),
                    models: models,
                },
                { getDataFromDb, updateItemFromDb, secureBroadcast },
            );
        } else {
            // Non-trial subscription activation - also update tenant status
            // The function has built-in no-op if status is already correct
            await updateTenantStatusFromPlan(
                {
                    planId: result.subscription.planId?.toString(),
                    tenantId: result.subscription.parent_id.toString(),
                    models: models,
                },
                { getDataFromDb, updateItemFromDb, secureBroadcast },
            );
        }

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

    if (eventType === "BILLING.SUBSCRIPTION.CANCELLED") {
        // PayPal sends this webhook when subscription is cancelled.
        // This happens immediately after user downgrades (we call PayPal cancel API)
        // BUT user should keep access until currentPeriodEnd (no reimbursements).
        const result = await updateSubscriptionFromWebhook(
            {
                providerSubscriptionId: webhookEvent.resource.id!,
                subscriptionData: {}, // Don't update status yet - just fetch it
                tenantId: systemTenantId,
                models: models,
            },
            { getDataFromDb, updateItemFromDb },
        );

        // Update cancelAt if not already set (safety check)
        // Keep status as "active" so user retains access until period ends.
        // Phase 10 (BullMQ) will set status to "cancelled" when cancelAt arrives.
        const updateData: any = {};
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
                models: models,
            });
            console.log(
                `Set cancelAt to ${updateData.cancelAt} for subscription ${result.subscription._id} - user keeps access until then`,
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

    if (eventType === "BILLING.SUBSCRIPTION.SUSPENDED") {
        const result = await updateSubscriptionFromWebhook(
            {
                providerSubscriptionId: webhookEvent.resource.id!,
                subscriptionData: { status: "suspended" },
                tenantId: systemTenantId,
                models: models,
            },
            { getDataFromDb, updateItemFromDb },
        );

        await secureBroadcast({
            event: "category:itemUpdated",
            category: "subscriptions",
            itemId: result.subscription._id.toString(),
            tenantId: result.subscription.parent_id.toString(),
        });

        return {
            status: "processed",
            message: "Subscription suspended",
            invoiceStatus: result.subscription.status,
        };
    }

    if (eventType === "BILLING.SUBSCRIPTION.PAYMENT.FAILED") {
        // Map to "suspended" — the Subscription enum has no "past_due"
        // state, and the plan's hardening scope does not expand the enum.
        // "suspended" unambiguously represents a payment-blocked subscription
        // and is directly reversible once payment succeeds.
        const result = await updateSubscriptionFromWebhook(
            {
                providerSubscriptionId: webhookEvent.resource.id!,
                subscriptionData: { status: "suspended" },
                tenantId: systemTenantId,
                models: models,
            },
            { getDataFromDb, updateItemFromDb },
        );

        await secureBroadcast({
            event: "category:itemUpdated",
            category: "subscriptions",
            itemId: result.subscription._id.toString(),
            tenantId: result.subscription.parent_id.toString(),
        });

        return {
            status: "processed",
            message: "Subscription payment failed — suspended",
            invoiceStatus: result.subscription.status,
        };
    }

    if (eventType === "BILLING.SUBSCRIPTION.EXPIRED") {
        const result = await updateSubscriptionFromWebhook(
            {
                providerSubscriptionId: webhookEvent.resource.id!,
                subscriptionData: { status: "expired", cancelAt: new Date() },
                tenantId: systemTenantId,
                models: models,
            },
            { getDataFromDb, updateItemFromDb },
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

    if (eventType === "PAYMENT.SALE.COMPLETED") {
        const { subscription } = await updateSubscriptionFromWebhook(
            {
                providerSubscriptionId:
                    webhookEvent.resource.billing_agreement_id!,
                subscriptionData: {}, // Will update lastBilledAt in createRecurringInvoiceAndTransaction
                tenantId: systemTenantId,
                models: models,
            },
            { getDataFromDb, updateItemFromDb },
        );

        // GUARD: Update status to pending_activation on first payment only
        if (subscription.status === "payment_session_pending") {
            await updateItemFromDb({
                category: "subscriptions",
                id: subscription._id.toString(),
                data: { status: "pending_activation" },
                models: models,
            });

            await secureBroadcast({
                event: "category:itemUpdated",
                category: "subscriptions",
                itemId: subscription._id.toString(),
                tenantId: subscription.parent_id.toString(),
            });

            console.log(
                `✓ First payment completed - subscription ${subscription._id} moved to pending_activation`,
            );
        }

        const { invoice, transaction } =
            await createRecurringInvoiceAndTransaction(
                {
                    subscription,
                    saleId: webhookEvent.resource.id!,
                    amount: parseFloat(
                        webhookEvent.resource.amount?.value || "0",
                    ),
                    currency:
                        webhookEvent.resource.amount?.currency_code || "USD",
                    tenantId: systemTenantId,
                    provider: "paypal",
                    meta: webhookEvent,
                    models: models,
                },
                { addItemToDb, updateItemFromDb, getDataFromDb },
            );

        return {
            status: "processed",
            transactionId: transaction._id.toString(),
            invoiceStatus: invoice.status,
            message: "Recurring payment processed",
        };
    }

    // Refund events — merchant-initiated or buyer-initiated refund.
    // Both route to the same refund path: mark Transaction + Invoice "refunded".
    if (
        eventType === "PAYMENT.CAPTURE.REFUNDED" ||
        eventType === "PAYMENT.REFUND.COMPLETED"
    ) {
        return await handleRefund(webhookEvent, systemTenantId, models, {
            getDataFromDb,
            updateItemFromDb,
            secureBroadcast,
        });
    }

    // Reversal is a chargeback/dispute-forced clawback — not a merchant refund.
    // Flag the Transaction as "failed" without touching Invoice status; a
    // dedicated disputed-state flow (out of scope) would replace this later.
    if (eventType === "PAYMENT.CAPTURE.REVERSED") {
        return await handleReversal(webhookEvent, systemTenantId, models, {
            getDataFromDb,
            updateItemFromDb,
            secureBroadcast,
        });
    }

    // Only process payment capture events (one-time payments)
    if (
        eventType !== "PAYMENT.CAPTURE.COMPLETED" &&
        eventType !== "PAYMENT.CAPTURE.DENIED"
    ) {
        return {
            status: "ignored",
            message: `Event ${eventType} not processed`,
        };
    }

    // Extract capture details
    const resource = webhookEvent.resource;
    let captureId: string;
    let captureStatus: string;
    let captureAmount: number;
    let captureCurrency: string;
    let customId: string;

    if (resource.id && resource.status) {
        captureId = resource.id;
        captureStatus = resource.status;
        captureAmount = parseFloat(resource.amount?.value || "0");
        captureCurrency = resource.amount?.currency_code || "USD";
        customId = resource.custom_id || "";
    } else if (resource.purchase_units && resource.purchase_units[0]) {
        const capture = resource.purchase_units[0].payments?.captures?.[0];
        if (!capture) {
            return {
                status: "error",
                message: "No capture data found in webhook",
            };
        }
        captureId = capture.id;
        captureStatus = capture.status;
        captureAmount = parseFloat(capture.amount.value);
        captureCurrency = capture.amount.currency_code;
        customId = resource.purchase_units[0].custom_id || "";
    } else {
        return {
            status: "error",
            message: "Invalid webhook structure",
        };
    }

    const referenceData = parsePaymentReference({
        referenceString: customId,
        provider: "paypal",
    });

    if (!referenceData) {
        return {
            status: "error",
            message: "Invalid custom_id format",
        };
    }

    const { tenantId, invoiceId } = referenceData;

    const invoices = await getDataFromDb({
        category: "invoices",
        data: {
            _id: invoiceId,
            tenantId: tenantId,
        },
        models: models,
    });

    if (!invoices || invoices.length === 0) {
        return {
            status: "error",
            message: "Invoice not found",
        };
    }

    const invoice = invoices[0];

    const transactionStatus = mapPaymentStatus(captureStatus);

    const result = await processPaymentWebhook(
        {
            tenantId: tenantId,
            invoiceId: invoiceId,
            captureId: captureId,
            amount: captureAmount,
            currency: captureCurrency,
            status: transactionStatus,
            provider: "paypal",
            payerCustomerId: invoice.payerCustomerId.toString(),
            payerEmail: invoice.billToEmail,
            meta: webhookEvent,
            models: models,
        },
        {
            getDataFromDb,
            addItemToDb,
            updateItemFromDb,
        },
    );

    console.log("PayPal webhook processed:", {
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

// ==================== REFUND / REVERSAL HELPERS ====================

/**
 * Resolve the original capture's transactionId from a refund event.
 * PAYMENT.CAPTURE.REFUNDED carries `resource.capture_id` pointing to the
 * original capture. PAYMENT.REFUND.COMPLETED sometimes carries an "up" link
 * to the capture; otherwise we fall back to `resource.id` as the lookup key
 * (which matches the plan's stated contract).
 */
function resolveCaptureTransactionId(event: PayPalWebhookEvent): string | null {
    const resource: any = event.resource;
    if (resource?.capture_id) return resource.capture_id;
    const upLink = resource?.links?.find?.((l: any) => l?.rel === "up");
    if (upLink?.href) {
        const match = upLink.href.match(/\/captures\/([^/?]+)/);
        if (match) return match[1];
    }
    return resource?.id ?? null;
}

type RefundDeps = {
    getDataFromDb: PaypalWebhookHandlerDeps["getDataFromDb"];
    updateItemFromDb: PaypalWebhookHandlerDeps["updateItemFromDb"];
    secureBroadcast: PaypalWebhookHandlerDeps["secureBroadcast"];
};

async function handleRefund(
    event: PayPalWebhookEvent,
    tenantId: string,
    models: any,
    deps: RefundDeps,
): Promise<PaypalWebhookHandlerResponse> {
    const { getDataFromDb, updateItemFromDb, secureBroadcast } = deps;

    const captureTxnId = resolveCaptureTransactionId(event);
    if (!captureTxnId) {
        return {
            status: "error",
            message: "Refund event missing capture reference",
        };
    }

    const transactions = await getDataFromDb({
        category: "transactions",
        data: { tenantId, transactionId: captureTxnId },
        models,
    });

    if (!transactions || transactions.length === 0) {
        return {
            status: "error",
            message: "Transaction not found for refund",
        };
    }

    const transaction = transactions[0];

    // Idempotency: replayed refund events short-circuit once the transaction
    // is already marked refunded. WebhookEvent dedup covers the first-level
    // guard; this guards against legacy events predating that model.
    if (transaction.status === "refunded") {
        return {
            status: "already_processed",
            transactionId: transaction._id.toString(),
            invoiceStatus: "refunded",
        };
    }

    await updateItemFromDb({
        category: "transactions",
        id: transaction._id.toString(),
        data: { status: "refunded", meta: event },
        models,
    });

    const invoices = await getDataFromDb({
        category: "invoices",
        data: { _id: transaction.invoiceId, tenantId },
        models,
    });

    let invoiceStatus: "refunded" | undefined;
    if (invoices && invoices.length > 0) {
        const invoice = invoices[0];
        await updateItemFromDb({
            category: "invoices",
            id: invoice._id.toString(),
            data: { status: "refunded" },
            models,
        });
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
    event: PayPalWebhookEvent,
    tenantId: string,
    models: any,
    deps: RefundDeps,
): Promise<PaypalWebhookHandlerResponse> {
    const { getDataFromDb, updateItemFromDb, secureBroadcast } = deps;

    const captureTxnId = resolveCaptureTransactionId(event);
    if (!captureTxnId) {
        return {
            status: "error",
            message: "Reversal event missing capture reference",
        };
    }

    const transactions = await getDataFromDb({
        category: "transactions",
        data: { tenantId, transactionId: captureTxnId },
        models,
    });

    if (!transactions || transactions.length === 0) {
        return {
            status: "error",
            message: "Transaction not found for reversal",
        };
    }

    const transaction = transactions[0];

    // Reversals map to "failed" — a future "disputed" status on the
    // Transaction enum would be the proper target; until that ticket lands
    // "failed" is the closest in-enum representation. Invoice status is
    // intentionally left untouched here — product decides the accounting
    // impact separately.
    await updateItemFromDb({
        category: "transactions",
        id: transaction._id.toString(),
        data: { status: "failed", meta: event },
        models,
    });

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

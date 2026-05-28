// PayPal webhook event handler — thin shim (Phase 2).
//
// This file retains `processPaypalWebhookEvent` as the public API surface so
// that existing routes and tests continue to pass without modification.
// All DB-writing business logic has moved to `webhookDispatcher.ts`; all
// PayPal-to-canonical event-type mapping has moved to `PayPalProvider.parseWebhookEvent`.
//
// This module's only responsibility is to:
//   1. Convert the raw PayPalWebhookEvent to a CanonicalPaymentEvent using the
//      same mapping logic that lives in PayPalProvider.parseWebhookEvent (kept
//      in sync via the inline helper below — no provider instance required so
//      unit tests don't need credentials).
//   2. Delegate to dispatchWebhookEvent with the caller-supplied deps.
//
// Existing tests call processPaypalWebhookEvent with mocked DB deps and a
// mapPaymentStatus fn injected via PaypalWebhookHandlerDeps — those deps are
// forwarded verbatim to dispatchWebhookEvent.

import type { PaymentStatus } from "@moix197/helpers";
import type { CanonicalPaymentEvent } from "../interface";
import {
    dispatchWebhookEvent,
    type WebhookDispatchDeps,
    type WebhookDispatchResult,
} from "./webhookDispatcher";

// ==================== TYPES ====================
// (Preserved verbatim so importers don't break)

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

// ==================== SHIM ====================

/**
 * Process a verified PayPal webhook event. Caller is responsible for
 * signature verification and merchant-account lookup.
 *
 * @deprecated Phase 3 will replace call sites with the new route pattern
 * (verifyWebhookSignature → parseWebhookEvent → dispatchWebhookEvent).
 * Until then this shim bridges the old API to the canonical dispatcher.
 */
export async function processPaypalWebhookEvent(
    params: PaypalWebhookHandlerParams,
    deps: PaypalWebhookHandlerDeps
): Promise<PaypalWebhookHandlerResponse> {
    const { event: webhookEvent, systemTenantId, models } = params;
    const {
        getDataFromDb,
        addItemToDb,
        updateItemFromDb,
        secureBroadcast,
        mapPaymentStatus,
    } = deps;

    // Parse the raw PayPal event into a CanonicalPaymentEvent using inline
    // mapping (no provider instance — keeps unit tests credential-free).
    const canonicalEvent = parsePayPalEventToCanonical(
        webhookEvent,
        systemTenantId
    );

    const dispatchDeps: WebhookDispatchDeps = {
        getDataFromDb,
        addItemToDb,
        updateItemFromDb,
        secureBroadcast,
        mapPaymentStatus,
        models,
    };

    const result: WebhookDispatchResult = await dispatchWebhookEvent(
        canonicalEvent,
        dispatchDeps,
        "paypal"
    );

    // Map WebhookDispatchResult back to PaypalWebhookHandlerResponse so the
    // route (and existing test assertions) continue to work unmodified.
    return result as PaypalWebhookHandlerResponse;
}

// ==================== INLINE CANONICAL PARSER ====================

/**
 * Map a raw PayPal webhook event to a CanonicalPaymentEvent.
 *
 * This mirrors PayPalProvider.parseWebhookEvent but requires no instance so
 * unit tests don't need credentials. Keep both in sync when adding new event
 * types.
 */
function parsePayPalEventToCanonical(
    event: PayPalWebhookEvent,
    systemTenantId: string
): CanonicalPaymentEvent {
    const base = {
        tenantId: systemTenantId,
        providerEventId: event.id,
        raw: event,
    };

    switch (event.event_type) {
        case "BILLING.SUBSCRIPTION.ACTIVATED":
            return {
                ...base,
                type: "subscription.activated",
                providerSubscriptionId: event.resource?.id,
            };

        case "BILLING.SUBSCRIPTION.CANCELLED":
            return {
                ...base,
                type: "subscription.cancelled",
                providerSubscriptionId: event.resource?.id,
            };

        case "BILLING.SUBSCRIPTION.SUSPENDED":
            return {
                ...base,
                type: "subscription.suspended",
                providerSubscriptionId: event.resource?.id,
            };

        case "BILLING.SUBSCRIPTION.PAYMENT.FAILED":
            return {
                ...base,
                type: "subscription.payment_failed",
                providerSubscriptionId: event.resource?.id,
            };

        case "BILLING.SUBSCRIPTION.EXPIRED":
            return {
                ...base,
                type: "subscription.expired",
                providerSubscriptionId: event.resource?.id,
            };

        case "PAYMENT.SALE.COMPLETED":
            return {
                ...base,
                type: "subscription.payment_completed",
                providerSubscriptionId: event.resource?.billing_agreement_id,
                amount: parseFloat(event.resource?.amount?.value ?? "0"),
                currency: event.resource?.amount?.currency_code ?? "USD",
                captureId: event.resource?.id,
            };

        case "PAYMENT.CAPTURE.COMPLETED": {
            const resource: any = event.resource;
            let captureId: string;
            let amount: number;
            let currency: string;

            if (resource?.id && resource?.status) {
                captureId = resource.id;
                amount = parseFloat(resource.amount?.value ?? "0");
                currency = resource.amount?.currency_code ?? "USD";
            } else {
                const capture =
                    resource?.purchase_units?.[0]?.payments?.captures?.[0];
                captureId = capture?.id ?? "";
                amount = parseFloat(capture?.amount?.value ?? "0");
                currency = capture?.amount?.currency_code ?? "USD";
            }

            return {
                ...base,
                type: "payment.completed",
                captureId,
                amount,
                currency,
            };
        }

        case "PAYMENT.CAPTURE.DENIED": {
            const resource: any = event.resource;
            return {
                ...base,
                type: "payment.failed",
                captureId: resource?.id ?? "",
                amount: parseFloat(resource?.amount?.value ?? "0"),
                currency: resource?.amount?.currency_code ?? "USD",
            };
        }

        case "PAYMENT.CAPTURE.REFUNDED":
        case "PAYMENT.REFUND.COMPLETED":
            return {
                ...base,
                type: "payment.refunded",
                captureId: resolveCaptureTransactionId(event as any),
            };

        case "PAYMENT.CAPTURE.REVERSED":
            return {
                ...base,
                type: "payment.reversed",
                captureId: resolveCaptureTransactionId(event as any),
            };

        default:
            return { ...base, type: "ignored" };
    }
}

/**
 * Resolve the original capture's transactionId from a refund/reversal event.
 * Preserved from the original paypalWebhookHandler.ts.
 */
function resolveCaptureTransactionId(event: any): string | undefined {
    const resource: any = event.resource;
    if (resource?.capture_id) return resource.capture_id;
    const upLink = resource?.links?.find?.((l: any) => l?.rel === "up");
    if (upLink?.href) {
        const match = upLink.href.match(/\/captures\/([^/?]+)/);
        if (match) return match[1];
    }
    return resource?.id ?? undefined;
}

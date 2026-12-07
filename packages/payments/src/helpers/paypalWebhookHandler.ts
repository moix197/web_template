// PayPal webhook event handler — thin shim (Phase 2 → cleaned up in Phase 3).
//
// This file retains `processPaypalWebhookEvent` as the public API surface so
// that existing tests continue to pass. The dynamic `[provider]` webhook route
// (Phase 3) calls `PayPalProvider.parseWebhookEvent` + `dispatchWebhookEvent`
// directly and does NOT use this shim.
//
// This module's only responsibility is to:
//   1. Convert the raw PayPalWebhookEvent to a CanonicalPaymentEvent by
//      delegating to `PayPalProvider.parseWebhookEvent` — the canonical mapping
//      lives ONLY there (the inline duplicate was retired in Phase 3). The
//      provider instance is constructed with no real credentials because
//      `parseWebhookEvent` performs pure mapping with no PayPal API calls.
//   2. Delegate to dispatchWebhookEvent with the caller-supplied deps.
//
// Existing tests call processPaypalWebhookEvent with mocked DB deps and a
// mapPaymentStatus fn injected via PaypalWebhookHandlerDeps — those deps are
// forwarded verbatim to dispatchWebhookEvent.

import type { PaymentStatus } from "@moix197/helpers";
import { PayPalProvider } from "../providers/paypal";
import {
    dispatchWebhookEvent,
    type WebhookDispatchDeps,
    type WebhookDispatchResult,
} from "./webhookDispatcher";
import type {
    AddItemToDb,
    GetDataFromDb,
    ModelRegistry,
    SecureBroadcast,
    UpdateItemFromDb,
} from "../documents";
import type { WebhookAuthority } from "./webhookAuthority";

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
        /** Refund / reversal events: the capture being refunded. */
        capture_id?: string;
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
    models: ModelRegistry;
}

export interface PaypalWebhookHandlerDeps {
    getDataFromDb: GetDataFromDb;
    addItemToDb: AddItemToDb;
    updateItemFromDb: UpdateItemFromDb;
    secureBroadcast: SecureBroadcast;
    mapPaymentStatus: (paypalStatus: string) => PaymentStatus;
    /** Forwarded to the dispatcher; omitted = system tenant only. */
    authority?: WebhookAuthority;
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
        authority,
    } = deps;

    // Parse the raw PayPal event into a CanonicalPaymentEvent by delegating to
    // the provider's parseWebhookEvent (the single source of the mapping).
    // No real credentials are needed: parseWebhookEvent is a pure mapping that
    // makes no PayPal API calls.
    const provider = new PayPalProvider(
        { pp_client_id: "", pp_client_secret: "" },
        systemTenantId
    );
    const canonicalEvent = await provider.parseWebhookEvent(
        {},
        webhookEvent,
        { systemTenantId, models, getDataFromDb }
    );

    const dispatchDeps: WebhookDispatchDeps = {
        getDataFromDb,
        addItemToDb,
        updateItemFromDb,
        secureBroadcast,
        mapPaymentStatus,
        models,
        authority,
    };

    const result: WebhookDispatchResult = await dispatchWebhookEvent(
        canonicalEvent,
        dispatchDeps,
        "paypal"
    );

    // Map WebhookDispatchResult back to PaypalWebhookHandlerResponse so the
    // route (and existing test assertions) continue to work unmodified.
    return result;
}

// Package-specific helpers for payment processing
import type { MercadoPagoCredentials, PayPalCredentials } from "./types";
import { getMercadoPagoAccessToken } from "./helpers/mercadopagoCredentials";

export { getMercadoPagoAccessToken };

/**
 * Validate MercadoPago credentials format
 */
export function validateMercadoPagoCredentials(credentials: any): credentials is MercadoPagoCredentials {
    return getMercadoPagoAccessToken(credentials) !== null;
}

/**
 * Validate PayPal credentials format
 */
export function validatePayPalCredentials(credentials: any): credentials is PayPalCredentials {
    return (
        credentials &&
        typeof credentials.pp_client_id === "string" &&
        credentials.pp_client_id.trim().length > 0 &&
        typeof credentials.pp_client_secret === "string" &&
        credentials.pp_client_secret.trim().length > 0
    );
}

/**
 * Format external reference for payment tracking
 */
export function formatExternalReference(tenantId: string, invoiceId?: string, subscriptionId?: string): string {
    const reference = invoiceId || subscriptionId;
    return `${tenantId}:${reference}`;
}

/**
 * Parse external reference to extract tenant and reference IDs
 */
export function parseExternalReference(externalRef: string): { tenantId: string; referenceId: string } | null {
    if (!externalRef || !externalRef.includes(":")) {
        return null;
    }

    const [tenantId, referenceId] = externalRef.split(":", 2);

    if (!tenantId || !referenceId) {
        return null;
    }

    return { tenantId, referenceId };
}

/**
 * Generate webhook URL for environment
 */
export function generateWebhookUrl(baseUrl?: string): string {
    const base = baseUrl || process.env.WEBHOOK_BASE_URL || "http://localhost:3000";
    return `${base}/api/webhooks/mercadopago`;
}

/**
 * Validate currency code
 */
export function isValidCurrency(currency: string): boolean {
    const validCurrencies = ["ARS", "BRL", "CLP", "MXN", "COP", "PEN", "UYU", "USD"];
    return validCurrencies.includes(currency.toUpperCase());
}

// Export payment helper functions
export { findOrCreatePaymentContact } from "./helpers/contact";
export type { FindOrCreateContactParams } from "./helpers/contact";
export { findOrCreatePaymentInvoice } from "./helpers/invoice";
export type { FindOrCreateInvoiceParams } from "./helpers/invoice";
export { initializePaymentProvider } from "./helpers/provider";
export type { InitializeProviderParams } from "./helpers/provider";

// Export webhook helpers (shared across providers)
export {
    processPaymentWebhook,
    determineInvoiceStatus,
    parsePaymentReference,
    updateSubscriptionFromWebhook,
    createRecurringInvoiceAndTransaction,
} from "./helpers/webhook";

// Export subscription helpers (shared across providers)
export {
    getOrCreateBillingPlan,
    mapIntervalToProvider,
} from "./helpers/subscription";

// Export period calculation helpers (provider-agnostic)
export {
    calculatePeriodEnd,
    calculateDaysBetween,
    calculateDaysInInterval,
} from "./helpers/periods";

// Export proration helpers (provider-agnostic)
export {
    calculateProratedCharge,
    shouldProrate,
} from "./helpers/proration";
export type {
    ProratedChargeParams,
    ProratedChargeResult,
} from "./helpers/proration";

// Export deduplication helper (provider-agnostic)
export { findOrReturnExistingPaymentSession } from "./helpers/deduplication";
// MercadoPago webhook x-signature verification
export {
    verifyMercadoPagoSignature,
    findMercadoPagoAccountBySignature,
    getMercadoPagoWebhookSecret,
    parseMercadoPagoSignatureHeader,
    buildMercadoPagoSignatureManifest,
    buildMercadoPagoNotificationUrl,
    isMercadoPagoTimestampFresh,
    MERCADOPAGO_SIGNATURE_MAX_AGE_MS,
    MERCADOPAGO_NOTIFICATION_TENANT_PARAM,
} from "./helpers/mercadopagoSignature";
export type { MercadoPagoSignatureParams } from "./helpers/mercadopagoSignature";

// Webhook replay protection (event age + event-id dedupe)
export {
    isWebhookEventStale,
    claimWebhookEvent,
    releaseWebhookEvent,
    PAYPAL_WEBHOOK_MAX_AGE_MS,
} from "./helpers/webhookEvents";

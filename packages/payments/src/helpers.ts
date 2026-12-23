// Package-specific helpers for payment processing
import type { MercadoPagoCredentials, PayPalCredentials } from "./types";
import { isRecord } from "./documents";

/**
 * Validate MercadoPago credentials format
 */
export function validateMercadoPagoCredentials(credentials: unknown): credentials is MercadoPagoCredentials {
    return (
        isRecord(credentials) &&
        typeof credentials.mp_access_token === "string" &&
        credentials.mp_access_token.trim().length > 0
    );
}

/**
 * Validate PayPal credentials format
 */
export function validatePayPalCredentials(credentials: unknown): credentials is PayPalCredentials {
    return (
        isRecord(credentials) &&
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
 * Generate the provider-agnostic webhook URL for an environment.
 * Routes resolve through the dynamic `/api/webhooks/[provider]` handler.
 */
export function generateWebhookUrl(provider: string, baseUrl?: string): string {
    const base = baseUrl || process.env.WEBHOOK_BASE_URL || "http://localhost:3000";
    return `${base}/api/webhooks/${provider}`;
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
export {
    CHECKOUT_PARENT_CATEGORIES,
    isCheckoutParentModel,
    resolveCheckoutParent,
} from "./helpers/checkoutParent";
export type { CheckoutParent, CheckoutParentModel } from "./helpers/checkoutParent";
export {
    hasVerifiedPlatformPayment,
    latestVerifiedPaidPeriodEnd,
    isVerifiedPlatformTransaction,
    isAuditedManualTransaction,
} from "./helpers/platformPaymentVerification";

// Subscription payment integrity (superseded / unpaid / scheduled paid plans)
export {
    markSubscriptionSuperseded,
    cancelSupersededProviderSubscriptions,
    PROVIDER_CANCEL_ALERT_ATTEMPTS,
    PROVIDER_CANCEL_BACKOFF_BASE_MINUTES,
    PROVIDER_CANCEL_BACKOFF_MAX_MINUTES,
    providerCancelRetryDelayMs,
    isProviderCancelDue,
} from "./helpers/supersededSubscriptions";
export type { PendingProviderCancel } from "./helpers/supersededSubscriptions";
export {
    DEFAULT_UNPAID_GRACE_DAYS,
    resolveUnpaidSweepMode,
    resolveUnpaidGraceDays,
    getUnpaidActiveQuery,
    findUnpaidActiveSubscriptions,
    sweepUnpaidActiveSubscriptions,
} from "./helpers/unpaidActiveSweep";
export type { UnpaidSweepMode, UnpaidSweepResult } from "./helpers/unpaidActiveSweep";
export {
    buildPaymentRequiredContent,
    lapseTenantForNonPayment,
    sendPaymentRequiredEmail,
    expireAwaitingCheckoutSubscriptions,
} from "./helpers/paymentRequiredLapse";
export type { PaymentRequiredReason } from "./helpers/paymentRequiredLapse";
export {
    resolveTenantStatusForEndedSubscription,
    syncPendingTenantStatuses,
    PENDING_TENANT_SYNC_BATCH,
    getPendingTenantSyncQuery,
    pendingTenantSyncMarker,
    failedPaymentPauseDate,
    findActivePlatformSubscription,
    hasActivePaidPlatformSubscription,
    grantedTenantAccess,
    isPlatformSubscription,
} from "./helpers/endedSubscriptionTenant";
export type { EndedSubscriptionDeps, PendingTenantSync, TenantSyncReason } from "./helpers/endedSubscriptionTenant";
export { writeSystemAuditLog, SYSTEM_AUDIT_ACTOR_ROLE } from "./helpers/systemAudit";
export {
    executeSubscriptionQuery,
    getMissingProviderIdQuery,
    getUnconfirmedProviderCancelQuery,
    isEndedSubscriptionStatus,
} from "./helpers/subscriptionQueries";
export {
    AWAITING_ACTIVATION_STATUSES,
    checkActivation,
    coversCurrentPeriod,
    findOtherActiveSubscriptions,
    isAwaitingActivation,
} from "./helpers/activationGuard";

// Audited operator billing actions (SYSTEM owner only)
export {
    BILLING_AUDIT_ACTIONS,
    SYSTEM_BILLING_AUDIT_ACTIONS,
    MANUAL_PAYMENT_PROVIDER,
    manualTransactionRef,
} from "./helpers/billingAuditActions";
export type { BillingAuditAction } from "./helpers/billingAuditActions";
export { BILLING_OPERATOR_ROLES, assertBillingOperator } from "./helpers/billingAdminCore";
export type {
    BillingOperator,
    BillingActionDeps,
    BillingActionResult,
} from "./helpers/billingAdminCore";
export {
    BILLING_ADMIN_ACTIONS,
    isBillingAdminActionName,
    runBillingAdminAction,
    compPlatformSubscription,
    cancelPlatformSubscription,
    confirmProviderCancelled,
    markPlatformInvoicePaid,
    voidPlatformInvoice,
    refundPlatformInvoice,
    reactivateTenant,
} from "./helpers/billingAdminActions";
export type { BillingAdminActionName } from "./helpers/billingAdminActions";
export {
    searchTenantsForOperator,
    getTenantBillingOverview,
    buildTenantSearchFilter,
    parseTenantSearchQuery,
    parseOverviewQuery,
    TENANT_SEARCH_MIN_LENGTH,
    TENANT_SEARCH_MAX_RESULTS,
    OVERVIEW_INVOICES_MAX_LIMIT,
} from "./helpers/billingAdminReads";
export type {
    BillingReadDeps,
    TenantSummary,
    PlatformSubscriptionSummary,
    PlatformInvoiceSummary,
    TenantBillingOverview,
} from "./helpers/billingAdminReads";
export {
    evaluatePaymentSufficiency,
    INVOICE_STATUS_TRANSITIONS,
    isInvoiceTransitionAllowed,
    invoiceStatusesAllowedToReach,
    resolveInvoiceStatus,
    isInvoiceChargeable,
    assertInvoiceChargeable,
} from "./helpers/invoiceStatus";
export type {
    PaymentSufficiencyResult,
    PaymentSufficiencyReason,
} from "./helpers/invoiceStatus";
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
    cancelProviderSubscription,
    cancelPayPalSubscription,
} from "./helpers/subscription";
export {
    findProviderSubscriptionSession,
    providerSubscriptionState,
    saveProviderSubscription,
} from "./helpers/providerSubscriptionRef";
export type { ProviderSubscriptionState } from "./helpers/providerSubscriptionRef";

// Export period calculation helpers (provider-agnostic)
export {
    calculatePeriodEnd,
    paidRenewalFields,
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
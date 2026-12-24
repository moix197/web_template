/**
 * Shared constants for audited operator billing actions (see
 * `billingAdminActions.ts`) and for recognizing the manual payments they
 * record (see `platformPaymentVerification.ts`).
 *
 * @package @moix197/payments
 */

/** Audit `action` keys written by the operator billing actions. */
export const BILLING_AUDIT_ACTIONS = {
    compSubscription: "billing.subscription.comp",
    cancelSubscription: "billing.subscription.cancel",
    markInvoicePaid: "billing.invoice.mark_paid_manual",
    voidInvoice: "billing.invoice.void",
    refundInvoice: "billing.invoice.refund",
    reactivateTenant: "billing.tenant.reactivate",
    /** The operator stopped (or checked) the subscription at the provider by hand. */
    confirmProviderCancelled: "billing.subscription.provider_cancel_confirmed",
} as const;

export type BillingAuditAction = (typeof BILLING_AUDIT_ACTIONS)[keyof typeof BILLING_AUDIT_ACTIONS];

/**
 * Audit `action` keys written by the billing system itself (webhooks and
 * lifecycle jobs, actor = SYSTEM; see `systemAudit.ts`).
 */
export const SYSTEM_BILLING_AUDIT_ACTIONS = {
    /** A charge landed on an ended (e.g. superseded) subscription: review for refund. */
    paymentRefundReview: "billing.payment.refund_review",
    /** An active paid subscription lapsed for non-payment (unpaid sweep, enforce mode). */
    subscriptionUnpaidLapse: "billing.subscription.unpaid_lapse",
    /** A superseded row had no provider subscription to cancel (free, trial or never checked out). */
    subscriptionProviderCancelSkipped: "billing.subscription.provider_cancel_skipped",
    /** A paid row must be cancelled at the provider but its provider subscription id is lost: cancel by hand. */
    providerIdMissing: "billing.subscription.provider_id_missing",
    /** A paid pending_activation row was not activated: the tenant has a newer active subscription. */
    paidActivationRefused: "billing.subscription.paid_activation_refused",
    /** Same, without a valid payment (missing, too small or refunded): nothing to refund for sure. */
    unpaidActivationRefused: "billing.subscription.unpaid_activation_refused",
    /** An approved checkout would have changed a paid plan between monthly and yearly: ended, refund any payment. */
    periodSwitchRefused: "billing.subscription.period_switch_refused",
} as const;

/**
 * `transactions.provider` of an offline payment recorded by the audited
 * mark-paid action. Never written by a provider webhook or capture.
 */
export const MANUAL_PAYMENT_PROVIDER = "manual";

/** `transactions.transactionId` of a manual payment: bound to its audit record. */
export function manualTransactionRef(auditLogId: string): string {
    return `manual:${auditLogId}`;
}

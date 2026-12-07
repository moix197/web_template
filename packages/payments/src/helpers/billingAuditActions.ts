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
} as const;

export type BillingAuditAction = (typeof BILLING_AUDIT_ACTIONS)[keyof typeof BILLING_AUDIT_ACTIONS];

/**
 * `transactions.provider` of an offline payment recorded by the audited
 * mark-paid action. Never written by a provider webhook or capture.
 */
export const MANUAL_PAYMENT_PROVIDER = "manual";

/** `transactions.transactionId` of a manual payment: bound to its audit record. */
export function manualTransactionRef(auditLogId: string): string {
    return `manual:${auditLogId}`;
}

/**
 * Verifies that a platform subscription was really paid before the
 * activation cron turns it on.
 *
 * Platform billing lives entirely in the SYSTEM tenant: the subscription,
 * its recurring invoices and their transactions are all written by the
 * provider webhook (verified against the SYSTEM merchant account) with
 * `tenantId = SYSTEM_TENANT_ID`. An invoice in any other tenant was issued by
 * that tenant (to its own customers) and can never pay for a platform plan,
 * and an invoice `status` alone is never proof of payment: it must carry a
 * linked, provider-recorded `paid` transaction that covers the charge (or a
 * `manual` one recorded by the audited operator mark-paid action, bound to
 * its SYSTEM audit record).
 *
 * @package @moix197/payments
 */

import { isObjectIdString } from "@moix197/helpers";
import { evaluatePaymentSufficiency } from "./invoiceStatus";
import { resolveRecurringChargeExpectation } from "./webhook";
import {
    BILLING_AUDIT_ACTIONS,
    MANUAL_PAYMENT_PROVIDER,
    manualTransactionRef,
} from "./billingAuditActions";

interface VerifyPlatformPaymentParams {
    subscription: any;
    systemTenantId: string;
    getDataFromDb: any;
    models: any;
}

const sameId = (a: unknown, b: unknown) =>
    a !== undefined && a !== null && b !== undefined && b !== null && String(a) === String(b);

/** The tenant a platform subscription bills (its payer). */
function subscriptionPayerId(subscription: any): unknown {
    return subscription.billingAccountCustomerId ?? subscription.parent_id;
}

/** Paid invoices the platform (SYSTEM tenant) issued to this subscription's tenant. */
async function findPlatformPaidInvoices(params: VerifyPlatformPaymentParams): Promise<any[]> {
    const { subscription, systemTenantId, getDataFromDb, models } = params;
    const invoices = await getDataFromDb({
        category: "invoices",
        data: {
            tenantId: systemTenantId,
            status: "paid",
            $or: [
                { subscriptionId: subscription._id },
                { parent_id: subscription._id, parentModel: "Subscription" },
            ],
        },
        models,
    });
    const payerId = subscriptionPayerId(subscription);
    return (invoices ?? []).filter(
        (invoice: any) =>
            sameId(invoice.tenantId, systemTenantId) &&
            sameId(invoice.payerCustomerId, payerId)
    );
}

/**
 * A `provider: "manual"` transaction counts only when the audited operator
 * mark-paid action created it: its `meta.auditLogId` names a SYSTEM audit
 * record of that action for this invoice and this transaction, and its
 * `transactionId` is bound to that record. Audit records have no CRUD config
 * and no role grants them, so they can't be forged through the generic routes.
 */
export function isAuditedManualTransaction(
    transaction: any,
    invoice: any,
    auditLogs: any[],
    systemTenantId: string
): boolean {
    const auditLogId = transaction?.meta?.auditLogId;
    if (typeof auditLogId !== "string" || !auditLogId) return false;
    if (transaction.transactionId !== manualTransactionRef(auditLogId)) return false;
    return auditLogs.some(
        (log: any) =>
            sameId(log._id, auditLogId) &&
            sameId(log.tenantId, systemTenantId) &&
            log.action === BILLING_AUDIT_ACTIONS.markInvoicePaid &&
            log.targetModel === "Invoice" &&
            sameId(log.targetId, invoice._id) &&
            sameId(log.after?.transactionId, transaction._id)
    );
}

/** Provider transactions match the invoice provider; manual ones need their audit record. */
function hasTrustedOrigin(
    transaction: any,
    invoice: any,
    auditLogs: any[],
    systemTenantId: string
): boolean {
    if (transaction.provider === MANUAL_PAYMENT_PROVIDER) {
        return isAuditedManualTransaction(transaction, invoice, auditLogs, systemTenantId);
    }
    return !invoice.provider || transaction.provider === invoice.provider;
}

/**
 * A transaction proves payment of `invoice` for `subscription` when it was
 * recorded in the SYSTEM tenant by the provider path (provider transaction id)
 * or by the audited manual mark-paid action (see `isAuditedManualTransaction`),
 * is linked to the invoice, is `paid`, and covers both the invoice amount and
 * the subscription's expected charge in the right currency.
 */
export function isVerifiedPlatformTransaction(
    transaction: any,
    invoice: any,
    subscription: any,
    systemTenantId: string,
    auditLogs: any[] = []
): boolean {
    if (!sameId(transaction?.tenantId, systemTenantId)) return false;
    if (!sameId(transaction.invoiceId, invoice._id)) return false;
    if (!(invoice.transactions ?? []).some((id: unknown) => sameId(id, transaction._id))) return false;
    if (transaction.status !== "paid") return false;
    if (typeof transaction.transactionId !== "string" || !transaction.transactionId) return false;
    if (!hasTrustedOrigin(transaction, invoice, auditLogs, systemTenantId)) return false;
    const coversInvoice = evaluatePaymentSufficiency({
        paidAmount: transaction.amount,
        paidCurrency: transaction.currency,
        amountDue: invoice.amountDue,
        dueCurrency: invoice.currency,
    }).sufficient;
    return (
        coversInvoice &&
        resolveRecurringChargeExpectation(subscription, transaction.amount, transaction.currency)
            .sufficient
    );
}

/**
 * True only when the platform issued a paid invoice for this subscription
 * that is backed by a verified provider payment (see
 * `isVerifiedPlatformTransaction`). A manually edited invoice status, or an
 * invoice issued by any non-SYSTEM tenant, is never enough.
 */
export async function hasVerifiedPlatformPayment(
    params: VerifyPlatformPaymentParams
): Promise<boolean> {
    const { subscription, systemTenantId, getDataFromDb, models } = params;
    const invoices = await findPlatformPaidInvoices(params);
    if (invoices.length === 0) return false;

    const transactions = await getDataFromDb({
        category: "transactions",
        data: {
            tenantId: systemTenantId,
            invoiceId: { $in: invoices.map((invoice) => invoice._id) },
            status: "paid",
        },
        models,
    });
    const auditLogs = await findManualPaymentAuditLogs(transactions ?? [], params);
    return invoices.some((invoice) =>
        (transactions ?? []).some((tx: any) =>
            isVerifiedPlatformTransaction(tx, invoice, subscription, systemTenantId, auditLogs)
        )
    );
}

/** SYSTEM mark-paid audit records named by manual transactions (no query when none). */
async function findManualPaymentAuditLogs(
    transactions: any[],
    params: VerifyPlatformPaymentParams
): Promise<any[]> {
    const auditLogIds = transactions
        .filter((tx) => tx?.provider === MANUAL_PAYMENT_PROVIDER)
        .map((tx) => tx.meta?.auditLogId)
        .filter((id): id is string => isObjectIdString(id));
    if (auditLogIds.length === 0) return [];
    const logs = await params.getDataFromDb({
        category: "auditLogs",
        data: {
            tenantId: params.systemTenantId,
            _id: { $in: auditLogIds },
            action: BILLING_AUDIT_ACTIONS.markInvoicePaid,
        },
        models: params.models,
    });
    return logs ?? [];
}

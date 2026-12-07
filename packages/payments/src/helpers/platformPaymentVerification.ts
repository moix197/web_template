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
 * linked, provider-recorded `paid` transaction that covers the charge.
 *
 * @package @moix197/payments
 */

import { evaluatePaymentSufficiency } from "./invoiceStatus";
import { resolveRecurringChargeExpectation } from "./webhook";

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
 * A transaction proves payment of `invoice` for `subscription` when it was
 * recorded in the SYSTEM tenant by the provider path (provider transaction id),
 * is linked to the invoice, is `paid`, and covers both the invoice amount and
 * the subscription's expected charge in the right currency.
 */
export function isVerifiedPlatformTransaction(
    transaction: any,
    invoice: any,
    subscription: any,
    systemTenantId: string
): boolean {
    if (!sameId(transaction?.tenantId, systemTenantId)) return false;
    if (!sameId(transaction.invoiceId, invoice._id)) return false;
    if (!(invoice.transactions ?? []).some((id: unknown) => sameId(id, transaction._id))) return false;
    if (transaction.status !== "paid") return false;
    if (typeof transaction.transactionId !== "string" || !transaction.transactionId) return false;
    if (invoice.provider && transaction.provider !== invoice.provider) return false;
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
    return invoices.some((invoice) =>
        (transactions ?? []).some((tx: any) =>
            isVerifiedPlatformTransaction(tx, invoice, subscription, systemTenantId)
        )
    );
}

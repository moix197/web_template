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
import type {
    AuditLogDoc,
    CheckoutSessionDoc,
    GetDataFromDb,
    InvoiceDoc,
    ModelRegistry,
    SubscriptionDoc,
    TransactionDoc,
} from "../documents";

/** The subscription fields payment verification reads. */
type VerifiedSubscription = Pick<SubscriptionDoc, "_id" | "parent_id" | "billingAccountCustomerId" | "price" | "currency" | "meta" | "providerSubscription">;

/** Invoice fields a verified transaction is matched against. */
type VerifiedInvoice = Pick<InvoiceDoc, "_id" | "transactions" | "provider" | "amountDue" | "currency">;

/** Transaction as read for verification: every field may be missing on a forged row. */
type VerifiedTransaction = Partial<TransactionDoc>;

interface VerifyPlatformPaymentParams {
    subscription: VerifiedSubscription;
    systemTenantId: string;
    getDataFromDb: GetDataFromDb;
    models: ModelRegistry;
    /**
     * Only invoices whose `periodEnd` is after this date count (a payment
     * covering a period that has not run out yet). Omitted = any period.
     */
    coveringAfter?: Date;
}

const sameId = (a: unknown, b: unknown) =>
    a !== undefined && a !== null && b !== undefined && b !== null && String(a) === String(b);

/** The tenant a platform subscription bills (its payer). */
function subscriptionPayerId(subscription: VerifiedSubscription): unknown {
    return subscription.billingAccountCustomerId ?? subscription.parent_id;
}

/** Paid invoices the platform (SYSTEM tenant) issued to this subscription's tenant. */
async function findPlatformPaidInvoices(params: VerifyPlatformPaymentParams): Promise<InvoiceDoc[]> {
    const { subscription, systemTenantId, getDataFromDb, models } = params;
    const invoices = await getDataFromDb<InvoiceDoc>({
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
        (invoice) =>
            sameId(invoice.tenantId, systemTenantId) &&
            sameId(invoice.payerCustomerId, payerId) &&
            coversPeriodAfter(invoice, params.coveringAfter)
    );
}

function coversPeriodAfter(invoice: Pick<InvoiceDoc, "periodEnd">, after: Date | undefined): boolean {
    if (!after) return true;
    const endMs = invoice.periodEnd ? new Date(invoice.periodEnd).getTime() : NaN;
    return Number.isFinite(endMs) && endMs > after.getTime();
}

/**
 * Whether the provider subscription itself was authorized:
 * `providerSubscription.authorizedAt` is set, or (older rows) a SYSTEM checkout
 * session for this subscription is `approved` (both set by the provider's
 * `subscription.activated` webhook: PayPal ACTIVATED, MercadoPago PreApproval
 * `authorized`).
 */
export async function isProviderSubscriptionAuthorized(params: VerifyPlatformPaymentParams): Promise<boolean> {
    if (params.subscription.providerSubscription?.authorizedAt) return true;
    const sessions = await params.getDataFromDb<CheckoutSessionDoc>({
        category: "checkoutSessions",
        data: {
            tenantId: params.systemTenantId,
            targetModel: "Subscription",
            targetId: params.subscription._id,
            status: "approved",
        },
        models: params.models,
    });
    return (sessions ?? []).length > 0;
}

/**
 * A proration-only payment proves the upgrade's recurring billing only when
 * the provider subscription is authorized. PayPal charges the proration as
 * the first (trial) cycle of the approved subscription itself, so a PayPal
 * sale implies approval. A MercadoPago proration is a separate Checkout Pro
 * payment that says nothing about the PreApproval: it needs the recorded
 * authorization. Manual payments never cover a proration.
 */
async function canProrationActivate(
    transaction: VerifiedTransaction,
    authorized: () => Promise<boolean>
): Promise<boolean> {
    if (transaction.provider === "paypal") return true;
    if (transaction.provider === "mercadopago") return authorized();
    return false;
}

/**
 * A `provider: "manual"` transaction counts only when the audited operator
 * mark-paid action created it: its `meta.auditLogId` names a SYSTEM audit
 * record of that action for this invoice and this transaction, and its
 * `transactionId` is bound to that record. Audit records have no CRUD config
 * and no role grants them, so they can't be forged through the generic routes.
 */
export function isAuditedManualTransaction(
    transaction: VerifiedTransaction | null | undefined,
    invoice: Pick<InvoiceDoc, "_id">,
    auditLogs: AuditLogDoc[],
    systemTenantId: string
): boolean {
    const auditLogId = transaction?.meta?.auditLogId;
    if (typeof auditLogId !== "string" || !auditLogId) return false;
    if (transaction?.transactionId !== manualTransactionRef(auditLogId)) return false;
    return auditLogs.some(
        (log) =>
            sameId(log._id, auditLogId) &&
            sameId(log.tenantId, systemTenantId) &&
            log.action === BILLING_AUDIT_ACTIONS.markInvoicePaid &&
            log.targetModel === "Invoice" &&
            sameId(log.targetId, invoice._id) &&
            sameId(log.after?.transactionId, transaction?._id)
    );
}

/** Provider transactions match the invoice provider; manual ones need their audit record. */
function hasTrustedOrigin(
    transaction: VerifiedTransaction,
    invoice: VerifiedInvoice,
    auditLogs: AuditLogDoc[],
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
    transaction: VerifiedTransaction | null | undefined,
    invoice: VerifiedInvoice,
    subscription: Pick<SubscriptionDoc, "price" | "currency" | "meta">,
    systemTenantId: string,
    auditLogs: AuditLogDoc[] = [],
    options: { allowProration?: boolean } = {}
): boolean {
    if (!transaction || !sameId(transaction.tenantId, systemTenantId)) return false;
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
    if (!coversInvoice) return false;
    const expectation = resolveRecurringChargeExpectation(subscription, transaction.amount, transaction.currency);
    // A proration pays the rest of the current period only: it never proves a
    // full period, and counts for activation only when allowed (see below).
    return expectation.sufficient && (expectation.kind === "full" || options.allowProration === true);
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
    return (await findVerifiedPlatformInvoices(params, { firstOnly: true })).length > 0;
}

/**
 * The end of the latest period a verified payment of this subscription paid
 * for (`periodEnd` of its verified paid invoices, see
 * `hasVerifiedPlatformPayment`); null when no verified payment exists.
 */
export async function latestVerifiedPaidPeriodEnd(
    params: VerifyPlatformPaymentParams
): Promise<Date | null> {
    let latest: number | null = null;
    for (const invoice of await findVerifiedPlatformInvoices(params, { firstOnly: false })) {
        const end = invoice.periodEnd ? new Date(invoice.periodEnd).getTime() : NaN;
        if (Number.isFinite(end) && (latest === null || end > latest)) latest = end;
    }
    return latest === null ? null : new Date(latest);
}

/** Paid platform invoices of the subscription backed by a verified payment. */
async function findVerifiedPlatformInvoices(
    params: VerifyPlatformPaymentParams,
    { firstOnly }: { firstOnly: boolean }
): Promise<InvoiceDoc[]> {
    const { subscription, systemTenantId, getDataFromDb, models } = params;
    const invoices = await findPlatformPaidInvoices(params);
    if (invoices.length === 0) return [];

    const transactions = await getDataFromDb<TransactionDoc>({
        category: "transactions",
        data: {
            tenantId: systemTenantId,
            invoiceId: { $in: invoices.map((invoice) => invoice._id) },
            status: "paid",
        },
        models,
    });
    const auditLogs = await findManualPaymentAuditLogs(transactions ?? [], params);
    let authorizedResult: Promise<boolean> | null = null;
    const authorized = () => (authorizedResult ??= isProviderSubscriptionAuthorized(params));
    const verified: InvoiceDoc[] = [];
    for (const invoice of invoices) {
        for (const tx of transactions ?? []) {
            if (!(await isVerifiedPaymentOf(tx, invoice, subscription, systemTenantId, auditLogs, authorized))) continue;
            verified.push(invoice);
            if (firstOnly) return verified;
            break;
        }
    }
    return verified;
}

/** `tx` verifiably pays `invoice` in full, or as a proration that may activate. */
async function isVerifiedPaymentOf(
    tx: VerifiedTransaction,
    invoice: InvoiceDoc,
    subscription: VerifiedSubscription,
    systemTenantId: string,
    auditLogs: AuditLogDoc[],
    authorized: () => Promise<boolean>
): Promise<boolean> {
    if (isVerifiedPlatformTransaction(tx, invoice, subscription, systemTenantId, auditLogs)) return true;
    const prorationOnly = isVerifiedPlatformTransaction(tx, invoice, subscription, systemTenantId, auditLogs, { allowProration: true });
    return prorationOnly && (await canProrationActivate(tx, authorized));
}

/** SYSTEM mark-paid audit records named by manual transactions (no query when none). */
async function findManualPaymentAuditLogs(
    transactions: VerifiedTransaction[],
    params: VerifyPlatformPaymentParams
): Promise<AuditLogDoc[]> {
    const auditLogIds = transactions
        .filter((tx) => tx?.provider === MANUAL_PAYMENT_PROVIDER)
        .map((tx) => tx.meta?.auditLogId)
        .filter((id): id is string => isObjectIdString(id));
    if (auditLogIds.length === 0) return [];
    const logs = await params.getDataFromDb<AuditLogDoc>({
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

// Shared webhook processing helpers for all payment providers
// Used by PayPal, MercadoPago, and future providers

import type { PaymentStatus } from "@moix197/helpers";
import { paidRenewalFields } from "./periods";
import {
    evaluatePaymentSufficiency,
    invoiceStatusesAllowedToReach,
    resolveInvoiceStatus,
} from "./invoiceStatus";
import { findSubscriptionByProviderId } from "./providerSubscriptionRef";
import {
    isRecord,
    type AddItemToDb,
    type CheckoutSessionDoc,
    type DbId,
    type GetDataFromDb,
    type InvoiceDoc,
    type ModelRegistry,
    type SubscriptionDoc,
    type TransactionDoc,
    type UpdateItemFromDb,
} from "../documents";
import { assertWriteMatched } from "./assertWriteMatched";
import { isEndedSubscriptionStatus } from "./subscriptionQueries";
import { ensurePaymentIndexes } from "./paymentIndexGate";

interface ProcessPaymentWebhookParams {
    tenantId: string;
    invoiceId: string;
    /** Provider's transaction ID; undefined only when the event carried none (the insert then fails schema validation). */
    captureId: string | undefined;
    amount: number;
    currency: string;
    status: PaymentStatus;
    provider: "paypal" | "mercadopago";
    payerCustomerId: string;
    payerEmail: string;
    meta: unknown; // Full provider response
    models: ModelRegistry; // Database models
}

interface ProcessPaymentWebhookResult {
    transaction: TransactionDoc;
    invoice: InvoiceDoc;
    invoiceStatus: PaymentStatus;
    isNewTransaction: boolean;
    /** False when a `paid` capture did not cover the invoice (amount/currency). */
    paymentSufficient: boolean;
}

/** Mongo duplicate-key error (unique index race). */
function isDuplicateKeyError(err: unknown): boolean {
    return isRecord(err) && err.code === 11000;
}

/**
 * Process a payment capture/webhook for a one-time invoice — shared by the
 * capture route and the webhook dispatcher for all providers.
 *
 * - Transaction upsert is idempotent on (tenantId, transactionId) (unique
 *   index; a concurrent insert falls back to the existing row).
 * - A `paid` capture marks the invoice `paid` only when it covers
 *   `amountDue` in the invoice currency (see `evaluatePaymentSufficiency`);
 *   otherwise the invoice stays non-paid and the mismatch is logged.
 * - Invoice status follows `INVOICE_STATUS_TRANSITIONS` (paid is sticky),
 *   written as a compare-and-set so concurrent events can't regress it.
 * - The transaction id is linked with `$addToSet` (atomic, no lost update).
 */
export async function processPaymentWebhook(
    params: ProcessPaymentWebhookParams,
    deps: {
        getDataFromDb: GetDataFromDb;
        addItemToDb: AddItemToDb;
        updateItemFromDb: UpdateItemFromDb;
    }
): Promise<ProcessPaymentWebhookResult> {
    const { tenantId, invoiceId, captureId, status, models } = params;
    const { getDataFromDb, updateItemFromDb } = deps;

    // 1. Fetch Invoice to validate it exists and belongs to tenant
    const invoices = await getDataFromDb<InvoiceDoc>({
        category: "invoices",
        data: {
            _id: invoiceId,
            tenantId: tenantId,
        },
        models: models,
    });

    const invoice = invoices?.[0];
    if (!invoice) {
        throw new Error("Invoice not found or not accessible");
    }

    // 2. Idempotent transaction upsert
    const { transaction, isNewTransaction } = await upsertPaymentTransaction(
        params,
        invoice,
        deps
    );

    // 3. Decide the invoice status: sufficiency gate, then state machine
    const paymentSufficient = isCaptureSufficientForInvoice(params, invoice);
    let proposed = await determineInvoiceStatus({
        transactionStatus: status,
        invoiceId: invoice._id,
        tenantId,
        models,
        getDataFromDb,
    });
    if (proposed === "paid" && !paymentSufficient) proposed = "pending";
    const invoiceStatus = resolveInvoiceStatus(invoice.status, proposed);

    // 4. Link the transaction atomically, then compare-and-set the status
    assertWriteMatched(await updateItemFromDb({
        category: "invoices",
        id: invoice._id.toString(),
        data: {},
        filterValues: { tenantId },
        customUpdateField: { $addToSet: { transactions: transaction._id } },
        models: models,
    }), "invoice transaction link");

    if (invoiceStatus !== (invoice.status || "pending")) {
        await updateItemFromDb({
            category: "invoices",
            id: invoice._id.toString(),
            data: { status: invoiceStatus },
            filterValues: {
                tenantId,
                status: { $in: invoiceStatusesAllowedToReach(invoiceStatus) },
            },
            models: models,
        });
    }

    // 5. The provider order was captured AND covered the invoice: close its
    //    pending CheckoutSessions. A short/mismatched capture leaves them open.
    if (status === "paid" && paymentSufficient) {
        await approvePendingInvoiceCheckoutSessions(tenantId, invoice._id, models, deps);
    }

    return {
        transaction,
        invoice,
        invoiceStatus,
        isNewTransaction,
        paymentSufficient,
    };
}

/** Sufficiency check for a `paid` capture; logs the mismatch when it fails. */
function isCaptureSufficientForInvoice(
    params: ProcessPaymentWebhookParams,
    invoice: InvoiceDoc
): boolean {
    if (params.status !== "paid") return true;
    const check = evaluatePaymentSufficiency({
        paidAmount: params.amount,
        paidCurrency: params.currency,
        amountDue: invoice.amountDue,
        dueCurrency: invoice.currency || "USD",
    });
    if (!check.sufficient) {
        console.error("[payments] Captured payment does not cover invoice", {
            reason: check.reason,
            tenantId: params.tenantId,
            invoiceId: String(invoice._id),
            captureId: params.captureId,
            provider: params.provider,
            paidAmount: params.amount,
            paidCurrency: params.currency,
            amountDue: invoice.amountDue,
            dueCurrency: invoice.currency,
        });
    }
    return check.sufficient;
}

/** A late or repeated event never undoes these: a refund is final, and a payment is not pending or failed again. */
function transactionStatusesKept(incoming: PaymentStatus): PaymentStatus[] {
    if (incoming === "refunded") return [];
    return incoming === "paid" ? ["refunded"] : ["paid", "refunded"];
}

async function upsertPaymentTransaction(
    params: ProcessPaymentWebhookParams,
    invoice: InvoiceDoc,
    deps: { getDataFromDb: GetDataFromDb; addItemToDb: AddItemToDb; updateItemFromDb: UpdateItemFromDb }
): Promise<{ transaction: TransactionDoc; isNewTransaction: boolean }> {
    const { tenantId, captureId, amount, currency, status, provider, models } = params;
    const { getDataFromDb, addItemToDb, updateItemFromDb } = deps;

    const findExisting = async () =>
        (await getDataFromDb<TransactionDoc>({
            category: "transactions",
            data: { tenantId, transactionId: captureId },
            models,
        }))?.[0];

    // The insert below is idempotent only once the unique index exists.
    await ensurePaymentIndexes(models);
    let transaction = await findExisting();
    if (!transaction) {
        try {
            transaction = await addItemToDb<TransactionDoc>({
                category: "transactions",
                data: {
                    tenantId,
                    status,
                    transactionId: captureId,
                    amount,
                    currency,
                    invoiceId: invoice._id,
                    provider,
                    payerCustomerId: params.payerCustomerId,
                    payerEmail: params.payerEmail,
                    meta: params.meta,
                },
                models,
            });
            return { transaction, isNewTransaction: true };
        } catch (err) {
            // Lost an insert race to a concurrent capture/webhook: reuse its row.
            if (!isDuplicateKeyError(err)) throw err;
            transaction = await findExisting();
            if (!transaction) throw err;
        }
    }

    const kept = transactionStatusesKept(status);
    if (transaction.status && kept.includes(transaction.status)) return { transaction, isNewTransaction: false };
    assertWriteMatched(await updateItemFromDb({
        category: "transactions",
        id: transaction._id.toString(),
        data: { status, amount, currency, meta: params.meta },
        // Refunded in between: nothing matches, and the provider's retry finds it refunded.
        filterValues: { tenantId, status: { $nin: kept } },
        models,
    }), "transaction");
    return { transaction, isNewTransaction: false };
}

async function approvePendingInvoiceCheckoutSessions(
    tenantId: string,
    invoiceId: DbId,
    models: ModelRegistry,
    deps: { getDataFromDb: GetDataFromDb; updateItemFromDb: UpdateItemFromDb }
): Promise<void> {
    const checkoutSessions = await deps.getDataFromDb<CheckoutSessionDoc>({
        category: "checkoutSessions",
        data: {
            tenantId: tenantId,
            targetModel: "Invoice",
            targetId: invoiceId,
            status: "pending",
        },
        models: models,
    });

    for (const session of checkoutSessions ?? []) {
        await deps.updateItemFromDb({
            category: "checkoutSessions",
            id: session._id.toString(),
            data: { status: "approved" },
            // Tenant-scoped compare-and-set: only this tenant's still-pending session.
            filterValues: { tenantId, status: "pending" },
            models: models,
        });
    }
}

interface DetermineInvoiceStatusParams {
    transactionStatus: PaymentStatus;
    invoiceId: DbId;
    tenantId: string;
    models: ModelRegistry;
    getDataFromDb: GetDataFromDb;
}

/**
 * Propose an invoice status from a transaction status (and, for failures,
 * the invoice's other transactions). Callers must still pass the proposal
 * through `resolveInvoiceStatus` so `paid` stays sticky.
 */
export async function determineInvoiceStatus(
    params: DetermineInvoiceStatusParams
): Promise<PaymentStatus> {
    const { transactionStatus, invoiceId, tenantId, models, getDataFromDb } =
        params;

    if (transactionStatus === "paid") {
        return "paid";
    } else if (transactionStatus === "failed") {
        // Check if there are other successful or pending transactions
        const otherTransactions = await getDataFromDb<TransactionDoc>({
            category: "transactions",
            data: {
                tenantId: tenantId,
                invoiceId: invoiceId,
                status: { $in: ["paid", "pending"] },
            },
            models: models,
        });

        return otherTransactions && otherTransactions.length > 0
            ? "pending"
            : "void";
    } else {
        return "pending";
    }
}

interface ParsePaymentReferenceParams {
    /** `custom_id` / `external_reference`; absent or malformed values yield null. */
    referenceString: string | null | undefined;
    provider: "paypal" | "mercadopago";
}

/**
 * Parse payment reference to extract tenantId and invoiceId
 * Format: "tenantId:invoiceId" (used in custom_id/external_reference)
 */
export function parsePaymentReference(
    params: ParsePaymentReferenceParams
): { tenantId: string; invoiceId: string } | null {
    const { referenceString } = params;

    if (!referenceString || !referenceString.includes(":")) {
        return null;
    }

    const [tenantId, invoiceId] = referenceString.split(":", 2);

    if (!tenantId || !invoiceId) {
        return null;
    }

    return { tenantId, invoiceId };
}

// ==================== SUBSCRIPTION WEBHOOK HELPERS ====================

interface UpdateSubscriptionFromWebhookParams {
    /** Undefined only when the event carried no provider subscription id. */
    providerSubscriptionId: string | undefined;
    subscriptionData: Record<string, unknown>;
    updateCheckoutSession?: boolean;
    tenantId: string;
    models: ModelRegistry;
    /**
     * When true, resolve and return the Subscription + CheckoutSession
     * without writing anything. Used by callers that need to inspect the
     * record (e.g., to look up `parent_id` before cancelling conflicting
     * active subs) before flipping status.
     */
    readOnly?: boolean;
    /**
     * Pre-resolved subscription + checkoutSession. When provided, the helper
     * skips the lookup step and writes directly. Pair with a prior
     * `readOnly: true` call to perform a single lookup per webhook event.
     */
    preResolved?: UpdateSubscriptionFromWebhookResult;
}

interface UpdateSubscriptionFromWebhookResult {
    subscription: SubscriptionDoc;
    checkoutSession?: CheckoutSessionDoc | null;
}

/**
 * Update subscription from webhook event
 * Handles common pattern: find subscription → update fields → optionally update CheckoutSession
 * Used by ACTIVATED, CANCELLED, SUSPENDED events
 */
export async function updateSubscriptionFromWebhook(
    params: UpdateSubscriptionFromWebhookParams,
    deps: {
        getDataFromDb: GetDataFromDb;
        updateItemFromDb: UpdateItemFromDb;
    }
): Promise<UpdateSubscriptionFromWebhookResult> {
    const {
        providerSubscriptionId,
        subscriptionData,
        updateCheckoutSession,
        tenantId,
        models,
        readOnly,
        preResolved,
    } = params;

    const { getDataFromDb, updateItemFromDb } = deps;

    let subscription: SubscriptionDoc | null = preResolved?.subscription ?? null;
    let checkoutSession: CheckoutSessionDoc | null = preResolved?.checkoutSession ?? null;

    if (!subscription) {
        // Mongo matches a missing id against sessions whose providerSessionId is still null.
        if (!providerSubscriptionId) {
            throw new Error(
                `Subscription not found for provider subscription ID: ${providerSubscriptionId}`
            );
        }

        // The id stored on the subscription; the session (gone 30 minutes
        // after checkout opened) is only read to mark it approved.
        subscription =
            (await findSubscriptionByProviderId(providerSubscriptionId, { systemTenantId: tenantId, getDataFromDb, models })) ?? null;
        const sessions = await getDataFromDb<CheckoutSessionDoc>({
            category: "checkoutSessions",
            data: {
                tenantId: tenantId,
                providerSessionId: providerSubscriptionId,
            },
            models: models,
        });

        const session = sessions?.[0];
        if (session) checkoutSession = session;
        if (session && !subscription) {
            const subs = await getDataFromDb<SubscriptionDoc>({
                category: "subscriptions",
                data: {
                    _id: session.targetId,
                    tenantId: tenantId,
                },
                models: models,
            });
            subscription = subs?.[0] ?? null;
        }

        // Fallback: iterate-all for legacy records that don't carry
        // providerSessionId on the CheckoutSession. This path stays
        // covered by a dedicated test — do not remove without removing
        // the test intentionally.
        if (!subscription) {
            const subscriptions = await getDataFromDb<SubscriptionDoc>({
                category: "subscriptions",
                data: {
                    tenantId: tenantId,
                },
                models: models,
            });

            for (const sub of subscriptions) {
                const fallbackSessions = await getDataFromDb<CheckoutSessionDoc>({
                    category: "checkoutSessions",
                    data: {
                        tenantId: tenantId,
                        targetModel: "Subscription",
                        targetId: sub._id,
                        providerSessionId: providerSubscriptionId,
                    },
                    models: models,
                });

                const fallbackSession = fallbackSessions?.[0];
                if (fallbackSession) {
                    subscription = sub;
                    checkoutSession = fallbackSession;
                    break;
                }
            }
        }

        if (!subscription) {
            throw new Error(
                `Subscription not found for provider subscription ID: ${providerSubscriptionId}`
            );
        }
    }

    if (readOnly) {
        return { subscription, checkoutSession };
    }

    // 2. Update subscription with provided data. A status write is a
    // compare-and-set on the status read above: a concurrent change makes it
    // throw, the webhook claim is released and the provider retries.
    const statusCas = "status" in subscriptionData ? { status: subscription.status } : {};
    assertWriteMatched(await updateItemFromDb({
        category: "subscriptions",
        id: subscription._id.toString(),
        data: subscriptionData,
        models: models,
        filterValues: { tenantId, ...statusCas },
    }), "subscription");

    // 3. Optionally update CheckoutSession status
    if (updateCheckoutSession && checkoutSession) {
        await updateItemFromDb({
            category: "checkoutSessions",
            id: checkoutSession._id.toString(),
            data: { status: "approved" },
            models: models,
            filterValues: { tenantId, status: checkoutSession.status },
        });
    }

    return { subscription, checkoutSession };
}

interface CreateRecurringInvoiceAndTransactionParams {
    subscription: SubscriptionDoc;
    /** Undefined only when the event carried no charge id (refused before any write). */
    saleId: string | undefined;
    amount: number;
    currency: string;
    tenantId: string;
    provider: "paypal" | "mercadopago";
    meta: unknown;
    models: ModelRegistry;
}

interface CreateRecurringInvoiceAndTransactionResult {
    /** Undefined only when an already-recorded transaction's invoice row is gone. */
    invoice: InvoiceDoc | undefined;
    transaction: TransactionDoc;
    /** What the charge paid for (see `RecurringChargeKind`). */
    chargeKind: RecurringChargeKind;
    /** The charge landed on an ended (cancelled/expired) subscription: recorded only. */
    refundReview: boolean;
}

/** How a new recurring charge is recorded (see `planRecurringCharge`). */
interface RecurringChargePlan {
    invoiceStatus: PaymentStatus;
    amountDue: number;
    chargeKind: RecurringChargeKind;
    refundReview: boolean;
    periodStart: Date;
    periodEnd: Date;
    /** Subscription fields to write: a new paid period, or null (no advance). */
    renewal: ReturnType<typeof paidRenewalFields> | null;
}

/**
 * Create invoice and transaction for recurring subscription payment
 * Used by PAYMENT.SALE.COMPLETED webhook event
 *
 * Period rules: only a `full` charge on a live subscription advances the
 * billing period. A `proration` charge pays the rest of the current period
 * (invoice period ends at `currentPeriodEnd`) and is accepted once per
 * subscription. A charge on an ended (cancelled / expired, e.g. superseded)
 * subscription is recorded (invoice + transaction) with `meta.refundReview`
 * but never advances anything; the caller flags it for refund review.
 */
export async function createRecurringInvoiceAndTransaction(
    params: CreateRecurringInvoiceAndTransactionParams,
    deps: {
        addItemToDb: AddItemToDb;
        updateItemFromDb: UpdateItemFromDb;
        getDataFromDb: GetDataFromDb;
    }
): Promise<CreateRecurringInvoiceAndTransactionResult> {
    const { subscription, saleId, tenantId, models } = params;

    const { addItemToDb, updateItemFromDb, getDataFromDb } = deps;
    // Without an id the transaction cannot be saved, which would orphan the invoice inserted first.
    if (!saleId) {
        throw new Error(`Recurring charge for subscription ${subscription._id} carries no charge id`);
    }
    await ensurePaymentIndexes(models);

    // 1. Check if transaction already exists (IDEMPOTENT)
    const existingTransactions = await getDataFromDb<TransactionDoc>({
        category: "transactions",
        data: {
            tenantId: tenantId,
            transactionId: saleId,
        },
        models: models,
    });

    const existingTransaction = existingTransactions?.[0];
    if (existingTransaction) {
        // Transaction already recorded: finish any step a failed attempt left
        // undone (invoice link, period advance) instead of returning early.
        const transaction = existingTransaction;
        const invoices = await getDataFromDb<InvoiceDoc>({
            category: "invoices",
            data: {
                _id: transaction.invoiceId,
                tenantId: tenantId,
            },
            models: models,
        });
        const invoice = invoices?.[0];
        if (invoice) {
            await completeRecurringPaymentSteps({ subscription, invoice, transaction, tenantId, models }, { updateItemFromDb });
        }
        return { invoice, transaction, ...recordedChargeFlags(invoice, subscription) };
    }

    // 2. An earlier attempt for this sale may have died after inserting the
    //    invoice but before the transaction: reuse that invoice (its period is
    //    authoritative) instead of billing the period twice.
    const orphanInvoice = await findRecurringInvoiceForSale({ subscription, saleId, tenantId, models }, getDataFromDb);
    if (orphanInvoice) {
        const transaction = await insertRecurringTransaction(params, orphanInvoice, addItemToDb);
        await completeRecurringPaymentSteps({ subscription, invoice: orphanInvoice, transaction, tenantId, models }, { updateItemFromDb });
        return { invoice: orphanInvoice, transaction, ...recordedChargeFlags(orphanInvoice, subscription) };
    }

    // 3. Create Invoice for this billing cycle
    const plan = await planRecurringCharge(params, getDataFromDb);

    const invoice = await addItemToDb<InvoiceDoc>({
        category: "invoices",
        data: {
            tenantId: tenantId,
            kind: "recurring", // Required: marks this as recurring invoice
            parentModel: "Subscription",
            parent_id: subscription._id,
            subscriptionId: subscription._id, // Link to subscription
            payerCustomerId: subscription.billingAccountCustomerId,
            billToName: subscription.billToDisplay?.name || "Unknown", // Required field
            billToEmail: subscription.billToDisplay?.email || "",
            amountDue: plan.amountDue, // expected charge for this billing period
            currency: params.currency,
            status: plan.invoiceStatus, // "paid" only when the charge covers amountDue
            provider: params.provider,
            periodStart: plan.periodStart, // Billing period start
            periodEnd: plan.periodEnd, // Billing period end
            transactions: [], // Will add transaction next
            // saleId: retry key (findRecurringInvoiceForSale); chargeKind /
            // refundReview: read back on a redelivery (completeRecurringPaymentSteps).
            meta: { saleId, chargeKind: plan.chargeKind, ...(plan.refundReview ? { refundReview: true } : {}) },
        },
        models: models,
    });

    // 3b. Create Transaction record
    const transaction = await insertRecurringTransaction(params, invoice, addItemToDb);

    // 4. Update Invoice with transaction
    assertWriteMatched(await updateItemFromDb({
        category: "invoices",
        id: invoice._id.toString(),
        data: {
            transactions: [transaction._id],
        },
        models: models,
        filterValues: { tenantId },
    }), "recurring invoice transaction link");

    const result = { invoice, transaction, chargeKind: plan.chargeKind, refundReview: plan.refundReview };

    // 5. Advance the billing period only for a full charge on a live subscription.
    if (!plan.renewal) return result;
    assertWriteMatched(await updateItemFromDb({
        category: "subscriptions",
        id: subscription._id.toString(),
        data: plan.renewal,
        models: models,
        filterValues: { tenantId },
    }), "subscription renewal");

    return result;
}

/**
 * Decides how a new recurring charge is recorded: sufficiency (price, else a
 * once-only proration), the invoice period and whether the period advances.
 */
async function planRecurringCharge(
    params: CreateRecurringInvoiceAndTransactionParams,
    getDataFromDb: GetDataFromDb
): Promise<RecurringChargePlan> {
    const { subscription, amount, currency, tenantId, models } = params;
    const now = new Date();
    const expectation = resolveRecurringChargeExpectation(subscription, amount, currency);
    const isProration = expectation.kind === "proration";
    const prorationUsed =
        expectation.sufficient && isProration &&
        (await hasPaidProrationInvoice(subscription, tenantId, models, getDataFromDb));
    const sufficient = expectation.sufficient && !prorationUsed;
    if (!sufficient) {
        console.error("[payments] Recurring charge does not cover subscription", {
            tenantId,
            subscriptionId: String(subscription._id),
            saleId: params.saleId,
            provider: params.provider,
            paidAmount: amount,
            paidCurrency: currency,
            expectedAmount: expectation.amountDue,
            expectedCurrency: subscription.currency,
            ...(prorationUsed ? { reason: "proration_already_paid" } : {}),
        });
    }
    const refundReview = isEndedSubscriptionStatus(subscription.status);
    const renewal = paidRenewalFields(subscription, now);
    const currentEndMs = toTimeMs(subscription.currentPeriodEnd);
    return {
        invoiceStatus: sufficient ? "paid" : "pending",
        amountDue: expectation.amountDue,
        chargeKind: expectation.kind,
        refundReview,
        periodStart: now,
        // A proration pays only up to the current period end, never past it.
        periodEnd: isProration
            ? new Date(Math.max(now.getTime(), currentEndMs ?? now.getTime()))
            : renewal.currentPeriodEnd,
        renewal: sufficient && !isProration && !refundReview ? renewal : null,
    };
}

/** True when a paid proration invoice already exists: a proration is paid once. */
export async function hasPaidProrationInvoice(
    subscription: SubscriptionDoc,
    tenantId: string,
    models: ModelRegistry,
    getDataFromDb: GetDataFromDb
): Promise<boolean> {
    const invoices = await getDataFromDb<InvoiceDoc>({
        category: "invoices",
        data: {
            tenantId,
            kind: "recurring",
            subscriptionId: subscription._id,
            status: "paid",
            "meta.chargeKind": "proration",
        },
        models,
    });
    return (invoices ?? []).length > 0;
}

/** `chargeKind` / `refundReview` of an already-recorded recurring invoice. */
function recordedChargeFlags(
    invoice: InvoiceDoc | undefined,
    subscription: SubscriptionDoc
): { chargeKind: RecurringChargeKind; refundReview: boolean } {
    const chargeKind: RecurringChargeKind = invoice?.meta?.chargeKind === "proration" ? "proration" : "full";
    const refundReview = invoice?.meta?.refundReview === true || isEndedSubscriptionStatus(subscription.status);
    return { chargeKind, refundReview };
}

/** Recurring invoice an earlier attempt created for this provider sale, if any. */
async function findRecurringInvoiceForSale(
    params: { subscription: SubscriptionDoc; saleId: string | undefined; tenantId: string; models: ModelRegistry },
    getDataFromDb: GetDataFromDb
): Promise<InvoiceDoc | undefined> {
    const invoices = await getDataFromDb<InvoiceDoc>({
        category: "invoices",
        data: {
            tenantId: params.tenantId,
            kind: "recurring",
            subscriptionId: params.subscription._id,
            "meta.saleId": params.saleId,
        },
        models: params.models,
    });
    return invoices?.[0];
}

/** The `paid` transaction of a recurring charge, linked to its invoice. */
function insertRecurringTransaction(
    params: CreateRecurringInvoiceAndTransactionParams,
    invoice: InvoiceDoc,
    addItemToDb: AddItemToDb
): Promise<TransactionDoc> {
    const { subscription } = params;
    return addItemToDb<TransactionDoc>({
        category: "transactions",
        data: {
            tenantId: params.tenantId,
            status: "paid",
            transactionId: params.saleId,
            amount: params.amount,
            currency: params.currency,
            invoiceId: invoice._id,
            provider: params.provider,
            payerCustomerId: subscription.billingAccountCustomerId,
            payerEmail: subscription.billToDisplay?.email || "",
            meta: params.meta,
        },
        models: params.models,
    });
}

/**
 * Idempotent tail of `createRecurringInvoiceAndTransaction` for a redelivery:
 * each step checks its own state. Links the transaction if the invoice lacks
 * it, and advances the billing period to the invoice's period when the
 * invoice is a `paid` full charge on a live subscription and the subscription
 * has not reached it yet (never for a proration or a refund-review charge).
 */
async function completeRecurringPaymentSteps(
    params: {
        subscription: { _id: { toString(): string }; status?: string; currentPeriodEnd?: unknown };
        invoice: Pick<InvoiceDoc, "_id" | "status" | "transactions" | "periodStart" | "periodEnd" | "meta">;
        transaction: { _id: { toString(): string } };
        tenantId: string;
        models: ModelRegistry;
    },
    deps: { updateItemFromDb: UpdateItemFromDb }
): Promise<void> {
    const { subscription, invoice, transaction, tenantId, models } = params;
    const transactionId = transaction._id.toString();
    const isLinked = (invoice.transactions ?? []).some((id) => String(id) === transactionId);
    if (!isLinked) {
        assertWriteMatched(await deps.updateItemFromDb({
            category: "invoices",
            id: invoice._id.toString(),
            data: {},
            customUpdateField: { $addToSet: { transactions: transaction._id } },
            models,
            filterValues: { tenantId },
        }), "recurring invoice transaction link");
    }

    const recordOnly =
        invoice.meta?.chargeKind === "proration" ||
        invoice.meta?.refundReview === true ||
        isEndedSubscriptionStatus(subscription.status);
    const periodEndMs = toTimeMs(invoice.periodEnd);
    const currentEndMs = toTimeMs(subscription.currentPeriodEnd);
    const isPeriodAdvanced = currentEndMs !== null && periodEndMs !== null && currentEndMs >= periodEndMs;
    if (recordOnly || invoice.status !== "paid" || periodEndMs === null || isPeriodAdvanced) return;
    assertWriteMatched(await deps.updateItemFromDb({
        category: "subscriptions",
        id: subscription._id.toString(),
        data: {
            lastBilledAt: invoice.periodStart,
            currentPeriodStart: invoice.periodStart,
            currentPeriodEnd: invoice.periodEnd,
            meta: { compedBy: null },
        },
        models,
        filterValues: { tenantId },
    }), "subscription renewal");
}

function toTimeMs(value: unknown): number | null {
    if (!(value instanceof Date) && typeof value !== "string" && typeof value !== "number") return null;
    const ms = new Date(value).getTime();
    return Number.isFinite(ms) ? ms : null;
}

/**
 * What a recurring charge covers: `full` = the subscription price (a whole
 * billing period); `proration` = only the prorated upgrade amount
 * (`meta.proratedAmount`), which pays the rest of the CURRENT period and
 * never a renewal / new period.
 */
export type RecurringChargeKind = "full" | "proration";

/**
 * Expected amount for a recurring charge: the subscription price, else the
 * prorated upgrade amount (`meta.proratedAmount`) when one is recorded — the
 * first cycle of an upgrade charges only the proration. `kind` says which one
 * the charge covers; callers must not treat a `proration` match as a period.
 */
export function resolveRecurringChargeExpectation(
    subscription: Pick<SubscriptionDoc, "price" | "currency" | "meta">,
    amount: number | undefined,
    currency: string | undefined
): { sufficient: boolean; amountDue: number; kind: RecurringChargeKind } {
    const dueCurrency = subscription.currency || currency;
    const candidates: Array<{ amountDue: unknown; kind: RecurringChargeKind }> = [
        { amountDue: subscription.price, kind: "full" },
        { amountDue: subscription.meta?.proratedAmount, kind: "proration" },
    ];
    const valid = candidates.filter(
        (c): c is { amountDue: number; kind: RecurringChargeKind } =>
            typeof c.amountDue === "number" && Number.isFinite(c.amountDue)
    );
    const [firstValid] = valid;
    if (!firstValid) return { sufficient: false, amountDue: 0, kind: "full" };

    for (const { amountDue, kind } of valid) {
        const check = evaluatePaymentSufficiency({
            paidAmount: amount,
            paidCurrency: currency,
            amountDue,
            dueCurrency,
        });
        if (check.sufficient) return { sufficient: true, amountDue, kind };
    }
    return { sufficient: false, amountDue: firstValid.amountDue, kind: firstValid.kind };
}

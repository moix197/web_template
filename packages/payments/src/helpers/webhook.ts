// Shared webhook processing helpers for all payment providers
// Used by PayPal, MercadoPago, and future providers

import type { PaymentStatus } from "@moix197/helpers";
import { calculatePeriodEnd } from "./periods";

interface ProcessPaymentWebhookParams {
    tenantId: string;
    invoiceId: string;
    captureId: string; // Provider's transaction ID
    amount: number;
    currency: string;
    status: PaymentStatus;
    provider: "paypal" | "mercadopago";
    payerCustomerId: string;
    payerEmail: string;
    meta: any; // Full provider response
    models: any; // Database models
}

interface ProcessPaymentWebhookResult {
    transaction: any;
    invoice: any;
    invoiceStatus: "pending" | "paid" | "void" | "refunded";
    isNewTransaction: boolean;
}

/**
 * Process payment webhook - shared logic for all providers
 * Handles idempotent Transaction creation, Invoice updates, and CheckoutSession updates
 */
export async function processPaymentWebhook(
    params: ProcessPaymentWebhookParams,
    deps: {
        getDataFromDb: any;
        addItemToDb: any;
        updateItemFromDb: any;
    }
): Promise<ProcessPaymentWebhookResult> {
    const {
        tenantId,
        invoiceId,
        captureId,
        amount,
        currency,
        status,
        provider,
        payerCustomerId,
        payerEmail,
        meta,
        models,
    } = params;

    const { getDataFromDb, addItemToDb, updateItemFromDb } = deps;

    // 1. Fetch Invoice to validate it exists and belongs to tenant
    const invoices = await getDataFromDb({
        category: "invoices",
        data: {
            _id: invoiceId,
            tenantId: tenantId,
        },
        models: models,
    });

    if (!invoices || invoices.length === 0) {
        throw new Error("Invoice not found or not accessible");
    }

    const invoice = invoices[0];

    // 2. Check if transaction already exists (IDEMPOTENT)
    const existingTransactions = await getDataFromDb({
        category: "transactions",
        data: {
            tenantId: tenantId,
            transactionId: captureId,
        },
        models: models,
    });

    let transaction;
    let isNewTransaction = false;

    if (existingTransactions && existingTransactions.length > 0) {
        // Transaction already exists - update it
        transaction = existingTransactions[0];
        await updateItemFromDb({
            category: "transactions",
            id: transaction._id.toString(),
            data: {
                status: status,
                amount: amount,
                currency: currency,
                meta: meta,
            },
            models: models,
        });
    } else {
        // Create new transaction
        transaction = await addItemToDb({
            category: "transactions",
            data: {
                tenantId: tenantId,
                status: status,
                transactionId: captureId,
                amount: amount,
                currency: currency,
                invoiceId: invoice._id,
                provider: provider,
                payerCustomerId: payerCustomerId,
                payerEmail: payerEmail,
                meta: meta,
            },
            models: models,
        });
        isNewTransaction = true;
    }

    // 3. Determine invoice status based on transaction status
    const invoiceStatus = await determineInvoiceStatus({
        transactionStatus: status,
        invoiceId: invoice._id,
        tenantId,
        models,
        getDataFromDb,
    });

    // 4. Update Invoice - add transaction to array if not already there
    // TODO: Replace this read-check-write with MongoDB $addToSet for atomic dedup.
    // Under concurrency (capture route + webhook), both can read a stale transactions[]
    // and last-write-wins could lose a transaction ID. $addToSet would prevent this atomically.
    const transactionIds = invoice.transactions || [];
    if (
        isNewTransaction &&
        !transactionIds.some(
            (id: any) => id.toString() === transaction._id.toString()
        )
    ) {
        transactionIds.push(transaction._id);
    }

    await updateItemFromDb({
        category: "invoices",
        id: invoice._id.toString(),
        data: {
            status: invoiceStatus,
            transactions: transactionIds,
        },
        models: models,
    });

    // 5. Update CheckoutSession status if transaction is paid
    if (status === "paid") {
        const checkoutSessions = await getDataFromDb({
            category: "checkoutSessions",
            data: {
                tenantId: tenantId,
                targetModel: "Invoice",
                targetId: invoice._id,
                status: "pending",
            },
            models: models,
        });

        for (const session of checkoutSessions) {
            await updateItemFromDb({
                category: "checkoutSessions",
                id: session._id.toString(),
                data: { status: "approved" },
                models: models,
            });
        }
    }

    return {
        transaction,
        invoice,
        invoiceStatus,
        isNewTransaction,
    };
}

interface DetermineInvoiceStatusParams {
    transactionStatus: PaymentStatus;
    invoiceId: string;
    tenantId: string;
    models: any;
    getDataFromDb: any;
}

/**
 * Determine invoice status based on transaction status and other transactions
 */
export async function determineInvoiceStatus(
    params: DetermineInvoiceStatusParams
): Promise<"pending" | "paid" | "void" | "refunded"> {
    const { transactionStatus, invoiceId, tenantId, models, getDataFromDb } =
        params;

    if (transactionStatus === "paid") {
        return "paid";
    } else if (transactionStatus === "failed") {
        // Check if there are other successful or pending transactions
        const otherTransactions = await getDataFromDb({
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
    referenceString: string;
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
    providerSubscriptionId: string;
    subscriptionData: Record<string, any>;
    updateCheckoutSession?: boolean;
    tenantId: string;
    models: any;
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
    preResolved?: { subscription: any; checkoutSession?: any };
}

interface UpdateSubscriptionFromWebhookResult {
    subscription: any;
    checkoutSession?: any;
}

/**
 * Update subscription from webhook event
 * Handles common pattern: find subscription → update fields → optionally update CheckoutSession
 * Used by ACTIVATED, CANCELLED, SUSPENDED events
 */
export async function updateSubscriptionFromWebhook(
    params: UpdateSubscriptionFromWebhookParams,
    deps: {
        getDataFromDb: any;
        updateItemFromDb: any;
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

    let subscription: any = preResolved?.subscription ?? null;
    let checkoutSession: any = preResolved?.checkoutSession ?? null;

    if (!subscription) {
        // Fast path (Phase 3): single-doc lookup via the
        // { tenantId, providerSessionId } sparse index on CheckoutSession.
        const sessions = await getDataFromDb({
            category: "checkoutSessions",
            data: {
                tenantId: tenantId,
                providerSessionId: providerSubscriptionId,
            },
            models: models,
        });

        if (sessions && sessions.length > 0) {
            checkoutSession = sessions[0];
            const subs = await getDataFromDb({
                category: "subscriptions",
                data: {
                    _id: checkoutSession.targetId,
                    tenantId: tenantId,
                },
                models: models,
            });
            if (subs && subs.length > 0) {
                subscription = subs[0];
            }
        }

        // Fallback: iterate-all for legacy records that don't carry
        // providerSessionId on the CheckoutSession. This path stays
        // covered by a dedicated test — do not remove without removing
        // the test intentionally.
        if (!subscription) {
            const subscriptions = await getDataFromDb({
                category: "subscriptions",
                data: {
                    tenantId: tenantId,
                },
                models: models,
            });

            for (const sub of subscriptions) {
                const fallbackSessions = await getDataFromDb({
                    category: "checkoutSessions",
                    data: {
                        tenantId: tenantId,
                        targetModel: "Subscription",
                        targetId: sub._id,
                        providerSessionId: providerSubscriptionId,
                    },
                    models: models,
                });

                if (fallbackSessions && fallbackSessions.length > 0) {
                    subscription = sub;
                    checkoutSession = fallbackSessions[0];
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

    // 2. Update subscription with provided data
    await updateItemFromDb({
        category: "subscriptions",
        id: subscription._id.toString(),
        data: subscriptionData,
        models: models,
    });

    // 3. Optionally update CheckoutSession status
    if (updateCheckoutSession && checkoutSession) {
        await updateItemFromDb({
            category: "checkoutSessions",
            id: checkoutSession._id.toString(),
            data: { status: "approved" },
            models: models,
        });
    }

    return { subscription, checkoutSession };
}

interface CreateRecurringInvoiceAndTransactionParams {
    subscription: any;
    saleId: string;
    amount: number;
    currency: string;
    tenantId: string;
    provider: "paypal" | "mercadopago";
    meta: any;
    models: any;
}

interface CreateRecurringInvoiceAndTransactionResult {
    invoice: any;
    transaction: any;
}

/**
 * Create invoice and transaction for recurring subscription payment
 * Used by PAYMENT.SALE.COMPLETED webhook event
 */
export async function createRecurringInvoiceAndTransaction(
    params: CreateRecurringInvoiceAndTransactionParams,
    deps: {
        addItemToDb: any;
        updateItemFromDb: any;
        getDataFromDb: any;
    }
): Promise<CreateRecurringInvoiceAndTransactionResult> {
    const { subscription, saleId, amount, currency, tenantId, provider, meta, models } =
        params;

    const { addItemToDb, updateItemFromDb, getDataFromDb } = deps;

    // 1. Check if transaction already exists (IDEMPOTENT)
    const existingTransactions = await getDataFromDb({
        category: "transactions",
        data: {
            tenantId: tenantId,
            transactionId: saleId,
        },
        models: models,
    });

    if (existingTransactions && existingTransactions.length > 0) {
        // Transaction already processed - return existing records
        const transaction = existingTransactions[0];
        const invoices = await getDataFromDb({
            category: "invoices",
            data: {
                _id: transaction.invoiceId,
            },
            models: models,
        });
        return { invoice: invoices[0], transaction };
    }

    // 2. Create Invoice for this billing cycle
    const periodStart = new Date();
    const periodEnd = calculatePeriodEnd(
        subscription.interval || "month",
        subscription.intervalCount || 1,
        periodStart
    );

    const invoice = await addItemToDb({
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
            amountDue: amount, // Required: total amount for this billing period
            currency: currency,
            status: "paid", // Recurring payments are already completed by PayPal
            provider: provider,
            periodStart: periodStart, // Billing period start
            periodEnd: periodEnd, // Billing period end
            transactions: [], // Will add transaction next
        },
        models: models,
    });

    // 3. Create Transaction record
    const transaction = await addItemToDb({
        category: "transactions",
        data: {
            tenantId: tenantId,
            status: "paid",
            transactionId: saleId,
            amount: amount,
            currency: currency,
            invoiceId: invoice._id,
            provider: provider,
            payerCustomerId: subscription.billingAccountCustomerId,
            payerEmail: subscription.billToDisplay?.email || "",
            meta: meta,
        },
        models: models,
    });

    // 4. Update Invoice with transaction
    await updateItemFromDb({
        category: "invoices",
        id: invoice._id.toString(),
        data: {
            transactions: [transaction._id],
        },
        models: models,
    });

    // 5. Update subscription billing period and lastBilledAt
    await updateItemFromDb({
        category: "subscriptions",
        id: subscription._id.toString(),
        data: {
            lastBilledAt: new Date(),
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
        },
        models: models,
    });

    return { invoice, transaction };
}

/**
 * Cross-tenant transaction lookup for provider webhooks.
 *
 * One of the few legitimate reads without a tenant: a refund/reversal names
 * only the provider's payment id, and the stored transaction decides which
 * tenant owns it. The filter is built here from two strings only (never a
 * client object); callers must bind the returned tenant to the verifying
 * merchant account before writing (see webhookAuthority.ts).
 *
 * Index: `{ provider: 1, transactionId: 1 }` (Transactions.model.ts). It is
 * not unique: uniqueness is per tenant (`{ tenantId, transactionId }`), so
 * callers must treat more than one match as ambiguous.
 *
 * @package @moix197/payments
 */

import type { GetDataFromDb, ModelRegistry } from "../documents";

/** The fields of a stored transaction the webhook refund paths use. */
export interface StoredTransaction {
    _id: { toString(): string };
    tenantId: { toString(): string };
    invoiceId?: unknown;
    status?: string;
    amount?: number;
    /**
     * `refundedTotal`: highest cumulative refunded amount recorded by a
     * partial refund; also the compare-and-set token of the next one.
     */
    meta?: { partialRefunds?: PartialRefundEntry[]; refundedTotal?: number; [key: string]: unknown } | null;
}

/** One partial refund recorded on a transaction (`meta.partialRefunds[]`). */
export interface PartialRefundEntry {
    providerEventId?: string;
    /** The provider's refund id (`CanonicalPaymentEvent.refundId`); the entry's key when present. */
    refundId?: string;
    /** This refund alone. */
    amount: number;
    /** Refunded on the payment so far, this refund included. */
    refundedTotal: number;
}

/** Provider payment ids are short opaque tokens (PayPal ~17 chars, MP numeric). */
const MAX_PROVIDER_PAYMENT_ID_LENGTH = 128;

export async function findTransactionsByProviderPaymentId(
    params: { provider: string; providerPaymentId: string },
    deps: {
        getDataFromDb: GetDataFromDb;
        models: ModelRegistry;
    }
): Promise<StoredTransaction[]> {
    const { provider, providerPaymentId } = params;
    if (
        typeof providerPaymentId !== "string" ||
        providerPaymentId.length === 0 ||
        providerPaymentId.length > MAX_PROVIDER_PAYMENT_ID_LENGTH
    ) {
        return [];
    }
    // limit 2: one row is the answer, two means ambiguous.
    const rows = await deps.getDataFromDb<StoredTransaction>({
        category: "transactions",
        data: { provider, transactionId: providerPaymentId },
        models: deps.models,
        limit: 2,
    });
    return Array.isArray(rows) ? rows : [];
}

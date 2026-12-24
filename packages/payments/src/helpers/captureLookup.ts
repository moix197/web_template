/**
 * Finds out what became of an order of an invoice and records it. Shared by the
 * capture itself (captureInvoice.ts) and the job that looks for unfinished
 * payments (unfinishedPayments.ts). Looks up and records only: nothing here
 * captures, refunds or cancels.
 *
 * @package @moix197/payments
 */
import type { CaptureResponse, PaymentProvider } from "../interface";
import { readStringField } from "../documents";
import type {
    AddItemToDb,
    GetDataFromDb,
    InvoiceDoc,
    ModelRegistry,
    PaymentProviderName,
    TransactionDoc,
    UpdateItemFromDb,
} from "../documents";
import { OrderNotFoundError } from "./captureErrors";
import { evaluatePaymentSufficiency, invoiceStatusesAllowedToReach } from "./invoiceStatus";
import { processPaymentWebhook } from "./webhook";

/** An order at a provider and the account it belongs to. */
export interface CaptureOrder {
    orderId: string;
    provider: PaymentProviderName;
    merchantAccountId: string;
    /** The provider app that made the order (`providerAppOf`); absent on records of version 1.0.0. */
    providerApp?: string;
}

/** Where an order lives: what it takes to talk to its provider. */
export type CaptureAccount = Omit<CaptureOrder, "orderId">;

export interface CaptureLookupDeps<TProvider = Pick<PaymentProvider, "findCapture">> {
    getDataFromDb: GetDataFromDb;
    addItemToDb: AddItemToDb;
    updateItemFromDb: UpdateItemFromDb;
    models: ModelRegistry;
    /** Provider client of a merchant account of the tenant; throws when it is gone. */
    resolveProvider: (account: CaptureAccount) => Promise<TProvider>;
}

export interface CaptureLookup {
    tenantId: string;
    invoice: InvoiceDoc;
    deps: CaptureLookupDeps;
}

export type RecordedPayment = Awaited<ReturnType<typeof processPaymentWebhook>>;

/**
 * `findCapture` for a stored order: null only when it certainly has no capture.
 * An unknown order counts as such when the account's app is known to have made
 * it (`resolveCaptureProvider` checked that); otherwise the error stays.
 */
export async function findOrderCapture(provider: Pick<PaymentProvider, "findCapture">, order: CaptureOrder): Promise<CaptureResponse | null> {
    try {
        return await provider.findCapture(order.orderId);
    } catch (error) {
        if (error instanceof OrderNotFoundError && order.providerApp) return null;
        throw error;
    }
}

/** The capture of an earlier order, null when it has none, undefined when the provider cannot be asked. */
export async function lookUpCapture({ tenantId, invoice, deps }: CaptureLookup, order: CaptureOrder): Promise<CaptureResponse | null | undefined> {
    try {
        return await findOrderCapture(await deps.resolveProvider(order), order);
    } catch (error) {
        console.error("[payments] Could not check an earlier capture of an invoice", {
            tenantId,
            invoiceId: String(invoice._id),
            orderId: order.orderId,
            error: error instanceof Error ? error.message : String(error),
        });
        return undefined;
    }
}

/** Shared with the webhook path: idempotent per capture, amount check, `paid` is kept. */
export function recordCapture({ tenantId, invoice, deps }: CaptureLookup, order: CaptureOrder, capture: CaptureResponse): Promise<RecordedPayment> {
    return processPaymentWebhook(
        {
            tenantId,
            invoiceId: invoice._id.toString(),
            captureId: capture.captureId,
            amount: capture.amount,
            currency: capture.currency,
            status: capture.status,
            provider: order.provider,
            payerCustomerId: invoice.payerCustomerId?.toString(),
            payerEmail: invoice.billToEmail,
            meta: {
                source: "capture",
                orderId: order.orderId,
                merchantAccountId: String(order.merchantAccountId),
                ...(order.providerApp ? { providerApp: order.providerApp } : {}),
            },
            models: deps.models,
        },
        deps
    );
}

/**
 * True when a recorded payment already covers the invoice: the app stopped
 * before the invoice was marked paid. Marks it, so it is not charged again.
 */
export async function settleRecordedPayment({ tenantId, invoice, deps }: Pick<CaptureLookup, "tenantId" | "invoice"> & {
    deps: Pick<CaptureLookupDeps, "getDataFromDb" | "updateItemFromDb" | "models">;
}): Promise<boolean> {
    const id = invoice._id.toString();
    const paid = await deps.getDataFromDb<TransactionDoc>({
        category: "transactions",
        data: { tenantId, invoiceId: id, status: "paid" },
        models: deps.models,
    });
    const covers = ({ amount, currency }: TransactionDoc) =>
        evaluatePaymentSufficiency({
            paidAmount: amount,
            paidCurrency: currency,
            amountDue: invoice.amountDue,
            dueCurrency: invoice.currency || "USD",
        }).sufficient;
    if (!paid.some(covers)) return false;
    await deps.updateItemFromDb({
        category: "invoices",
        id,
        data: { status: "paid" },
        filterValues: { tenantId, status: { $in: invoiceStatusesAllowedToReach("paid") } },
        models: deps.models,
    });
    return true;
}

/** The order `recordCapture` stored with a payment; null for a payment recorded another way. */
export function orderOfPayment(payment: TransactionDoc): CaptureOrder | null {
    const orderId = readStringField(payment.meta, "orderId");
    const merchantAccountId = readStringField(payment.meta, "merchantAccountId");
    if (!orderId || !merchantAccountId || payment.provider === "manual") return null;
    return { orderId, provider: payment.provider, merchantAccountId, providerApp: readStringField(payment.meta, "providerApp") };
}

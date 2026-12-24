/**
 * An item has one invoice. When its price, the payment provider or what the
 * plan includes changes while that invoice is unpaid, the invoice follows,
 * unless money is already on its way: that payment keeps what was bought.
 *
 * @package @moix197/payments
 */
import { isRecord, toDate, type InvoiceDoc, type PaymentProviderName, type PlanCopy, type PlanDoc, type TransactionDoc } from "../documents";
import { PENDING_CAPTURE_MS } from "./captureInvoice";
import { settleRecordedPayment } from "./captureLookup";
import { isInvoiceChargeable } from "./invoiceStatus";
import { claimAgeMs } from "./recordClaim";
import { checkUnfinishedPayments, type UnfinishedPaymentsDeps } from "./unfinishedPayments";

/** What a plan costs now, as an invoice stores it. */
export interface InvoicePrice {
    amountDue: number;
    currency: string;
    discount: number;
}

export function invoicePriceOf(plan: Pick<PlanDoc, "price"> & Partial<Pick<PlanDoc, "totalPrice" | "discount" | "currency">>): InvoicePrice {
    return { amountDue: plan.totalPrice || plan.price, currency: plan.currency || "USD", discount: plan.discount || 0 };
}

/** True when an order of `amount` pays exactly what the invoice says now. */
export function isInvoicePrice(invoice: Pick<InvoiceDoc, "amountDue" | "currency">, price: { amount?: number | null; currency?: string | null }): boolean {
    return Number(price.amount) === Number(invoice.amountDue) && sameCurrency(price.currency, invoice.currency);
}

/** The same plan with the same contents, whenever each copy was made. */
function isPlanCopy({ planName, planContents }: InvoiceDoc, copy: PlanCopy): boolean {
    const contents = (value: object | null | undefined) => JSON.stringify({ ...value, savedAt: undefined });
    return planName === copy.planName && contents(planContents) === contents(copy.planContents);
}

const sameCurrency = (a: string | null | undefined, b: string | null | undefined) => (a || "USD").toUpperCase() === (b || "USD").toUpperCase();

export type UnpaidInvoiceUpdate =
    | { state: "ready"; invoice: InvoiceDoc }
    /** A payment at the old price is running or on hold: nothing may be charged now. */
    | { state: "busy" }
    /** Settled meanwhile, for example by a payment nobody had recorded yet. */
    | { state: "settled" };

interface UpdateUnpaidInvoiceParams {
    tenantId: string;
    invoice: InvoiceDoc;
    price: InvoicePrice;
    planCopy?: PlanCopy;
    provider: PaymentProviderName;
}

async function readInvoice(tenantId: string, id: string, deps: UnfinishedPaymentsDeps): Promise<InvoiceDoc | undefined> {
    return (await deps.getDataFromDb<InvoiceDoc>({ category: "invoices", data: { _id: id, tenantId }, models: deps.models }))[0];
}

/**
 * Like the capture itself, it stops waiting after `PENDING_CAPTURE_MS` for a
 * payment that was asked about just now without an answer (`unanswered`).
 * "Still on hold" is an answer: that money may arrive, whatever its age.
 */
async function hasPaymentUnderway(tenantId: string, invoice: InvoiceDoc, unanswered: string[], deps: UnfinishedPaymentsDeps): Promise<boolean> {
    const isGivenUp = (id: string, ageMs: number) => ageMs >= PENDING_CAPTURE_MS && unanswered.includes(id);
    if (invoice.captureClaim && !isGivenUp(String(invoice._id), claimAgeMs(invoice.captureClaim))) return true;
    const pending = await deps.getDataFromDb<TransactionDoc>({
        category: "transactions",
        data: { tenantId, invoiceId: String(invoice._id), status: "pending" },
        models: deps.models,
    });
    return pending.some(({ _id, createdAt }) => !isGivenUp(String(_id), Date.now() - toDate(createdAt).getTime()));
}

/** Gives an unpaid invoice today's price, provider and plan contents. Charges nothing. */
export async function updateUnpaidInvoice(
    { tenantId, invoice, price, planCopy, provider }: UpdateUnpaidInvoiceParams,
    deps: UnfinishedPaymentsDeps
): Promise<UnpaidInvoiceUpdate> {
    const isCurrent = ({ amountDue, currency, provider: current }: InvoiceDoc) =>
        isInvoicePrice({ amountDue, currency }, { amount: price.amountDue, currency: price.currency }) && current === provider;
    const isUpToDate = (row: InvoiceDoc) => isCurrent(row) && (!planCopy || isPlanCopy(row, planCopy));
    if (isUpToDate(invoice)) return { state: "ready", invoice };

    const id = String(invoice._id);
    const { unanswered } = await checkUnfinishedPayments(deps, new Date(), { tenantId, invoiceId: id });
    const current = await readInvoice(tenantId, id, deps);
    if (!current || !isInvoiceChargeable(current.status)) return { state: "settled" };
    if (isUpToDate(current)) return { state: "ready", invoice: current };
    if (await hasPaymentUnderway(tenantId, current, unanswered, deps)) {
        // Only the contents differ: they stay as they were bought, and the capture itself says "busy".
        return isCurrent(current) ? { state: "ready", invoice: current } : { state: "busy" };
    }
    if (await settleRecordedPayment({ tenantId, invoice: current, deps })) return { state: "settled" };

    const write = await deps.updateItemFromDb({
        category: "invoices",
        id,
        data: { ...price, ...planCopy, provider },
        // Unchanged since it was read: a capture that began (or even ended) since then has touched it.
        filterValues: { tenantId, status: current.status, updatedAt: current.updatedAt, "captureClaim.token": current.captureClaim?.token ?? null },
        models: deps.models,
    });
    if (isRecord(write) && Number(write.matchedCount) > 0) return { state: "ready", invoice: { ...current, ...price, ...planCopy, provider } };
    const winner = await readInvoice(tenantId, id, deps);
    return winner && isInvoiceChargeable(winner.status) && isCurrent(winner) ? { state: "ready", invoice: winner } : { state: "busy" };
}

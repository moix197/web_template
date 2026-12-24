/**
 * The `check-unfinished-payments` job. Two kinds of payment can be left without
 * an end: a capture whose answer never arrived (the invoice still holds its
 * `captureClaim`) and a payment recorded as `pending`. A provider message
 * normally ends them, but messages get lost, and a workspace with its own
 * PayPal app gets none. The job asks the provider and records the answer the
 * way a capture or a message does (`recordCapture`), so whoever is first, the
 * same money is recorded once.
 *
 * It only looks up and records: it never captures, charges, refunds or cancels.
 *
 * Two runs at once share nothing but the database: each payment is reserved
 * with a compare-and-set before the provider is asked, by moving the date of
 * its next check. The same date spaces the checks of one that stays open.
 *
 * @package @moix197/payments
 */
import { isRecord, toDate, type DbFilter, type InvoiceDoc, type PaymentProviderName, type Recheck, type TransactionDoc } from "../documents";
import { resolveCaptureProvider } from "./captureAccount";
import { OrderNotFoundError } from "./captureErrors";
import { CAPTURE_IN_FLIGHT_MS } from "./captureInvoice";
import { findOrderCapture, orderOfPayment, recordCapture, type CaptureLookupDeps, type CaptureOrder } from "./captureLookup";
import { releaseClaim } from "./recordClaim";

/** Most payments of each kind looked at in one run; the rest wait for the next. */
export const UNFINISHED_PAYMENTS_BATCH = 20;
/** No look-up starts after this: on serverless one call runs every due job. */
const RUN_BUDGET_MS = 20_000;
/** Errors of the provider after which the run stops: it is probably down. */
const MAX_PROVIDER_ERRORS = 3;
const FIRST_RECHECK_MS = 15 * 60 * 1000;
const MAX_RECHECK_MS = 24 * 60 * 60 * 1000;
/** A waiting customer does not wait for the next check of the job, only for this. */
const MIN_RECHECK_MS = 60 * 1000;
/** Providers with one-time payments, whose orders can be looked up. */
const PROVIDERS: readonly PaymentProviderName[] = ["paypal"];

export type UnfinishedPaymentsDeps = Omit<CaptureLookupDeps, "resolveProvider">;

export interface UnfinishedPaymentsResult {
    /** Payments the provider was asked about, or would have been if their account still existed. */
    checked: number;
    /** Payments that got an end. */
    recorded: number;
    /** Captures that turned out never to have happened: the invoice can be paid again. */
    released: number;
    /** The provider did not answer; asked again later. */
    failed: number;
    /** Ids of the invoices (abandoned captures) and transactions the provider could tell nothing about. */
    unanswered: string[];
}

/** One payment without an end. */
interface Unfinished {
    tenantId: string;
    invoiceId: string;
    order: CaptureOrder | null;
    /** The abandoned claim; absent for a pending payment. */
    claimToken?: string;
    recheck: Recheck | null | undefined;
    /** Where `recheck` is stored, and what the record must still be. */
    record: { category: "invoices" | "transactions"; id: string; field: string; filter: DbFilter };
}

/** Narrows a check to one invoice, for a request that needs to know now. */
export interface UnfinishedPaymentsScope {
    tenantId: string;
    invoiceId: string;
}

const isDue = (now: Date) => ({ $not: { $gt: now } });

/** From check number `count` to the next one. */
const waitAfter = (count: number) => Math.min(FIRST_RECHECK_MS * 2 ** Math.min(count - 1, 10), MAX_RECHECK_MS);

function wasJustChecked(recheck: Recheck | null | undefined, now: Date): boolean {
    if (!recheck) return false;
    return now.getTime() - (toDate(recheck.nextAt).getTime() - waitAfter(recheck.count)) < MIN_RECHECK_MS;
}

async function findAbandonedCaptures(deps: UnfinishedPaymentsDeps, now: Date, only?: UnfinishedPaymentsScope): Promise<Unfinished[]> {
    const invoices = await deps.getDataFromDb<InvoiceDoc>({
        category: "invoices",
        data: {
            // `$exists` is the partial index's filter, so the planner can use it.
            "captureClaim.claimedAt": { $exists: true, $lte: new Date(now.getTime() - CAPTURE_IN_FLIGHT_MS) },
            "captureClaim.provider": { $in: PROVIDERS },
            ...(only ? { tenantId: only.tenantId, _id: only.invoiceId } : { "captureClaim.recheck.nextAt": isDue(now) }),
        },
        sort: { "captureClaim.claimedAt": 1 },
        limit: UNFINISHED_PAYMENTS_BATCH,
        models: deps.models,
    });
    return invoices.flatMap(({ _id, tenantId, captureClaim: claim }) => {
        if (!claim) return [];
        const { orderId, provider, providerApp } = claim;
        return {
            tenantId: String(tenantId),
            invoiceId: String(_id),
            order: { orderId, provider, providerApp, merchantAccountId: String(claim.merchantAccountId) },
            claimToken: claim.token,
            recheck: claim.recheck,
            record: { category: "invoices", id: String(_id), field: "captureClaim.recheck", filter: { "captureClaim.token": claim.token } },
        } satisfies Unfinished;
    });
}

async function findPendingPayments(deps: UnfinishedPaymentsDeps, now: Date, only?: UnfinishedPaymentsScope): Promise<Unfinished[]> {
    const payments = await deps.getDataFromDb<TransactionDoc>({
        category: "transactions",
        data: { status: "pending", provider: { $in: PROVIDERS }, ...(only ?? { "recheck.nextAt": isDue(now) }) },
        sort: { "recheck.nextAt": 1 },
        limit: UNFINISHED_PAYMENTS_BATCH,
        models: deps.models,
    });
    return payments.map((payment) => ({
        tenantId: String(payment.tenantId),
        invoiceId: String(payment.invoiceId),
        order: orderOfPayment(payment),
        recheck: payment.recheck,
        record: { category: "transactions", id: String(payment._id), field: "recheck", filter: { status: "pending" } },
    }));
}

/** Moves the date of the next check; false when another run was first or the payment got its end meanwhile. */
async function reserve({ tenantId, recheck, record }: Unfinished, now: Date, deps: UnfinishedPaymentsDeps): Promise<boolean> {
    // A check before its date does not make the job's pauses longer.
    const isEarly = recheck && toDate(recheck.nextAt).getTime() > now.getTime();
    const count = isEarly ? recheck.count : (recheck?.count ?? 0) + 1;
    const write = await deps.updateItemFromDb({
        category: record.category,
        id: record.id,
        data: {},
        customUpdateField: { $set: { [record.field]: { count, nextAt: new Date(now.getTime() + waitAfter(count)) } } },
        filterValues: { ...record.filter, tenantId, [`${record.field}.nextAt`]: recheck ? toDate(recheck.nextAt) : null },
        models: deps.models,
    });
    return isRecord(write) && Number(write.matchedCount) > 0;
}

type CheckResult = "recorded" | "released" | "open" | "unanswered" | "provider-error";

async function checkPayment(item: Unfinished, order: CaptureOrder, deps: UnfinishedPaymentsDeps): Promise<CheckResult> {
    const { tenantId, invoiceId, claimToken } = item;
    // Outside the provider's own errors: an account that is gone, or now another app's, says nothing about the others.
    const provider = await resolveCaptureProvider(tenantId, order, deps);
    let capture: Awaited<ReturnType<typeof findOrderCapture>>;
    try {
        capture = await findOrderCapture(provider, order);
    } catch (error) {
        // The provider works; a claim of version 1.0.0 does not say whether this is the app that made its order.
        if (error instanceof OrderNotFoundError) return "unanswered";
        logUnfinished("The provider could not say what became of a payment", item, error);
        return "provider-error";
    }
    const release = async () => {
        if (!claimToken) return;
        const target = { category: "invoices", id: invoiceId, field: "captureClaim", filter: { tenantId } };
        await releaseClaim(target, { token: claimToken }, deps);
    };
    if (!capture) {
        // A pending payment was captured, so for it this only means the wrong account was asked.
        if (!claimToken) return "unanswered";
        await release();
        return "released";
    }
    if (!claimToken && capture.status === "pending") return "open";

    const invoices = await deps.getDataFromDb<InvoiceDoc>({ category: "invoices", data: { _id: invoiceId, tenantId }, models: deps.models });
    const invoice = invoices[0];
    if (!invoice) throw new Error("The payment's invoice does not exist");
    await recordCapture({ tenantId, invoice, deps: { ...deps, resolveProvider: async () => provider } }, order, capture);
    await release();
    return capture.status === "pending" ? "open" : "recorded";
}

function logUnfinished(message: string, { tenantId, invoiceId, order }: Unfinished, error: unknown): void {
    console.error(`[unfinishedPayments] ${message}`, {
        tenantId,
        invoiceId,
        orderId: order?.orderId,
        error: error instanceof Error ? error.message : String(error),
    });
}

/** The `check-unfinished-payments` job, over all tenants; with `only`, the same for one invoice. */
export async function checkUnfinishedPayments(
    deps: UnfinishedPaymentsDeps,
    now: Date = new Date(),
    only?: UnfinishedPaymentsScope
): Promise<UnfinishedPaymentsResult> {
    const result: UnfinishedPaymentsResult = { checked: 0, recorded: 0, released: 0, failed: 0, unanswered: [] };
    const started = Date.now();
    const restingAccounts = new Set<string>();
    for (const item of [...(await findAbandonedCaptures(deps, now, only)), ...(await findPendingPayments(deps, now, only))]) {
        if (Date.now() - started > RUN_BUDGET_MS || result.failed >= MAX_PROVIDER_ERRORS) break;
        const { order } = item;
        if (only && wasJustChecked(item.recheck, now)) continue;
        try {
            if (!(await reserve(item, now, deps))) continue;
            // Reserved all the same: those of a broken account must not stay first in line.
            if (order && restingAccounts.has(order.merchantAccountId)) {
                result.unanswered.push(item.record.id);
                continue;
            }
            result.checked += 1;
            if (!order) throw new Error("The payment names no order");
            const outcome = await checkPayment(item, order, deps);
            if (outcome === "recorded" || outcome === "released") result[outcome] += 1;
            if (outcome === "provider-error") {
                result.failed += 1;
                restingAccounts.add(order.merchantAccountId);
            }
            if (outcome === "provider-error" || outcome === "unanswered") result.unanswered.push(item.record.id);
        } catch (error) {
            result.unanswered.push(item.record.id);
            logUnfinished("A payment could not be checked", item, error);
        }
    }
    return result;
}

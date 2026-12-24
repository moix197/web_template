/**
 * Captures an approved order for an invoice, at most one at a time per invoice
 * and never twice for the same money.
 *
 * The invoice carries a claim (`captureClaim`) from before the provider is
 * asked until its answer is recorded. A claim left behind by a crash or an
 * unknown answer does not block for good: once the attempt can no longer be
 * running, the next request asks the provider what became of THAT order. Money
 * found is recorded; only an order known to be uncaptured gives way.
 *
 * @package @moix197/payments
 */
import { PaymentStatusValues } from "@moix197/helpers";
import type { CaptureResponse, PaymentProvider } from "../interface";
import { readStringField, toDate } from "../documents";
import type {
    AddItemToDb,
    CaptureClaim,
    GetDataFromDb,
    InvoiceDoc,
    ModelRegistry,
    PaymentProviderName,
    TransactionDoc,
    UpdateItemFromDb,
} from "../documents";
import { CaptureRejectedError } from "./captureErrors";
import { isInvoiceChargeable } from "./invoiceStatus";
import { claimAgeMs, newClaim, releaseClaim, writeClaim, type ClaimTarget } from "./recordClaim";
import { processPaymentWebhook } from "./webhook";

/** Longer than one capture can take (the PayPal client gives up after 30 s, twice with a new token). */
export const CAPTURE_IN_FLIGHT_MS = 3 * 60 * 1000;

/**
 * How long a capture blocks another while the provider cannot say what became
 * of it (its account may be gone for good). An answer counts whatever its age.
 */
export const PENDING_CAPTURE_MS = 7 * 24 * 60 * 60 * 1000;

const CHARGEABLE_STATUSES = PaymentStatusValues.filter(isInvoiceChargeable);

/** The order to capture and the account it belongs to. */
export interface CaptureOrder {
    orderId: string;
    provider: PaymentProviderName;
    merchantAccountId: string;
}

export interface CaptureInvoiceDeps {
    getDataFromDb: GetDataFromDb;
    addItemToDb: AddItemToDb;
    updateItemFromDb: UpdateItemFromDb;
    models: ModelRegistry;
    /** Provider client of a merchant account of the tenant; throws when it is gone. */
    resolveProvider: (order: Omit<CaptureOrder, "orderId">) => Promise<Pick<PaymentProvider, "capturePayment" | "findCapture">>;
}

type RecordedPayment = Awaited<ReturnType<typeof processPaymentWebhook>>;

export type CaptureOutcome =
    /** The provider answered and the answer is recorded (paid, pending or failed). */
    | { state: "recorded"; capture: CaptureResponse; result: RecordedPayment }
    /** Another attempt is running, or an earlier payment is not settled yet. */
    | { state: "busy" }
    /** The invoice is already settled; this order was not captured. */
    | { state: "settled" }
    /** Refused, no money moved. */
    | { state: "rejected"; sameOrderCanRetry: boolean }
    /** The provider did not say what happened; a later attempt finds out. */
    | { state: "unconfirmed" };

interface Attempt {
    tenantId: string;
    invoice: InvoiceDoc;
    order: CaptureOrder;
    deps: CaptureInvoiceDeps;
}

function claimTarget({ tenantId, invoice }: Attempt): ClaimTarget {
    return {
        category: "invoices",
        id: invoice._id.toString(),
        field: "captureClaim",
        filter: { tenantId, status: { $in: CHARGEABLE_STATUSES } },
    };
}

export async function captureInvoicePayment(attempt: Attempt): Promise<CaptureOutcome> {
    const claim: CaptureClaim = { ...newClaim(), ...attempt.order };
    const refused = await takeClaim(attempt, claim);
    if (refused) return refused;

    const target = claimTarget(attempt);
    // Read under the claim: whoever held it before has recorded its payment by now.
    const earlier = await resolvePendingPayment(attempt);
    if (earlier) {
        await releaseClaim(target, claim, attempt.deps);
        return earlier;
    }
    const outcome = await captureOrder(attempt);
    // Recorded or refused: done. Anything else keeps the claim for the next attempt to resolve.
    if (outcome.state !== "unconfirmed") await releaseClaim(target, claim, attempt.deps);
    return outcome;
}

/** Takes the invoice's claim; otherwise why this attempt must stop. */
async function takeClaim(attempt: Attempt, claim: CaptureClaim): Promise<CaptureOutcome | null> {
    const target = claimTarget(attempt);
    if (await writeClaim(target, claim, null, attempt.deps)) return null;

    const invoice = await readInvoice(attempt);
    if (!invoice || !isInvoiceChargeable(invoice.status)) return { state: "settled" };
    const held = invoice.captureClaim;
    if (!held || claimAgeMs(held) < CAPTURE_IN_FLIGHT_MS) return { state: "busy" };

    const resolved = await resolveLeftClaim(attempt, held);
    if (resolved && !(resolved.state === "unconfirmed" && claimAgeMs(held) >= PENDING_CAPTURE_MS)) return resolved;
    // Counted from here: the look-up above took its own time.
    claim.claimedAt = new Date();
    return (await writeClaim(target, claim, held, attempt.deps)) ? null : { state: "busy" };
}

/** What became of the order of an abandoned claim; null when it moved no money and may be replaced. */
async function resolveLeftClaim(attempt: Attempt, held: CaptureClaim): Promise<CaptureOutcome | null> {
    const capture = await lookUpCapture(attempt, held);
    if (!capture) return capture === null ? null : { state: "unconfirmed" };
    const outcome = await recordEarlierCapture(attempt, held, capture);
    if (outcome) await releaseClaim(claimTarget(attempt), held, attempt.deps);
    return outcome;
}

/** The capture of an earlier order, null when it has none, undefined when the provider cannot be asked. */
async function lookUpCapture(attempt: Attempt, order: CaptureOrder): Promise<CaptureResponse | null | undefined> {
    try {
        return await (await attempt.deps.resolveProvider(order)).findCapture(order.orderId);
    } catch (error) {
        console.error("[payments] Could not check an earlier capture of an invoice", {
            tenantId: attempt.tenantId,
            invoiceId: String(attempt.invoice._id),
            orderId: order.orderId,
            error: error instanceof Error ? error.message : String(error),
        });
        return undefined;
    }
}

/** Records what became of an earlier order; null when its money is not ours, so this attempt may go on. */
async function recordEarlierCapture(attempt: Attempt, earlier: CaptureOrder, capture: CaptureResponse): Promise<CaptureOutcome | null> {
    const result = await recordCapture(attempt, earlier, capture);
    if (earlier.orderId === attempt.order.orderId) return { state: "recorded", capture, result };
    if (capture.status === "failed" || capture.status === "refunded") return null;
    return { state: result.invoiceStatus === "paid" ? "settled" : "busy" };
}

async function captureOrder(attempt: Attempt): Promise<CaptureOutcome> {
    const { order, deps } = attempt;
    const provider = await deps.resolveProvider(order);
    let capture: CaptureResponse | null;
    try {
        capture = await provider.capturePayment(order.orderId);
    } catch (error) {
        if (error instanceof CaptureRejectedError) return { state: "rejected", sameOrderCanRetry: error.sameOrderCanRetry };
        // No answer, or "already captured": the order itself knows.
        capture = await provider.findCapture(order.orderId).catch(() => null);
        if (!capture) return { state: "unconfirmed" };
    }
    return { state: "recorded", capture, result: await recordCapture(attempt, order, capture) };
}

/** Shared with the webhook path: idempotent per capture, amount check, `paid` is kept. */
function recordCapture(attempt: Attempt, order: CaptureOrder, capture: CaptureResponse): Promise<RecordedPayment> {
    const { tenantId, invoice, deps } = attempt;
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
            meta: { source: "capture", orderId: order.orderId, merchantAccountId: String(order.merchantAccountId) },
            models: deps.models,
        },
        deps
    );
}

async function readInvoice({ tenantId, invoice, deps }: Attempt): Promise<InvoiceDoc | undefined> {
    const rows = await deps.getDataFromDb<InvoiceDoc>({
        category: "invoices",
        data: { _id: invoice._id.toString(), tenantId },
        models: deps.models,
    });
    return rows?.[0];
}

/**
 * An earlier capture that was pending when recorded. It may have settled
 * without a notification reaching us, so the provider is asked; null when it
 * does not stand in the way.
 */
async function resolvePendingPayment(attempt: Attempt): Promise<CaptureOutcome | null> {
    const { tenantId, invoice, order, deps } = attempt;
    const pending = await deps.getDataFromDb<TransactionDoc>({
        category: "transactions",
        data: { tenantId, invoiceId: invoice._id.toString(), status: "pending" },
        models: deps.models,
    });
    // One call to the provider at most: the claim must outlast this attempt.
    const latest = pending.sort((a, b) => toDate(b.createdAt).getTime() - toDate(a.createdAt).getTime())[0];
    if (!latest) return null;

    const orderId = readStringField(latest.meta, "orderId");
    const earlier = orderId
        ? { ...order, orderId, merchantAccountId: readStringField(latest.meta, "merchantAccountId") ?? order.merchantAccountId }
        : null;
    const capture = earlier && (await lookUpCapture(attempt, earlier));
    if (earlier && capture) return recordEarlierCapture(attempt, earlier, capture);
    // It was captured, so an order without a capture means the wrong account was asked.
    const age = Date.now() - toDate(latest.createdAt).getTime();
    return age < PENDING_CAPTURE_MS ? { state: "busy" } : null;
}

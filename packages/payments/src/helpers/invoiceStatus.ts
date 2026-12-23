/**
 * Invoice payment-integrity rules: payment sufficiency and the invoice status
 * state machine. Pure functions, no DB access.
 *
 * @package @moix197/payments
 */

import { PaymentStatusValues, isTerminalStatus, type PaymentStatus } from "@moix197/helpers";

// ==================== PAYMENT SUFFICIENCY ====================

/** ISO-4217 currencies whose minor unit is not 2 decimals. Default: 2. */
const CURRENCY_MINOR_UNIT_DIGITS: Record<string, number> = {
    BIF: 0, CLP: 0, DJF: 0, GNF: 0, ISK: 0, JPY: 0, KMF: 0, KRW: 0,
    PYG: 0, RWF: 0, UGX: 0, VND: 0, VUV: 0, XAF: 0, XOF: 0, XPF: 0,
    BHD: 3, IQD: 3, JOD: 3, KWD: 3, LYD: 3, OMR: 3, TND: 3,
};

function toMinorUnits(amount: number, currency: string): number {
    const digits = CURRENCY_MINOR_UNIT_DIGITS[currency] ?? 2;
    return Math.round(amount * 10 ** digits);
}

export type PaymentSufficiencyReason =
    | "currency_mismatch"
    | "amount_short"
    | "invalid_amount";

export interface PaymentSufficiencyResult {
    sufficient: boolean;
    reason?: PaymentSufficiencyReason;
}

/**
 * Decide whether a captured payment settles an amount due.
 *
 * Sufficient only when the currencies match (case-insensitive) and the paid
 * amount, rounded to the currency's minor unit, is >= the amount due rounded
 * the same way (so float noise below one minor unit never flips the result).
 */
export function evaluatePaymentSufficiency(params: {
    paidAmount: unknown;
    paidCurrency: unknown;
    amountDue: unknown;
    dueCurrency: unknown;
}): PaymentSufficiencyResult {
    const paidCurrency = String(params.paidCurrency ?? "").toUpperCase();
    const dueCurrency = String(params.dueCurrency ?? "").toUpperCase();
    const paid = Number(params.paidAmount);
    const due = Number(params.amountDue);

    if (!Number.isFinite(paid) || !Number.isFinite(due) || paid < 0 || due < 0) {
        return { sufficient: false, reason: "invalid_amount" };
    }
    if (!paidCurrency || paidCurrency !== dueCurrency) {
        return { sufficient: false, reason: "currency_mismatch" };
    }
    if (toMinorUnits(paid, paidCurrency) < toMinorUnits(due, dueCurrency)) {
        return { sufficient: false, reason: "amount_short" };
    }
    return { sufficient: true };
}

// ==================== INVOICE STATUS STATE MACHINE ====================

/**
 * Allowed invoice status transitions (self-transitions are always no-ops).
 *
 * - `paid` is sticky: only an explicit refund moves it (→ `refunded`).
 * - `refunded` is final.
 * - `void` / `failed` may still become `paid` when the provider reports money
 *   actually captured (late completion after a denied attempt): recording real
 *   money wins over the earlier failure. They never fall back to `pending`.
 */
export const INVOICE_STATUS_TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
    unpaid: ["pending", "paid", "failed", "void"],
    pending: ["unpaid", "paid", "failed", "void", "refunded"],
    failed: ["paid", "void"],
    void: ["paid"],
    paid: ["refunded"],
    refunded: [],
};

function isPaymentStatus(value: string): value is PaymentStatus {
    return PaymentStatusValues.some((status) => status === value);
}

/** True when an invoice may move from `from` to `to` (or stays the same). */
export function isInvoiceTransitionAllowed(from: string, to: string): boolean {
    if (from === to) return true;
    return isPaymentStatus(from) && isPaymentStatus(to) && INVOICE_STATUS_TRANSITIONS[from].includes(to);
}

/**
 * Statuses an invoice may currently hold for a move to `to` to be legal.
 * Used as a compare-and-set filter so concurrent writers can't break the
 * state machine (e.g. a late `pending` overwriting `paid`).
 */
export function invoiceStatusesAllowedToReach(to: PaymentStatus): PaymentStatus[] {
    return (Object.keys(INVOICE_STATUS_TRANSITIONS) as PaymentStatus[]).filter(
        (from) => isInvoiceTransitionAllowed(from, to)
    );
}

/** The status an invoice ends in: `proposed` when allowed, else `current`. */
export function resolveInvoiceStatus(
    current: PaymentStatus | undefined,
    proposed: PaymentStatus
): PaymentStatus {
    const from = current || "pending";
    return isInvoiceTransitionAllowed(from, proposed) ? proposed : from;
}

/** An invoice can be charged only while it is neither paid nor terminal. */
export function isInvoiceChargeable(status: string | undefined): boolean {
    const s = status || "pending";
    return s !== "paid" && !isTerminalStatus(s);
}

/** Throws when the invoice is paid / void / refunded / failed. */
export function assertInvoiceChargeable(invoice: { status?: string }): void {
    if (!isInvoiceChargeable(invoice?.status)) {
        throw new Error("This invoice is already settled and cannot be charged");
    }
}

/** What decides how often a plan or a subscription (which copies these from its plan) is billed. */
export interface BillingPeriodSource {
    readonly price?: unknown;
    readonly interval?: unknown;
    readonly intervalCount?: unknown;
}

function isPaid(source: BillingPeriodSource): boolean {
    return Number(source.price) > 0;
}

/** Months per interval; the providers bill a paid `unlimited` plan monthly. */
const INTERVAL_MONTHS: Readonly<Record<string, number>> = { month: 1, unlimited: 1, year: 12 };

/** The billed period as text (`month:1`, `month:12`, `week:2`); missing parts read as the schema defaults (1 month). */
function periodKey(source: BillingPeriodSource): string {
    const interval = String(source.interval || "month");
    const count = Number(source.intervalCount) || 1;
    const months = INTERVAL_MONTHS[interval];
    return months ? `month:${months * count}` : `${interval}:${count}`;
}

/**
 * Whether going from the active subscription `current` to `target` changes how
 * often a paid plan is billed (monthly <-> yearly). There is no billing for
 * that yet, so it is refused. Free to paid is a new subscription and paid to
 * free a cancellation: neither counts.
 */
export function isPaidPeriodSwitch(
    current: BillingPeriodSource | null | undefined,
    target: BillingPeriodSource | null | undefined,
): boolean {
    if (!current || !target) return false;
    return isPaid(current) && isPaid(target) && periodKey(current) !== periodKey(target);
}

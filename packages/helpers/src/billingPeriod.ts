/** What decides how often a plan or a subscription (which copies these from its plan) is billed. */
export interface BillingPeriodSource {
    readonly price?: unknown;
    readonly interval?: unknown;
    readonly intervalCount?: unknown;
}

function isPaid(source: BillingPeriodSource): boolean {
    return Number(source.price) > 0;
}

/** `month:1`, `year:1`...; missing parts read as the schema defaults (every 1 month). */
function periodKey(source: BillingPeriodSource): string {
    return `${source.interval || "month"}:${Number(source.intervalCount) || 1}`;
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

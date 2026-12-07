import type { BillablePlan } from "../interface";

/** PayPal REST limits: catalog product `description` 1..256 chars, billing plan `description` 1..127. */
export const PAYPAL_PRODUCT_DESCRIPTION_MAX = 256;
export const PAYPAL_PLAN_DESCRIPTION_MAX = 127;

function truncateText(text: string, max: number): string {
    if (text.length <= max) return text;
    // Never split a UTF-16 surrogate pair.
    const code = text.charCodeAt(max - 1);
    const end = code >= 0xd800 && code <= 0xdbff ? max - 1 : max;
    return text.slice(0, end).trimEnd();
}

/**
 * Descriptions sent to PayPal for a plan's catalog product and billing plan:
 * the plan's own `desc` (Plan schema field) when set, else a generated text,
 * truncated to PayPal's length limits.
 */
export function paypalPlanDescriptions(plan: Pick<BillablePlan, "name" | "desc">): {
    product: string;
    billingPlan: string;
} {
    const desc = plan.desc?.trim();
    return {
        product: truncateText(desc || `Subscription product for ${plan.name}`, PAYPAL_PRODUCT_DESCRIPTION_MAX),
        billingPlan: truncateText(desc || `Subscription to ${plan.name}`, PAYPAL_PLAN_DESCRIPTION_MAX),
    };
}

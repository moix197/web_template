/** The system plans a new database starts with. Server-only. */
import type { ProductPlan } from "@moix197/helpers";
import { calculateTotalPrice } from "@moix197/helpers/src/priceCalculations";
import { serverSettings } from "@moix197/product/server";

/** Every workspace starts on it, so it always exists and is always free. */
const FREE_PLAN = { code: "FREE", name: "Free Tier", price: 0, discount: 0, totalPrice: 0, interval: "unlimited" };
const DEFAULT_PAID_PLANS: readonly ProductPlan[] = [
    { code: "PREMIUMT", name: "Premium Team Tier", price: 250, discount: 20, interval: "month" },
];

function planProblem({ code, price, discount = 0 }: ProductPlan, codes: readonly string[]): string | null {
    if (!/^[A-Z0-9_]+$/.test(code)) return "the code must be capital letters, digits and _";
    if (code === FREE_PLAN.code) return "FREE is core's free plan";
    if (codes.indexOf(code) !== codes.lastIndexOf(code)) return "the code is used twice";
    if (!Number.isFinite(price) || price <= 0) return "the price must be more than 0";
    if (!(discount >= 0 && discount < 100)) return "the discount must be from 0 to less than 100";
    return null;
}

/** The free plan first, then the product's paid plans (core's example when it lists none). */
export function buildSystemPlans(paid: readonly ProductPlan[] = DEFAULT_PAID_PLANS): readonly (Record<string, unknown> & { code: string })[] {
    const codes = paid.map(({ code }) => code);
    for (const plan of paid) {
        const problem = planProblem(plan, codes);
        if (problem) throw new Error(`packages/product/server.ts, plan "${plan.code}": ${problem}`);
    }
    return [
        FREE_PLAN,
        ...paid.map(({ description, discount = 0, ...plan }) => ({
            ...plan,
            ...(description === undefined ? {} : { desc: description }),
            discount,
            totalPrice: calculateTotalPrice({ basePrice: plan.price, discount }),
        })),
    ];
}

export const systemPlans = buildSystemPlans(serverSettings.plans);

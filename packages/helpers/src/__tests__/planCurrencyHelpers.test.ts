import { describe, it, expect } from "vitest";
import {
    groupPlansByCurrency,
    resolveDefaultPlanCurrency,
    type PlanRecord,
} from "../planCurrencyHelpers";

const TENANT_ID = "tenant-abc";
const PRICE_FIELD = "price";

/** Factory — ensures every fixture has tenantId and a sensible default shape. */
function makePlan(overrides: Partial<PlanRecord> = {}): PlanRecord {
    return {
        tenantId: TENANT_ID,
        price: 100,
        currency: "USD",
        ...overrides,
    };
}

// ---------------------------------------------------------------------------
// groupPlansByCurrency
// ---------------------------------------------------------------------------

describe("groupPlansByCurrency", () => {
    it("(1) empty plans array returns {}", () => {
        expect(groupPlansByCurrency([], PRICE_FIELD)).toEqual({});
    });

    it("(2) single-currency: returns one key with all plans", () => {
        const plans = [
            makePlan({ _id: "p1", price: 100, currency: "USD" }),
            makePlan({ _id: "p2", price: 200, currency: "USD" }),
        ];
        const result = groupPlansByCurrency(plans, PRICE_FIELD);
        expect(Object.keys(result)).toEqual(["USD"]);
        expect(result.USD).toHaveLength(2);
    });

    it("(3) free plan (price === 0) appears in every currency group", () => {
        const freePlan = makePlan({ _id: "free", price: 0, currency: "USD" });
        const eurPlan = makePlan({ _id: "eur1", price: 50, currency: "EUR" });
        const usdPlan = makePlan({ _id: "usd1", price: 100, currency: "USD" });
        const plans = [freePlan, eurPlan, usdPlan];

        const result = groupPlansByCurrency(plans, PRICE_FIELD);

        // Free plan must be in both tabs
        expect(result.USD).toContain(freePlan);
        expect(result.EUR).toContain(freePlan);
    });

    it("(4) free plan appears in a group whose currency differs from the free plan's own currency field", () => {
        // freePlan.currency = "USD" but it should appear in the EUR group too
        const freePlan = makePlan({ _id: "free", price: 0, currency: "USD" });
        const eurPlan = makePlan({ _id: "eur1", price: 50, currency: "EUR" });
        const plans = [freePlan, eurPlan];

        const result = groupPlansByCurrency(plans, PRICE_FIELD);

        expect(result.EUR).toContainEqual(freePlan);
    });

    it("(5) non-free plan only appears in its own currency group", () => {
        const usdPlan = makePlan({ _id: "usd1", price: 100, currency: "USD" });
        const eurPlan = makePlan({ _id: "eur1", price: 50, currency: "EUR" });
        const plans = [usdPlan, eurPlan];

        const result = groupPlansByCurrency(plans, PRICE_FIELD);

        expect(result.USD).toContain(usdPlan);
        expect(result.USD).not.toContain(eurPlan);
        expect(result.EUR).toContain(eurPlan);
        expect(result.EUR).not.toContain(usdPlan);
    });

    it("(6) plans with null currency are skipped (no crash, no extra key)", () => {
        const plans = [
            makePlan({ _id: "p1", price: 100, currency: "USD" }),
            makePlan({ _id: "p2", price: 200, currency: null }),
        ];

        expect(() => groupPlansByCurrency(plans, PRICE_FIELD)).not.toThrow();
        const result = groupPlansByCurrency(plans, PRICE_FIELD);
        expect(Object.keys(result)).toEqual(["USD"]);
    });

    it("(7) plans with undefined currency are skipped (no crash, no extra key)", () => {
        const plans = [
            makePlan({ _id: "p1", price: 100, currency: "USD" }),
            makePlan({ _id: "p2", price: 200, currency: undefined }),
        ];

        expect(() => groupPlansByCurrency(plans, PRICE_FIELD)).not.toThrow();
        const result = groupPlansByCurrency(plans, PRICE_FIELD);
        expect(Object.keys(result)).toEqual(["USD"]);
    });

    it("(8) plan with null currency but price 0 (free) still appears in every group", () => {
        const freePlan = makePlan({ _id: "free", price: 0, currency: null });
        const usdPlan = makePlan({ _id: "usd1", price: 100, currency: "USD" });
        const eurPlan = makePlan({ _id: "eur1", price: 50, currency: "EUR" });
        const plans = [freePlan, usdPlan, eurPlan];

        const result = groupPlansByCurrency(plans, PRICE_FIELD);

        expect(result.USD).toContainEqual(freePlan);
        expect(result.EUR).toContainEqual(freePlan);
        // null currency should not produce its own key
        expect(Object.keys(result)).not.toContain("null");
        expect(Object.keys(result)).not.toContain("");
    });

    it("(9) all plans are free: each appears in every currency group; only currencies actually present become keys", () => {
        const p1 = makePlan({ _id: "p1", price: 0, currency: "USD" });
        const p2 = makePlan({ _id: "p2", price: 0, currency: "EUR" });
        const plans = [p1, p2];

        const result = groupPlansByCurrency(plans, PRICE_FIELD);

        expect(Object.keys(result).sort()).toEqual(["EUR", "USD"]);
        // Both free plans appear in both groups
        expect(result.USD).toContainEqual(p1);
        expect(result.USD).toContainEqual(p2);
        expect(result.EUR).toContainEqual(p1);
        expect(result.EUR).toContainEqual(p2);
    });

    it("(10) only one free plan: returns single-key object with that plan", () => {
        const freePlan = makePlan({ _id: "free", price: 0, currency: "USD" });
        const result = groupPlansByCurrency([freePlan], PRICE_FIELD);

        expect(Object.keys(result)).toEqual(["USD"]);
        expect(result.USD).toContainEqual(freePlan);
    });

    it("(11) lowercase 'usd' is normalized to 'USD' before grouping", () => {
        const plans = [
            makePlan({ _id: "p1", price: 100, currency: "usd" }),
            makePlan({ _id: "p2", price: 200, currency: "USD" }),
        ];
        const result = groupPlansByCurrency(plans, PRICE_FIELD);

        // Must be one key "USD", not two keys "usd"/"USD"
        expect(Object.keys(result)).toEqual(["USD"]);
        expect(result.USD).toHaveLength(2);
    });

    it("(12) duplicate currencies: two paid plans with the same currency land in one group", () => {
        const plans = [
            makePlan({ _id: "p1", price: 100, currency: "EUR" }),
            makePlan({ _id: "p2", price: 200, currency: "EUR" }),
        ];
        const result = groupPlansByCurrency(plans, PRICE_FIELD);

        expect(Object.keys(result)).toEqual(["EUR"]);
        expect(result.EUR).toHaveLength(2);
    });

    it("(13) 2+ currencies with USD absent: both become keys, no USD key injected", () => {
        const plans = [
            makePlan({ _id: "p1", price: 100, currency: "EUR" }),
            makePlan({ _id: "p2", price: 200, currency: "ARS" }),
        ];
        const result = groupPlansByCurrency(plans, PRICE_FIELD);

        expect(Object.keys(result).sort()).toEqual(["ARS", "EUR"]);
        expect(result.USD).toBeUndefined();
    });
});

// ---------------------------------------------------------------------------
// resolveDefaultPlanCurrency
// ---------------------------------------------------------------------------

describe("resolveDefaultPlanCurrency", () => {
    it("(1) USD present → returns 'USD'", () => {
        expect(resolveDefaultPlanCurrency(["EUR", "USD", "ARS"])).toBe("USD");
    });

    it("(2) USD absent → returns first element", () => {
        expect(resolveDefaultPlanCurrency(["EUR", "ARS"])).toBe("EUR");
    });

    it("(3) empty array → returns ''", () => {
        expect(resolveDefaultPlanCurrency([])).toBe("");
    });

    it("(4) single-element array with USD → 'USD'", () => {
        expect(resolveDefaultPlanCurrency(["USD"])).toBe("USD");
    });

    it("(5) single-element array without USD → that element", () => {
        expect(resolveDefaultPlanCurrency(["ARS"])).toBe("ARS");
    });
});

/**
 * Regression: the Plan schema stores its description as `desc`, but the
 * PayPal billing-plan / product creation read `plan.description` (never set),
 * so PayPal always got the generated fallback text. They now send `desc`,
 * truncated to PayPal's limits (product 256, billing plan 127 chars).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { PayPalProvider } from "../providers/paypal";
import {
    paypalPlanDescriptions,
    PAYPAL_PLAN_DESCRIPTION_MAX,
    PAYPAL_PRODUCT_DESCRIPTION_MAX,
} from "../helpers/paypalPlanDescriptions";
import type { PlanDoc, UpdateItemFromDb } from "../documents";
import { mockGetDataFromDb } from "./fakeDb";

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

function makePlan(overrides: Partial<PlanDoc> = {}): PlanDoc {
    return {
        _id: "64b0000000000000000000dd",
        tenantId: "64b000000000000000000001",
        name: "Gold",
        desc: "Gold tier with priority support",
        price: 20,
        currency: "USD",
        interval: "month",
        status: "active",
        meta: { paypal_product_id: "PROD-1" },
        ...overrides,
    };
}

function makeProvider() {
    return new PayPalProvider({ pp_client_id: "id", pp_client_secret: "secret" }, "system-tenant-id", "sandbox");
}

function postedBody(pathPart: string): { description?: string } {
    const call = mockFetch.mock.calls.find(
        (c) => String(c[0]).includes(pathPart) && c[1]?.method === "POST"
    );
    expect(call).toBeDefined();
    return JSON.parse(call?.[1]?.body);
}

const deps = () => ({
    getDataFromDb: mockGetDataFromDb(),
    updateItemFromDb: vi.fn<UpdateItemFromDb>().mockResolvedValue({}),
    models: {},
});

describe("PayPalProvider.createSubscriptionPlan — plan description", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, "log").mockImplementation(() => {});
    });

    it("sends Plan.desc as the billing plan description", async () => {
        mockFetch
            .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: "tok" }) })
            .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "P-PLAN-1" }) });

        const result = await makeProvider().createSubscriptionPlan(makePlan(), deps());

        expect(result).toEqual({ billingPlanId: "P-PLAN-1", productId: "PROD-1" });
        expect(postedBody("/billing/plans").description).toBe("Gold tier with priority support");
    });

    it("sends Plan.desc as the product description when the product is created", async () => {
        mockFetch
            .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: "tok" }) })
            .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "PROD-NEW" }) })
            .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: "tok" }) })
            .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "P-PLAN-2" }) });

        await makeProvider().createSubscriptionPlan(makePlan({ meta: {} }), deps());

        expect(postedBody("/catalogs/products").description).toBe("Gold tier with priority support");
    });

    it("falls back to the generated text when the plan has no desc", async () => {
        mockFetch
            .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: "tok" }) })
            .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "P-PLAN-3" }) });

        await makeProvider().createSubscriptionPlan(makePlan({ desc: "  " }), deps());

        expect(postedBody("/billing/plans").description).toBe("Subscription to Gold");
    });
});

describe("PayPalProvider.createSubscriptionPlan — the plan's terms", () => {
    beforeEach(() => {
        mockFetch.mockReset();
        vi.spyOn(console, "log").mockImplementation(() => {});
    });
    const answerNewPlan = () =>
        mockFetch
            .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: "tok" }) })
            .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "P-NEW" }) });
    const posted = () => JSON.parse(mockFetch.mock.calls.find((c) => String(c[0]).includes("/billing/plans"))?.[1]?.body);

    it("charges a plan of every 3 months every 3 months", async () => {
        answerNewPlan();
        await makeProvider().createSubscriptionPlan(makePlan({ intervalCount: 3 }), deps());
        expect(posted().billing_cycles[0].frequency).toEqual({ interval_unit: "MONTH", interval_count: 3 });
    });

    it("uses the saved PayPal plan only while price, currency and period are the same", async () => {
        answerNewPlan();
        const calls = deps();
        await makeProvider().createSubscriptionPlan(makePlan(), calls);
        const saved = calls.updateItemFromDb.mock.calls.at(-1)![0].data!.meta as Record<string, unknown>;
        mockFetch.mockReset();

        const same = await makeProvider().createSubscriptionPlan(makePlan({ meta: saved }), deps());
        expect(same.billingPlanId).toBe("P-NEW");
        expect(mockFetch).not.toHaveBeenCalled();

        for (const change of [{ price: 25 }, { currency: "EUR" }, { interval: "year" as const }, { intervalCount: 2 }]) {
            mockFetch.mockReset();
            answerNewPlan();
            await makeProvider().createSubscriptionPlan(makePlan({ meta: saved, ...change }), deps());
            expect(posted(), JSON.stringify(change)).toBeDefined();
        }
    });

    it("replaces a PayPal plan saved before its terms were", async () => {
        answerNewPlan();
        const meta = { paypal_product_id: "PROD-1", paypal_billing_plan_id: "P-OLD" };
        expect(await makeProvider().createSubscriptionPlan(makePlan({ meta }), deps())).toEqual({ billingPlanId: "P-NEW", productId: "PROD-1" });
    });
});

describe("paypalPlanDescriptions", () => {
    it("truncates to PayPal's product and billing-plan limits", () => {
        const result = paypalPlanDescriptions({ name: "Gold", desc: "d".repeat(400) });
        expect(result.product).toHaveLength(PAYPAL_PRODUCT_DESCRIPTION_MAX);
        expect(result.billingPlan).toHaveLength(PAYPAL_PLAN_DESCRIPTION_MAX);
    });

    it("never splits a surrogate pair at the limit", () => {
        const desc = `${"d".repeat(PAYPAL_PLAN_DESCRIPTION_MAX - 1)}😀`;
        expect(paypalPlanDescriptions({ name: "Gold", desc }).billingPlan).toBe("d".repeat(PAYPAL_PLAN_DESCRIPTION_MAX - 1));
    });

    it("truncates a long generated fallback too", () => {
        const name = "N".repeat(300);
        const result = paypalPlanDescriptions({ name });
        expect(result.product.length).toBeLessThanOrEqual(PAYPAL_PRODUCT_DESCRIPTION_MAX);
        expect(result.billingPlan.length).toBeLessThanOrEqual(PAYPAL_PLAN_DESCRIPTION_MAX);
    });
});

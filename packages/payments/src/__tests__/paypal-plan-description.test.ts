/**
 * Documents a pre-existing gap (found while typing the payments package):
 * the Plan schema stores its description as `desc`, but
 * `PayPalProvider.createSubscriptionPlan` reads `plan.description`, which a
 * Plan document never has. The plan's own description is therefore never
 * sent to PayPal; the generated fallback text always is.
 *
 * Not fixed (behavior change on the provider side). If the provider is
 * changed to read `desc`, update this expectation.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { PayPalProvider } from "../providers/paypal";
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

describe("PayPalProvider.createSubscriptionPlan — plan description (known gap)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, "log").mockImplementation(() => {});
    });

    it("sends the generated fallback, not Plan.desc, as the billing plan description", async () => {
        mockFetch
            .mockResolvedValueOnce({ ok: true, json: async () => ({ access_token: "tok" }) })
            .mockResolvedValueOnce({ ok: true, json: async () => ({ id: "P-PLAN-1" }) });
        const provider = new PayPalProvider(
            { pp_client_id: "id", pp_client_secret: "secret" },
            "system-tenant-id",
            "sandbox"
        );
        const plan = makePlan();

        const result = await provider.createSubscriptionPlan(plan, {
            getDataFromDb: mockGetDataFromDb(),
            updateItemFromDb: vi.fn<UpdateItemFromDb>().mockResolvedValue({}),
            models: {},
        });

        expect(result).toEqual({ billingPlanId: "P-PLAN-1", productId: "PROD-1" });
        const planCall = mockFetch.mock.calls.find(
            (call) => String(call[0]).includes("/billing/plans") && call[1]?.method === "POST"
        );
        expect(planCall).toBeDefined();
        const body: { description?: string } = JSON.parse(planCall?.[1]?.body);
        expect(body.description).toBe("Subscription to Gold");
        expect(body.description).not.toBe(plan.desc);
    });
});

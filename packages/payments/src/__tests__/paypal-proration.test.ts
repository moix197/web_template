/**
 * PayPal proration unit tests (Phase 6).
 *
 * Asserts that `PayPalProvider.createSubscription` with a `proration` parameter:
 *   (A) Creates a dynamic billing plan with a TRIAL cycle at proratedAmount
 *       and a REGULAR cycle at the full plan price.
 *   (B) Creates a subscription against the dynamic plan (not the base plan).
 *   (C) Returns { subscriptionId, approvalUrl, prorationChargeUrl: undefined }
 *       — PayPal handles proration natively in one approval, no separate URL needed.
 *
 * These tests close the prior review's untested-PayPal gap.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { PayPalProvider } from "../providers/paypal";

// ==================== PayPal SDK / fetch Mocks ====================

/** A billing cycle of the PayPal create-plan request body. */
interface BillingCycleBody {
    tenure_type: string;
    total_cycles: number;
    pricing_scheme: { fixed_price: { value: string } };
    frequency: { interval_unit: string; interval_count: number };
}

// Mock fetch globally — PayPal provider uses raw fetch for subscription + billing plan calls
const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

function makeProvider(): PayPalProvider {
    return new PayPalProvider(
        { pp_client_id: "test-client-id", pp_client_secret: "test-secret" },
        "system-tenant-id",
        "sandbox"
    );
}

function mockAccessTokenResponse(): void {
    mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: "test-access-token" }),
    });
}

function mockCreateBillingPlanResponse(planId: string): void {
    mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: planId }),
    });
}

function mockCreateSubscriptionResponse(subId: string, approvalUrl: string): void {
    mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
            id: subId,
            links: [{ rel: "approve", href: approvalUrl }],
        }),
    });
}

// ==================== Tests ====================

describe("PayPalProvider.createSubscription — proration (Phase 6)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("builds a TRIAL(proratedAmount) + REGULAR(full price) dynamic billing plan and returns prorationChargeUrl: undefined", async () => {
        const DYNAMIC_PLAN_ID = "P-paypal-dynamic-001";
        const SUBSCRIPTION_ID = "I-paypal-sub-001";
        const APPROVAL_URL = "https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=BA-001";

        // Access token (called by createDynamicBillingPlan + createSubscription)
        mockAccessTokenResponse(); // for createDynamicBillingPlan
        mockCreateBillingPlanResponse(DYNAMIC_PLAN_ID);
        mockAccessTokenResponse(); // for createSubscription
        mockCreateSubscriptionResponse(SUBSCRIPTION_ID, APPROVAL_URL);

        const provider = makeProvider();
        const proration = {
            proratedAmount: 50,
            daysRemaining: 15,
            totalDays: 30,
            dailyRate: 3.33,
        };
        const plan = {
            _id: "plan-123",
            name: "Pro Plan",
            price: 200,
            currency: "USD",
            interval: "month",
            intervalCount: 1,
        };

        const result = await provider.createSubscription({
            billingPlanId: "P-paypal-base-plan",
            productId: "PROD-paypal-001",
            tenantId: "system-tenant-id",
            subscriptionId: "mongo-sub-id-001",
            successUrl: "https://example.com/success",
            cancelUrl: "https://example.com/cancel",
            payerEmail: "payer@example.com",
            plan,
            proration,
        });

        expect(result.subscriptionId).toBe(SUBSCRIPTION_ID);
        expect(result.approvalUrl).toBe(APPROVAL_URL);
        // PayPal proration is handled natively — no separate checkout URL needed
        expect(result.prorationChargeUrl).toBeUndefined();

        // Verify the dynamic billing plan was created with TRIAL + REGULAR cycles
        const billingPlanCall = mockFetch.mock.calls.find(
            (call) => call[0].includes("/billing/plans") && call[1]?.method === "POST"
        );
        expect(billingPlanCall).toBeDefined();

        const planBody = JSON.parse(billingPlanCall![1].body);
        const cycles: BillingCycleBody[] = planBody.billing_cycles;

        // TRIAL cycle: charges proratedAmount for daysRemaining days
        const trialCycle = cycles.find((c) => c.tenure_type === "TRIAL");
        expect(trialCycle).toBeDefined();
        expect(trialCycle?.total_cycles).toBe(1);
        expect(trialCycle?.pricing_scheme.fixed_price.value).toBe("50.00"); // proratedAmount
        expect(trialCycle?.frequency.interval_unit).toBe("DAY");
        expect(trialCycle?.frequency.interval_count).toBe(15); // daysRemaining

        // REGULAR cycle: perpetual (total_cycles: 0), charges FULL plan price
        const regularCycle = cycles.find((c) => c.tenure_type === "REGULAR");
        expect(regularCycle).toBeDefined();
        expect(regularCycle?.total_cycles).toBe(0); // infinite
        expect(regularCycle?.pricing_scheme.fixed_price.value).toBe("200.00"); // full price

        // Verify the subscription was created against the DYNAMIC plan (not the base plan)
        const subscriptionCall = mockFetch.mock.calls.find(
            (call) => call[0].includes("/billing/subscriptions") && call[1]?.method === "POST"
        );
        expect(subscriptionCall).toBeDefined();
        const subBody = JSON.parse(subscriptionCall![1].body);
        expect(subBody.plan_id).toBe(DYNAMIC_PLAN_ID);
        expect(subBody.custom_id).toBe("system-tenant-id:mongo-sub-id-001");
    });

    it.each([
        ["month", 1, "MONTH", 1],
        ["month", 3, "MONTH", 3],
        ["year", 1, "YEAR", 1],
        ["year", undefined, "YEAR", 1],
    ])("after the prorated days a plan of every %s x%s is charged every %s x%i", async (interval, intervalCount, unit, count) => {
        mockAccessTokenResponse();
        mockFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ id: "P-DYN" }) });
        mockAccessTokenResponse();
        mockCreateSubscriptionResponse("I-1", "https://www.sandbox.paypal.com/approve");

        await makeProvider().createSubscription({
            billingPlanId: "P-BASE",
            productId: "PROD-1",
            tenantId: "system-tenant-id",
            subscriptionId: "sub-1",
            successUrl: "https://example.com/success",
            cancelUrl: "https://example.com/cancel",
            payerEmail: "payer@example.com",
            plan: { name: "Pro", price: 300, currency: "USD", interval, intervalCount },
            proration: { daysRemaining: 15, proratedAmount: 50 } as Parameters<PayPalProvider["createSubscription"]>[0]["proration"],
        });

        const planCall = mockFetch.mock.calls.find((call) => call[0].includes("/billing/plans"));
        const cycles: BillingCycleBody[] = JSON.parse(planCall![1].body).billing_cycles;
        expect(cycles.find((cycle) => cycle.tenure_type === "REGULAR")?.frequency).toEqual({ interval_unit: unit, interval_count: count });
    });

    it("createSubscription WITHOUT proration uses the base billing plan (no dynamic plan created)", async () => {
        const BASE_PLAN_ID = "P-paypal-base-plan";
        const SUBSCRIPTION_ID = "I-paypal-sub-002";
        const APPROVAL_URL = "https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=BA-002";

        // Access token + subscription response (no billing plan creation)
        mockAccessTokenResponse();
        mockCreateSubscriptionResponse(SUBSCRIPTION_ID, APPROVAL_URL);

        const provider = makeProvider();

        const result = await provider.createSubscription({
            billingPlanId: BASE_PLAN_ID,
            tenantId: "system-tenant-id",
            subscriptionId: "mongo-sub-id-002",
            successUrl: "https://example.com/success",
            cancelUrl: "https://example.com/cancel",
            payerEmail: "payer@example.com",
            // No proration — standard new subscription
        });

        expect(result.subscriptionId).toBe(SUBSCRIPTION_ID);
        expect(result.approvalUrl).toBe(APPROVAL_URL);
        expect(result.prorationChargeUrl).toBeUndefined();

        // No billing plan creation call should have been made
        const billingPlanCalls = mockFetch.mock.calls.filter(
            (call) => call[0].includes("/billing/plans") && call[1]?.method === "POST"
        );
        expect(billingPlanCalls).toHaveLength(0);

        // Subscription created against the BASE plan
        const subscriptionCall = mockFetch.mock.calls.find(
            (call) => call[0].includes("/billing/subscriptions") && call[1]?.method === "POST"
        );
        expect(subscriptionCall).toBeDefined();
        const subBody = JSON.parse(subscriptionCall![1].body);
        expect(subBody.plan_id).toBe(BASE_PLAN_ID);
    });

    it("createSubscription with proration daysRemaining=0 uses the base plan (no TRIAL cycle)", async () => {
        const BASE_PLAN_ID = "P-paypal-base-plan";
        const SUBSCRIPTION_ID = "I-paypal-sub-003";
        const APPROVAL_URL = "https://www.sandbox.paypal.com/webapps/billing/subscriptions?ba_token=BA-003";

        mockAccessTokenResponse();
        mockCreateSubscriptionResponse(SUBSCRIPTION_ID, APPROVAL_URL);

        const provider = makeProvider();
        const zeroDayProration = {
            proratedAmount: 0,
            daysRemaining: 0,
            totalDays: 30,
            dailyRate: 0,
        };

        const result = await provider.createSubscription({
            billingPlanId: BASE_PLAN_ID,
            productId: "PROD-paypal-001",
            tenantId: "system-tenant-id",
            subscriptionId: "mongo-sub-id-003",
            successUrl: "https://example.com/success",
            cancelUrl: "https://example.com/cancel",
            payerEmail: "payer@example.com",
            plan: { name: "Pro", price: 200, currency: "USD", interval: "month" },
            proration: zeroDayProration,
        });

        // daysRemaining=0 → condition in provider is false, uses base plan
        expect(result.prorationChargeUrl).toBeUndefined();

        const billingPlanCalls = mockFetch.mock.calls.filter(
            (call) => call[0].includes("/billing/plans") && call[1]?.method === "POST"
        );
        expect(billingPlanCalls).toHaveLength(0);

        const subscriptionCall = mockFetch.mock.calls.find(
            (call) => call[0].includes("/billing/subscriptions") && call[1]?.method === "POST"
        );
        const subBody = JSON.parse(subscriptionCall![1].body);
        expect(subBody.plan_id).toBe(BASE_PLAN_ID);
    });
});

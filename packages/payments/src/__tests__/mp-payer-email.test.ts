/**
 * Unit tests for MercadoPagoProvider.createSubscription — Phase 3.
 *
 * Verifies that PreApproval.create is called with payer_email unconditionally
 * and WITHOUT card_token_id or status fields, and that init_point is returned
 * as approvalUrl.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MercadoPagoProvider } from "../providers/mercadopago";

// ==================== MP SDK Mocks ====================

// Shared fn reference so assertions can inspect what PreApproval.create was called with.
const mockPreApprovalCreate = vi.fn();

vi.mock("mercadopago", () => {
    // Use function constructors (not arrow functions) so `new` works correctly.
    function MockMercadoPagoConfig(this: any, _config: any) {
        this.accessToken = _config?.accessToken ?? "";
    }
    function MockPreApproval(this: any, _config: any) {
        this.get = vi.fn();
        this.create = mockPreApprovalCreate;
        this.update = vi.fn();
    }
    function MockPreApprovalPlan(this: any, _config: any) {
        this.create = vi.fn();
        this.get = vi.fn();
    }
    function MockPayment(this: any, _config: any) {
        this.get = vi.fn();
    }
    function MockPreference(this: any, _config: any) {
        this.create = vi.fn();
    }
    return {
        MercadoPagoConfig: MockMercadoPagoConfig,
        PreApproval: MockPreApproval,
        PreApprovalPlan: MockPreApprovalPlan,
        Payment: MockPayment,
        Preference: MockPreference,
    };
});

// ==================== Constants ====================

const SYSTEM_TENANT_ID = "697c1e5fd8397dab11aac601";
const BILLING_PLAN_ID = "preapproval-plan-abc123";
const SUBSCRIPTION_MONGO_ID = "507f1f77bcf86cd799439011";
const PREAPPROVAL_ID = "pa-preapproval-xyz789";
const INIT_POINT = "https://mp.com/checkout/abc";

function makeProvider(): MercadoPagoProvider {
    return new MercadoPagoProvider(
        {
            mp_access_token: "APP_USR-test-token",
            mp_webhook_secret: "test-secret",
        },
        SYSTEM_TENANT_ID,
        "sandbox"
    );
}

function makeParams(overrides?: Record<string, unknown>) {
    return {
        billingPlanId: BILLING_PLAN_ID,
        tenantId: SYSTEM_TENANT_ID,
        subscriptionId: SUBSCRIPTION_MONGO_ID,
        successUrl: "https://example.com/payments/success",
        cancelUrl: "https://example.com/payments/cancel",
        payerEmail: "buyer@example.com",
        ...overrides,
    };
}

// ==================== Tests ====================

describe("MercadoPagoProvider.createSubscription — payer_email (Phase 3)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockPreApprovalCreate.mockResolvedValue({
            id: PREAPPROVAL_ID,
            init_point: INIT_POINT,
            status: "pending",
            api_response: { status: 201, headers: [] },
        });
    });

    it("happy path: calls PreApproval.create with payer_email and returns init_point as approvalUrl", async () => {
        const provider = makeProvider();
        const result = await provider.createSubscription(makeParams());

        expect(mockPreApprovalCreate).toHaveBeenCalledOnce();
        expect(mockPreApprovalCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                body: expect.objectContaining({
                    payer_email: "buyer@example.com",
                }),
            })
        );
        expect(result.approvalUrl).toBe(INIT_POINT);
        expect(result.subscriptionId).toBe(PREAPPROVAL_ID);
    });

    it("does NOT send card_token_id in the PreApproval.create body", async () => {
        const provider = makeProvider();
        await provider.createSubscription(makeParams());

        expect(mockPreApprovalCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                body: expect.not.objectContaining({
                    card_token_id: expect.anything(),
                }),
            })
        );
    });

    it("does NOT send status field in the PreApproval.create body", async () => {
        const provider = makeProvider();
        await provider.createSubscription(makeParams());

        expect(mockPreApprovalCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                body: expect.not.objectContaining({
                    status: expect.anything(),
                }),
            })
        );
    });

    it("propagates init_point from mock as approvalUrl", async () => {
        mockPreApprovalCreate.mockResolvedValueOnce({
            id: "pa-id",
            init_point: "https://mp.com/checkout/abc",
            status: "pending",
            api_response: { status: 201, headers: [] },
        });

        const provider = makeProvider();
        const result = await provider.createSubscription(makeParams());

        expect(result.approvalUrl).toBe("https://mp.com/checkout/abc");
    });

    it("payer_email is sent unconditionally (not wrapped in a conditional spread)", async () => {
        const provider = makeProvider();
        await provider.createSubscription(makeParams({ payerEmail: "another@example.com" }));

        expect(mockPreApprovalCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                body: expect.objectContaining({
                    payer_email: "another@example.com",
                }),
            })
        );
    });
});

/**
 * Unit tests for MercadoPagoProvider.createSubscription — Phase 4
 * (no-plan inline auto_recurring hosted flow).
 *
 * Verifies that PreApproval.create is called with an inline `auto_recurring`
 * block (all four fields), `status: "pending"`, `back_url`, `payer_email`, and
 * `external_reference` — and WITHOUT `preapproval_plan_id` or `card_token_id`.
 * Also verifies the proration `free_trial` is inlined when `daysRemaining > 0`
 * and omitted when `0`, and that `init_point` is returned as `approvalUrl`.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { MercadoPagoProvider } from "../providers/mercadopago";

// ==================== MP SDK Mocks ====================

// Shared fn references so assertions can inspect what the SDK was called with.
const mockPreApprovalCreate = vi.fn();
const mockPreferenceCreate = vi.fn();

vi.mock("mercadopago", () => {
    // Constructible classes (not arrow functions) so `new` works correctly.
    class MockMercadoPagoConfig {
        accessToken: string;
        constructor(_config?: { accessToken?: string }) {
            this.accessToken = _config?.accessToken ?? "";
        }
    }
    class MockPreApproval {
        get = vi.fn();
        create = mockPreApprovalCreate;
        update = vi.fn();
    }
    class MockPreApprovalPlan {
        create = vi.fn();
        get = vi.fn();
    }
    class MockPayment {
        get = vi.fn();
    }
    class MockPreference {
        create = mockPreferenceCreate;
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
const BILLING_PLAN_ID = "mp-noop";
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

function makePlan(overrides?: Record<string, unknown>) {
    return {
        _id: SUBSCRIPTION_MONGO_ID,
        name: "Pro Plan",
        price: 1000,
        currency: "ARS",
        interval: "month",
        intervalCount: 1,
        meta: {},
        ...overrides,
    };
}

function makeParams(overrides?: Record<string, unknown>) {
    return {
        billingPlanId: BILLING_PLAN_ID,
        tenantId: SYSTEM_TENANT_ID,
        subscriptionId: SUBSCRIPTION_MONGO_ID,
        successUrl: "https://example.com/payments/success",
        cancelUrl: "https://example.com/payments/cancel",
        payerEmail: "buyer@example.com",
        plan: makePlan(),
        ...overrides,
    };
}

// ==================== Tests ====================

describe("MercadoPagoProvider.createSubscription — no-plan inline auto_recurring (Phase 4)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockPreApprovalCreate.mockResolvedValue({
            id: PREAPPROVAL_ID,
            init_point: INIT_POINT,
            status: "pending",
            api_response: { status: 201, headers: [] },
        });
        mockPreferenceCreate.mockResolvedValue({
            id: "pref-proration-001",
            init_point: "https://mp.com/checkout/proration",
            api_response: { status: 201, headers: [] },
        });
    });

    it("calls PreApproval.create with inline auto_recurring (all four fields), status:pending, back_url, payer_email, external_reference", async () => {
        const provider = makeProvider();
        const result = await provider.createSubscription(makeParams());

        expect(mockPreApprovalCreate).toHaveBeenCalledOnce();
        expect(mockPreApprovalCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                body: expect.objectContaining({
                    auto_recurring: expect.objectContaining({
                        frequency: 1,
                        frequency_type: "months",
                        transaction_amount: 1000,
                        currency_id: "ARS",
                    }),
                    reason: "Pro Plan",
                    status: "pending",
                    back_url: "https://example.com/payments/success",
                    payer_email: "buyer@example.com",
                    external_reference: `${SYSTEM_TENANT_ID}:${SUBSCRIPTION_MONGO_ID}`,
                }),
            })
        );
        expect(result.approvalUrl).toBe(INIT_POINT);
        expect(result.subscriptionId).toBe(PREAPPROVAL_ID);
    });

    it("passes an absent plan currency through to PreApproval.create unchanged (no early throw)", async () => {
        const provider = makeProvider();
        await provider.createSubscription(makeParams({ plan: makePlan({ currency: undefined }) }));

        expect(mockPreApprovalCreate).toHaveBeenCalledOnce();
        const body = mockPreApprovalCreate.mock.calls[0]![0].body;
        expect(body.auto_recurring).toHaveProperty("currency_id", undefined);
    });

    it("does NOT send preapproval_plan_id in the PreApproval.create body", async () => {
        const provider = makeProvider();
        await provider.createSubscription(makeParams());

        expect(mockPreApprovalCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                body: expect.not.objectContaining({
                    preapproval_plan_id: expect.anything(),
                }),
            })
        );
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

    // MP accepts only `days` and `months` as frequency_type (create-preapproval reference).
    it.each([
        ["day", 10, 10, "days"],
        ["week", 2, 14, "days"],
        ["month", 3, 3, "months"],
        ["year", 1, 12, "months"],
        ["year", 2, 24, "months"],
    ])("bills every %s × %i as %i %s", async (interval, intervalCount, frequency, frequency_type) => {
        const provider = makeProvider();
        await provider.createSubscription(
            makeParams({ plan: makePlan({ interval, intervalCount, price: 9999, currency: "ARS" }) })
        );

        expect(mockPreApprovalCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                body: expect.objectContaining({
                    auto_recurring: expect.objectContaining({ frequency, frequency_type, transaction_amount: 9999, currency_id: "ARS" }),
                }),
            })
        );
    });

    it("propagates init_point from mock as approvalUrl", async () => {
        mockPreApprovalCreate.mockResolvedValueOnce({
            id: "pa-id",
            init_point: "https://mp.com/checkout/xyz",
            status: "pending",
            api_response: { status: 201, headers: [] },
        });

        const provider = makeProvider();
        const result = await provider.createSubscription(makeParams());

        expect(result.approvalUrl).toBe("https://mp.com/checkout/xyz");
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

    describe("proration", () => {
        it("includes auto_recurring.free_trial when daysRemaining > 0", async () => {
            const provider = makeProvider();
            await provider.createSubscription(
                makeParams({
                    proration: {
                        proratedAmount: 50,
                        daysRemaining: 15,
                        totalDays: 30,
                        dailyRate: 50 / 15,
                    },
                })
            );

            expect(mockPreApprovalCreate).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: expect.objectContaining({
                        auto_recurring: expect.objectContaining({
                            free_trial: {
                                frequency: 15,
                                frequency_type: "days",
                            },
                        }),
                    }),
                })
            );
        });

        it("creates a one-off Preference for the prorated amount when daysRemaining > 0", async () => {
            const provider = makeProvider();
            const result = await provider.createSubscription(
                makeParams({
                    proration: {
                        proratedAmount: 50,
                        daysRemaining: 15,
                        totalDays: 30,
                        dailyRate: 50 / 15,
                    },
                })
            );

            expect(mockPreferenceCreate).toHaveBeenCalledOnce();
            expect(result.prorationChargeUrl).toBe("https://mp.com/checkout/proration");
        });

        it("OMITS auto_recurring.free_trial when daysRemaining === 0", async () => {
            const provider = makeProvider();
            await provider.createSubscription(
                makeParams({
                    proration: {
                        proratedAmount: 0,
                        daysRemaining: 0,
                        totalDays: 30,
                        dailyRate: 0,
                    },
                })
            );

            expect(mockPreApprovalCreate).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: expect.objectContaining({
                        auto_recurring: expect.not.objectContaining({
                            free_trial: expect.anything(),
                        }),
                    }),
                })
            );
            // No proration charge when there are no remaining days.
            expect(mockPreferenceCreate).not.toHaveBeenCalled();
        });
    });
});

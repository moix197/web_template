import { describe, it, expect, beforeEach } from "vitest";
import {
    loadPaypalFixture,
    listPaypalFixtures,
    makePlan,
    makeInvoice,
    makeTransaction,
    makeSubscription,
    seedTenantWithActivePlan,
    seedTenantWithPendingInvoice,
    __resetPaymentCounters,
} from "@moix197/payments/testing";

describe("loadPaypalFixture", () => {
    it("loads a fixture by name and returns parsed JSON", () => {
        const result = loadPaypalFixture("billing-subscription-activated");

        expect(result).toEqual(
            expect.objectContaining({
                event_type: "BILLING.SUBSCRIPTION.ACTIVATED",
            }),
        );
    });

    it("works with explicit .json extension", () => {
        const result = loadPaypalFixture("billing-subscription-activated.json");

        expect(result).toEqual(
            expect.objectContaining({
                event_type: "BILLING.SUBSCRIPTION.ACTIVATED",
            }),
        );
    });

    it("throws a clear error for a missing fixture", () => {
        expect(() => loadPaypalFixture("nonexistent-fixture")).toThrow(
            /file not found/i,
        );
    });
});

describe("listPaypalFixtures", () => {
    it("returns the list of captured fixture names", () => {
        const fixtures = listPaypalFixtures();

        expect(Array.isArray(fixtures)).toBe(true);
        // All 6 handled events must be present as fixtures
        expect(fixtures).toEqual(
            expect.arrayContaining([
                "billing-subscription-activated",
                "billing-subscription-cancelled",
                "billing-subscription-suspended",
                "payment-sale-completed",
                "payment-capture-completed",
                "payment-capture-denied",
            ]),
        );
    });

    it("does not include the .json extension in names", () => {
        const fixtures = listPaypalFixtures();

        for (const name of fixtures) {
            expect(name).not.toMatch(/\.json$/);
        }
    });
});

// =============================================
// Payment-domain factories
// =============================================

describe("makePlan", () => {
    beforeEach(() => __resetPaymentCounters());

    it("produces a valid default plan", () => {
        const plan = makePlan();

        expect(plan).toEqual(
            expect.objectContaining({
                tenantId: expect.any(String),
                seqId: 1,
                code: "plan-1",
                name: "Test Plan 1",
                price: 29.99,
                currency: "USD",
                interval: "month",
                status: "active",
                ownerType: "tenant",
                targetType: "tenant",
            }),
        );
    });

    it("accepts overrides", () => {
        const plan = makePlan({ price: 99, interval: "year" });

        expect(plan.price).toBe(99);
        expect(plan.interval).toBe("year");
    });

    it("increments seqId across calls", () => {
        const a = makePlan();
        const b = makePlan();

        expect(b.seqId).toBe(a.seqId + 1);
    });
});

describe("makeInvoice", () => {
    beforeEach(() => __resetPaymentCounters());

    it("produces a valid default invoice with PaymentStatus", () => {
        const inv = makeInvoice();

        expect(inv).toEqual(
            expect.objectContaining({
                tenantId: expect.any(String),
                seqId: 1,
                kind: "one_time",
                provider: "paypal",
                amountDue: 29.99,
                currency: "USD",
                status: "pending",
            }),
        );
    });

    it("accepts status override from PaymentStatus enum", () => {
        const inv = makeInvoice({ status: "paid" });
        expect(inv.status).toBe("paid");
    });
});

describe("makeTransaction", () => {
    it("produces a valid default transaction", () => {
        const tx = makeTransaction();

        expect(tx).toEqual(
            expect.objectContaining({
                tenantId: expect.any(String),
                transactionId: expect.any(String),
                amount: 29.99,
                currency: "USD",
                invoiceId: expect.any(String),
                provider: "paypal",
                payerCustomerId: expect.any(String),
                payerEmail: "test@example.com",
                status: "pending",
            }),
        );
    });

    it("generates unique transactionId per call", () => {
        const a = makeTransaction();
        const b = makeTransaction();
        expect(a.transactionId).not.toBe(b.transactionId);
    });
});

describe("makeSubscription", () => {
    it("produces a valid default subscription", () => {
        const sub = makeSubscription();

        expect(sub).toEqual(
            expect.objectContaining({
                tenantId: expect.any(String),
                parentModel: "Tenant",
                ownerType: "tenant",
                planId: expect.any(String),
                planName: "Test Plan",
                price: 29.99,
                currency: "USD",
                interval: "month",
                billingAccountCustomerId: expect.any(String),
                status: "active",
            }),
        );
    });

    it("accepts status override", () => {
        const sub = makeSubscription({ status: "cancelled" });
        expect(sub.status).toBe("cancelled");
    });
});

// =============================================
// Scenario builders
// =============================================

describe("seedTenantWithActivePlan", () => {
    it("wires all IDs correctly", () => {
        const { tenant, userTenant, plan, subscription } =
            seedTenantWithActivePlan();

        expect(userTenant.tenantId).toBe(tenant._id);
        expect(plan.tenantId).toBe(tenant._id);
        expect(subscription.tenantId).toBe(tenant._id);
        expect(subscription.planId).toBe(plan._id);
        expect(subscription.planName).toBe(plan.name);
        expect(subscription.status).toBe("active");
    });

    it("accepts tenant overrides", () => {
        const { tenant } = seedTenantWithActivePlan({ industry: "kiosk" });
        expect(tenant.industry).toBe("kiosk");
    });
});

describe("seedTenantWithPendingInvoice", () => {
    it("wires all IDs correctly", () => {
        const { tenant, userTenant, invoice } =
            seedTenantWithPendingInvoice();

        expect(userTenant.tenantId).toBe(tenant._id);
        expect(invoice.tenantId).toBe(tenant._id);
        expect(invoice.status).toBe("pending");
    });

    it("accepts tenant overrides", () => {
        const { tenant } = seedTenantWithPendingInvoice({
            industry: "kiosk",
        });
        expect(tenant.industry).toBe("kiosk");
    });
});

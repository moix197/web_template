import { describe, it, expect } from "vitest";
import {
    buildTargetRef,
    findLinkedSubscription,
    normalizeTenantQuery,
    parseAuditLogResponse,
    parseOverviewResponse,
    parseTenantSearchResponse,
    type InvoiceRow,
    type SubscriptionRow,
    type TenantOverview,
} from "@/lib/billingAdminData";

const TENANT = "64b0000000000000000000aa";
const SUB = "64b0000000000000000000b1";
const INV = "64b0000000000000000000c1";

const makeSub = (overrides: Partial<SubscriptionRow> = {}): SubscriptionRow => ({
    _id: SUB,
    planName: "Pro",
    status: "active",
    price: 20,
    currency: "USD",
    interval: "month",
    intervalCount: 1,
    currentPeriodStart: null,
    currentPeriodEnd: "2027-01-01T00:00:00.000Z",
    cancelAt: null,
    comp: null,
    trialEndsAt: null,
    provider: "paypal",
    providerIdState: "stored",
    providerCancelFailing: false,
    createdAt: null,
    ...overrides,
});
const makeInvoice = (overrides: Partial<InvoiceRow> = {}): InvoiceRow => ({
    _id: INV,
    seqId: 1042,
    status: "paid",
    kind: "recurring",
    amountDue: 20,
    currency: "USD",
    periodStart: null,
    periodEnd: null,
    subscriptionId: SUB,
    provider: "paypal",
    createdAt: null,
    paidAt: null,
    refundedAt: null,
    ...overrides,
});
const makeOverview = (overrides: Partial<TenantOverview> = {}): TenantOverview => ({
    tenant: { _id: TENANT, name: "Studio", slug: "studio", status: "paused", industry: "workshop", createdAt: null },
    subscriptions: [makeSub()],
    invoices: { value: [makeInvoice()], hasMore: false, limit: 20, offset: 0 },
    ...overrides,
});

describe("billingAdminData", () => {
    it("normalizeTenantQuery trims and enforces the server bounds", () => {
        expect(normalizeTenantQuery("  azul ")).toBe("azul");
        expect(normalizeTenantQuery(" a ")).toBeNull();
        expect(normalizeTenantQuery("x".repeat(101))).toBeNull();
    });

    it("parseTenantSearchResponse reads the envelope and rejects errors", () => {
        const row = { _id: TENANT, name: "Studio" };
        expect(parseTenantSearchResponse({ err: false, result: { value: [row] } })).toEqual([row]);
        expect(parseTenantSearchResponse({ err: true, message: "no" })).toBeNull();
        expect(parseTenantSearchResponse(null)).toBeNull();
    });

    it("parseOverviewResponse requires tenant, subscriptions and invoice page", () => {
        const overview = makeOverview();
        expect(parseOverviewResponse({ err: false, result: overview })).toEqual(overview);
        expect(parseOverviewResponse({ err: false, result: { tenant: overview.tenant } })).toBeNull();
        expect(parseOverviewResponse({ err: true })).toBeNull();
    });

    it("parseAuditLogResponse reads the route envelope and rejects errors", () => {
        const row = { _id: "1", action: "billing.invoice.void" };
        expect(parseAuditLogResponse({ err: false, result: { value: [row], hasMore: true } })).toEqual({
            rows: [row],
            hasMore: true,
        });
        expect(parseAuditLogResponse({ err: true, message: "no" })).toBeNull();
        expect(parseAuditLogResponse({ result: {} })).toBeNull();
    });

    it("findLinkedSubscription follows the invoice's subscriptionId", () => {
        expect(findLinkedSubscription(makeInvoice(), [makeSub()])?._id).toBe(SUB);
        expect(findLinkedSubscription(makeInvoice({ subscriptionId: null }), [makeSub()])).toBeNull();
        expect(findLinkedSubscription(null, [makeSub()])).toBeNull();
    });
});

describe("buildTargetRef", () => {
    const none = { subscriptionId: null, invoiceId: null };

    it("uses the loaded tenant status for reactivate", () => {
        expect(buildTargetRef("tenant", makeOverview(), none)).toEqual({ id: TENANT, status: "paused" });
    });

    it("pre-fills the subscription's loaded status", () => {
        const overview = makeOverview({ subscriptions: [makeSub({ status: "pending_activation" })] });
        expect(buildTargetRef("subscription", overview, { ...none, subscriptionId: SUB })).toEqual({
            id: SUB,
            status: "pending_activation",
        });
    });

    it("pre-fills the invoice status, amount and its linked subscription", () => {
        expect(buildTargetRef("invoice", makeOverview(), { ...none, invoiceId: INV })).toEqual({
            id: INV,
            status: "paid",
            amountDue: 20,
            currency: "USD",
            linkedSubscription: { id: SUB, status: "active", planName: "Pro" },
        });
    });

    it("has no linked subscription when the invoice is not linked to a loaded one", () => {
        const overview = makeOverview({ subscriptions: [] });
        expect(buildTargetRef("invoice", overview, { ...none, invoiceId: INV })?.linkedSubscription).toBeNull();
    });

    it("returns null without an overview or a selected row", () => {
        expect(buildTargetRef("tenant", null, none)).toBeNull();
        expect(buildTargetRef("subscription", makeOverview(), none)).toBeNull();
        expect(buildTargetRef("invoice", makeOverview(), { ...none, invoiceId: "64b0000000000000000000ff" })).toBeNull();
    });
});

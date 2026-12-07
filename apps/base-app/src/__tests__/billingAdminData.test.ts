import { describe, it, expect } from "vitest";
import {
    filterInvoices,
    filterSubscriptions,
    parseAuditLogResponse,
    parseTenantId,
    subscriptionsFilter,
    type InvoiceRow,
    type SubscriptionRow,
} from "@/lib/billingAdminData";

const TENANT = "64b0000000000000000000aa";

const makeSub = (overrides: Partial<SubscriptionRow> = {}): SubscriptionRow => ({
    _id: "64b0000000000000000000b1",
    parent_id: TENANT,
    planName: "Pro",
    status: "active",
    ...overrides,
});
const makeInvoice = (overrides: Partial<InvoiceRow> = {}): InvoiceRow => ({
    _id: "64b0000000000000000000c1",
    seqId: 1042,
    billToName: "Acme Inc",
    billToEmail: "billing@acme.test",
    status: "pending",
    ...overrides,
});

describe("billingAdminData", () => {
    it("parseTenantId trims and accepts only 24-hex ids", () => {
        expect(parseTenantId(`  ${TENANT} `)).toBe(TENANT);
        expect(parseTenantId("abc")).toBeNull();
        expect(parseTenantId("")).toBeNull();
    });

    it("subscriptionsFilter scopes to the tenant or lists recent rows", () => {
        expect(subscriptionsFilter(TENANT)).toEqual({ parent_id: TENANT });
        expect(subscriptionsFilter(null)).toEqual({ _limit: "100" });
    });

    it("filterSubscriptions matches plan, status and tenant id, case-insensitively", () => {
        const rows = [makeSub(), makeSub({ _id: "2", planName: "Free", status: "cancelled", parent_id: "x" })];
        expect(filterSubscriptions(rows, "PRO")).toHaveLength(1);
        expect(filterSubscriptions(rows, "cancelled")[0]._id).toBe("2");
        expect(filterSubscriptions(rows, "")).toHaveLength(2);
    });

    it("filterInvoices matches number, customer and email", () => {
        const rows = [makeInvoice(), makeInvoice({ _id: "2", seqId: 7, billToName: "Other", billToEmail: "o@x.test" })];
        expect(filterInvoices(rows, "1042")).toHaveLength(1);
        expect(filterInvoices(rows, "acme")[0]._id).toBe(rows[0]._id);
        expect(filterInvoices(rows, "o@x")[0]._id).toBe("2");
    });

    it("parseAuditLogResponse reads the route envelope and rejects errors", () => {
        const row = { _id: "1", action: "billing.invoice.void" };
        expect(parseAuditLogResponse({ err: false, result: { value: [row], hasMore: true } })).toEqual({
            rows: [row],
            hasMore: true,
        });
        expect(parseAuditLogResponse({ err: true, message: "no" })).toBeNull();
        expect(parseAuditLogResponse(null)).toBeNull();
        expect(parseAuditLogResponse({ result: {} })).toBeNull();
    });
});

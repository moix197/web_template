// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

const TENANT = "64b0000000000000000000aa";
const OTHER_TENANT = "64b0000000000000000000bb";
const mocks = vi.hoisted(() => ({
    postCall: vi.fn(),
    getCall: vi.fn(),
    showNotification: vi.fn(),
}));

vi.mock("@moix197/base-ui", () => ({ postCall: mocks.postCall, getCall: mocks.getCall }));
vi.mock("@moix197/notifications", () => ({
    useNotificationActions: () => ({ showNotification: mocks.showNotification }),
}));

import { useBillingAdmin, useTenantSearch } from "@/hooks/useBillingAdmin";

const makeOverview = (tenantId = TENANT) => ({
    tenant: { _id: tenantId, tenantId, name: "Studio", slug: "studio", status: "paused", industry: "weddings", createdAt: null },
    subscriptions: [],
    invoices: { value: [], hasMore: true, limit: 20, offset: 0 },
});

function routeResponses(overrides: Record<string, unknown> = {}) {
    const responses: Record<string, unknown> = {
        "/api/admin/billing/tenant-overview": { err: false, result: makeOverview() },
        "/api/admin/billing/audit-log": { err: false, result: { value: [{ _id: "1", action: "billing.invoice.void" }], hasMore: true } },
        "/api/admin/billing/tenants": { err: false, result: { value: [{ _id: TENANT, name: "Studio" }] } },
        ...overrides,
    };
    mocks.getCall.mockImplementation(async (url: string) => responses[url]);
}

const callsTo = (url: string) => mocks.getCall.mock.calls.filter((c) => c[0] === url).map((c) => c[1]);

beforeEach(() => {
    Object.values(mocks).forEach((m) => m.mockReset());
    routeResponses();
});

describe("useBillingAdmin", () => {
    it("loads the tenant overview (first invoice page) and its audit trail", async () => {
        const { result } = renderHook(() => useBillingAdmin(TENANT));
        await waitFor(() => expect(result.current.overview).not.toBeNull());
        await waitFor(() => expect(result.current.auditRows).toHaveLength(1));
        expect(result.current.overview?.tenant.status).toBe("paused");
        expect(result.current.auditHasMore).toBe(true);
        expect(callsTo("/api/admin/billing/tenant-overview")).toEqual([{ tenantId: TENANT, _limit: "20", _offset: "0" }]);
        expect(callsTo("/api/admin/billing/audit-log")).toEqual([{ targetTenantId: TENANT, _limit: "25" }]);
    });

    it("does not call any route without a tenant", () => {
        const { result } = renderHook(() => useBillingAdmin(null));
        expect(mocks.getCall).not.toHaveBeenCalled();
        expect(result.current.overviewLoading).toBe(false);
        expect(result.current.overviewError).toBe(false);
    });

    it("flags overview and audit errors", async () => {
        routeResponses({
            "/api/admin/billing/tenant-overview": { err: true, message: "nope" },
            "/api/admin/billing/audit-log": { err: true, message: "nope" },
        });
        const { result } = renderHook(() => useBillingAdmin(TENANT));
        await waitFor(() => expect(result.current.overviewLoading).toBe(false));
        await waitFor(() => expect(result.current.auditLoading).toBe(false));
        expect(result.current.overviewError).toBe(true);
        expect(result.current.auditError).toBe(true);
        expect(result.current.overview).toBeNull();
    });

    it("pages invoices and resets the page when the tenant changes", async () => {
        const { result, rerender } = renderHook(({ id }) => useBillingAdmin(id), { initialProps: { id: TENANT } });
        await waitFor(() => expect(result.current.overview).not.toBeNull());
        act(() => result.current.setInvoiceOffset(20));
        await waitFor(() =>
            expect(callsTo("/api/admin/billing/tenant-overview")).toContainEqual({ tenantId: TENANT, _limit: "20", _offset: "20" }),
        );
        expect(result.current.invoiceOffset).toBe(20);
        rerender({ id: OTHER_TENANT });
        expect(result.current.invoiceOffset).toBe(0);
        await waitFor(() =>
            expect(callsTo("/api/admin/billing/tenant-overview")).toContainEqual({ tenantId: OTHER_TENANT, _limit: "20", _offset: "0" }),
        );
    });

    it("posts the action, notifies success and reloads overview + audit", async () => {
        mocks.postCall.mockResolvedValue({
            err: false,
            message: "Billing action applied.",
            result: { applied: true, status: "void", auditLogIds: ["a"] },
        });
        const { result } = renderHook(() => useBillingAdmin(TENANT));
        await waitFor(() => expect(result.current.overview).not.toBeNull());
        let applied = false;
        await act(async () => {
            applied = await result.current.runAction("void-invoice", { invoiceId: "i" });
        });
        expect(applied).toBe(true);
        expect(mocks.postCall).toHaveBeenCalledWith("/api/admin/billing/actions/void-invoice", { invoiceId: "i" });
        expect(mocks.showNotification).toHaveBeenCalledWith({ err: false, message: "Billing action applied." });
        await waitFor(() => expect(callsTo("/api/admin/billing/tenant-overview")).toHaveLength(2));
        expect(callsTo("/api/admin/billing/audit-log")).toHaveLength(2);
    });

    it("reports a stale (not applied) result as an error notification", async () => {
        mocks.postCall.mockResolvedValue({ err: false, result: { applied: false, status: "paid", auditLogIds: [] } });
        const { result } = renderHook(() => useBillingAdmin(TENANT));
        let applied = true;
        await act(async () => {
            applied = await result.current.runAction("void-invoice", {});
        });
        expect(applied).toBe(false);
        expect(mocks.showNotification).toHaveBeenCalledWith(
            expect.objectContaining({ err: true, message: expect.stringContaining("paid") }),
        );
    });

    it("surfaces a server error message", async () => {
        mocks.postCall.mockResolvedValue({ err: true, message: "Only a system owner can run billing actions." });
        const { result } = renderHook(() => useBillingAdmin(TENANT));
        let applied = true;
        await act(async () => {
            applied = await result.current.runAction("cancel-subscription", {});
        });
        expect(applied).toBe(false);
        expect(mocks.showNotification).toHaveBeenCalledWith({
            err: true,
            message: "Only a system owner can run billing actions.",
        });
    });
});

describe("useTenantSearch", () => {
    it("stays idle without a query", () => {
        const { result } = renderHook(() => useTenantSearch(null));
        expect(mocks.getCall).not.toHaveBeenCalled();
        expect(result.current).toEqual({ tenants: null, loading: false, error: false });
    });

    it("searches the operator tenant route", async () => {
        const { result } = renderHook(() => useTenantSearch("studio"));
        await waitFor(() => expect(result.current.tenants).toHaveLength(1));
        expect(callsTo("/api/admin/billing/tenants")).toEqual([{ q: "studio" }]);
        expect(result.current.error).toBe(false);
    });

    it("flags a search error", async () => {
        routeResponses({ "/api/admin/billing/tenants": { err: true, message: "nope" } });
        const { result } = renderHook(() => useTenantSearch("studio"));
        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.error).toBe(true);
    });
});

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

const TENANT = "64b0000000000000000000aa";
const mocks = vi.hoisted(() => ({
    postCall: vi.fn(),
    getCall: vi.fn(),
    showNotification: vi.fn(),
    clearCategoryCache: vi.fn(),
    useDashboardData: vi.fn(),
}));

vi.mock("@moix197/base-ui", () => ({ postCall: mocks.postCall, getCall: mocks.getCall }));
vi.mock("@moix197/notifications", () => ({
    useNotificationActions: () => ({ showNotification: mocks.showNotification }),
}));
vi.mock("@moix197/dashboard", async () => {
    const React = await import("react");
    return {
        DashboardDataContext: React.createContext({ clearCategoryCache: mocks.clearCategoryCache }),
        useDashboardData: mocks.useDashboardData,
    };
});

import { useBillingAdmin } from "@/hooks/useBillingAdmin";

describe("useBillingAdmin", () => {
    beforeEach(() => {
        Object.values(mocks).forEach((m) => m.mockReset());
        mocks.getCall.mockResolvedValue({ err: false, result: { value: [], hasMore: false } });
    });

    it("scopes the subscriptions read to the tenant and loads its audit trail", async () => {
        mocks.getCall.mockResolvedValue({
            err: false,
            result: { value: [{ _id: "1", action: "billing.invoice.void" }], hasMore: true },
        });
        const { result } = renderHook(() => useBillingAdmin(TENANT));
        await waitFor(() => expect(result.current.auditRows).toHaveLength(1));
        expect(result.current.auditHasMore).toBe(true);
        expect(mocks.getCall).toHaveBeenCalledWith("/api/admin/billing/audit-log", {
            targetTenantId: TENANT,
            _limit: "25",
        });
        expect(mocks.useDashboardData).toHaveBeenCalledWith(
            "subscriptions",
            expect.any(Function),
            false,
            null,
            { parent_id: TENANT },
        );
    });

    it("does not call the audit route without a tenant", () => {
        renderHook(() => useBillingAdmin(null));
        expect(mocks.getCall).not.toHaveBeenCalled();
    });

    it("flags an audit-log error", async () => {
        mocks.getCall.mockResolvedValue({ err: true, message: "nope" });
        const { result } = renderHook(() => useBillingAdmin(TENANT));
        await waitFor(() => expect(result.current.auditLoading).toBe(false));
        expect(result.current.auditError).toBe(true);
    });

    it("posts the action, notifies success and refreshes caches", async () => {
        mocks.postCall.mockResolvedValue({
            err: false,
            message: "Billing action applied.",
            result: { applied: true, status: "void", auditLogIds: ["a"] },
        });
        const { result } = renderHook(() => useBillingAdmin(TENANT));
        let applied = false;
        await act(async () => {
            applied = await result.current.runAction("void-invoice", { invoiceId: "i" });
        });
        expect(applied).toBe(true);
        expect(mocks.postCall).toHaveBeenCalledWith("/api/admin/billing/actions/void-invoice", { invoiceId: "i" });
        expect(mocks.showNotification).toHaveBeenCalledWith({ err: false, message: "Billing action applied." });
        expect(mocks.clearCategoryCache).toHaveBeenCalledWith("invoices");
        expect(mocks.clearCategoryCache).toHaveBeenCalledWith("subscriptions");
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

import { describe, it, expect, vi, beforeEach } from "vitest";

// The billing page layout must render children only when the same operator
// check the API routes use passes; any failure is a 404 and children are not
// rendered.
const guard = vi.hoisted(() => ({ requireBillingOperator: vi.fn() }));
const nav = vi.hoisted(() => ({
    notFound: vi.fn(() => {
        throw new Error("NEXT_NOT_FOUND");
    }),
}));

const setup = vi.hoisted(() => ({ setupAuth: vi.fn() }));

vi.mock("@/lib/billingAdmin", () => guard);
vi.mock("@/config/setupAuth", () => setup);
vi.mock("next/navigation", () => nav);
vi.mock("next/headers", () => ({ headers: async () => new Headers({ cookie: "authjs.session-token=abc" }) }));

import BillingAdminLayout from "../app/dashboard/[tenantSlug]/billing-admin/layout";

describe("billing-admin layout guard", () => {
    beforeEach(() => {
        guard.requireBillingOperator.mockReset();
        setup.setupAuth.mockClear();
        nav.notFound.mockClear();
    });

    it("returns the children for the system owner and forwards the request cookies", async () => {
        guard.requireBillingOperator.mockResolvedValue({ userId: "u" });
        const children = "page";
        const result = await BillingAdminLayout({ children });
        expect(result).toBe(children);
        const req = guard.requireBillingOperator.mock.calls[0]![0] as Request;
        expect(req.headers.get("cookie")).toBe("authjs.session-token=abc");
        expect(nav.notFound).not.toHaveBeenCalled();
    });

    it("sets the auth config up before the check (no API route did it for the page)", async () => {
        guard.requireBillingOperator.mockImplementation(async () => {
            expect(setup.setupAuth).toHaveBeenCalled();
            return { userId: "u" };
        });
        await expect(BillingAdminLayout({ children: "page" })).resolves.toBe("page");
    });

    it("404s and renders nothing when the operator check throws", async () => {
        guard.requireBillingOperator.mockRejectedValue(new Error("Only a system owner can run billing actions."));
        await expect(BillingAdminLayout({ children: "page" })).rejects.toThrow("NEXT_NOT_FOUND");
        expect(nav.notFound).toHaveBeenCalledTimes(1);
    });
});

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import React from "react";

const nav = vi.hoisted(() => ({
    params: {} as Record<string, string>,
    pathname: "/dashboard",
    replace: vi.fn(),
}));
const getCall = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => ({ value: { user: { id: "u1" } } as unknown }));

vi.mock("next/navigation", () => ({
    useParams: () => nav.params,
    useRouter: () => ({ replace: nav.replace }),
    usePathname: () => nav.pathname,
}));
vi.mock("@moix197/base-ui", () => ({ getCall }));
vi.mock("@moix197/auth", async () => {
    const { createContext } = await import("react");
    return { UserSessionDataContext: createContext({ session: null }) };
});
vi.mock("@moix197/notifications", () => ({
    NotificationContainer: ({ children }: { children: React.ReactNode }) =>
        React.createElement(React.Fragment, null, children),
}));
vi.mock("@moix197/dashboard", () => ({ DashboardDataContainer: () => null }));
vi.mock("@moix197/workspaces", () => ({
    TenantDataContainer: ({
        activeTenantSlug,
        configState,
    }: {
        activeTenantSlug: string;
        configState: { status: string };
    }) =>
        React.createElement(
            "div",
            { "data-testid": "probe" },
            `${activeTenantSlug}|${configState.status}`,
        ),
}));

import { UserSessionDataContext } from "@moix197/auth";
import { DashboardContext } from "@/DashboardContext";

function mount() {
    return render(
        React.createElement(
            UserSessionDataContext.Provider,
            { value: { session: session.value } as never },
            React.createElement(DashboardContext, null, React.createElement("span")),
        ),
    );
}

const probe = () => screen.getByTestId("probe").textContent;

function mockApi(tenants: Array<{ slug: string }>) {
    getCall.mockImplementation(async (url: string) =>
        url === "/api/getData"
            ? { result: { value: tenants } }
            : { value: { configs: {} } },
    );
}

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    nav.params = {};
    nav.pathname = "/dashboard";
    session.value = { user: { id: "u1" } };
});

describe("DashboardContext tenant resolution", () => {
    it("global routes render immediately without fetching tenants", () => {
        nav.pathname = "/dashboard/acceptinvite";
        mount();
        expect(probe()).toBe("|success");
        expect(getCall).not.toHaveBeenCalled();
    });

    it("does nothing until the session is ready", () => {
        session.value = null;
        mount();
        expect(probe()).toBe("|loading");
        expect(getCall).not.toHaveBeenCalled();
    });

    it("shows loading while resolving, then resolves a valid URL slug and loads configs", async () => {
        nav.params = { tenantSlug: "acme" };
        nav.pathname = "/dashboard/acme";
        mockApi([{ slug: "acme" }, { slug: "other" }]);
        mount();

        expect(probe()).toBe("acme|loading");
        await waitFor(() => expect(getCall).toHaveBeenCalledWith(
            "/api/getFilteredConfigs",
            { tenantSlug: "acme" },
        ));
        await waitFor(() => expect(probe()).toBe("acme|success"));
        expect(nav.replace).not.toHaveBeenCalled();
    });

    it("redirects a new user (no tenants) off a tenant URL", async () => {
        nav.params = { tenantSlug: "ghost" };
        nav.pathname = "/dashboard/ghost";
        mockApi([]);
        mount();

        await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/dashboard"));
        await waitFor(() => expect(probe()).toBe("|success"));
    });

    it("redirects to the first tenant when no slug is given", async () => {
        mockApi([{ slug: "first" }]);
        mount();

        await waitFor(() =>
            expect(nav.replace).toHaveBeenCalledWith("/dashboard/first"),
        );
    });

    it("shows the error state when the workspaces request fails", async () => {
        getCall.mockResolvedValue({ err: true, message: "boom" });
        mount();

        await waitFor(() => expect(probe()).toBe("|error"));
        expect(nav.replace).not.toHaveBeenCalled();
    });
});

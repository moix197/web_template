// @vitest-environment jsdom
/** A workspace that does not open must leave a way out: another workspace, or signing out. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";

const state = vi.hoisted(() => ({ tenants: [] as { _id: string; name: string; slug: string }[] }));
const push = vi.hoisted(() => vi.fn());
const authSignOut = vi.hoisted(() => vi.fn(async () => undefined));
const passThrough = vi.hoisted(() => ({ children }: { children?: React.ReactNode }) => children);

vi.mock("next/navigation", () => ({ useRouter: () => ({ push, prefetch: vi.fn() }), useParams: () => ({ tenantSlug: "old-shop" }) }));
vi.mock("@moix197/auth", () => ({
    AuthProvider: passThrough,
    SessionInvalidationListener: () => null,
    UserSessionDataContainer: passThrough,
    useUserSessionData: () => ({ session: { user: { id: "u1" } } }),
    authSignOut,
}));
vi.mock("@moix197/workspaces", () => ({
    useTenantData: () => ({ activeTenant: state.tenants[0], configState: { status: "error", message: "This industry is not available." } }),
}));
vi.mock("@moix197/base-ui", () => ({
    Alert: passThrough,
    AlertTitle: passThrough,
    AlertDescription: passThrough,
    SolidButton: ({ children, onClick }: { children?: React.ReactNode; onClick?: () => void }) => <button onClick={onClick}>{children}</button>,
}));
vi.mock("@moix197/notifications", () => ({ Notification: () => null }));
vi.mock("@/components/ThemeSyncer", () => ({ ThemeSyncer: () => null }));
vi.mock("@/components/BrandingSyncer", () => ({ BrandingSyncer: () => null }));
vi.mock("@moix197/dashboard", async () => {
    const { createContext } = await import("react");
    return {
        DashboardDataContext: createContext({ config: {}, getCachedData: () => null }),
        DashboardSeedContext: createContext(null),
        useDashboardData: vi.fn(),
        useCategoryStatus: () => ({ phase: "error", error: "no permission" }),
    };
});
vi.mock("@/DashboardContext", () => ({
    DashboardContext: passThrough,
    useDashboardRoot: () => ({ availableTenants: state.tenants, branding: { appName: "App" } }),
}));
vi.mock("@/components/DashboardLocaleBridge", () => ({ DashboardLocaleBridge: () => null }));

import { DashboardShell } from "@/components/dashboard/DashboardShell";
import { getUserLastTenantSlug } from "@moix197/helpers";

const broken = { _id: "t1", name: "Old shop", slug: "old-shop" };
const open = () => render(<DashboardShell seed={null}>page</DashboardShell>);

describe("a workspace that does not open", () => {
    beforeEach(() => {
        cleanup();
        vi.clearAllMocks();
        state.tenants = [broken, { _id: "t2", name: "Main shop", slug: "main-shop" }];
    });

    it("says why and opens another workspace, remembered for the next visit", () => {
        open();
        expect(screen.getByText("This industry is not available.")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Old shop" })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Main shop" }));
        expect(push).toHaveBeenCalledWith("/dashboard/main-shop");
        expect(getUserLastTenantSlug("u1")).toBe("main-shop");
    });

    it("signs out", async () => {
        open();
        fireEvent.click(screen.getByRole("button", { name: "Log out" }));
        await waitFor(() => expect(authSignOut).toHaveBeenCalledTimes(1));
        expect(push).not.toHaveBeenCalled();
    });

    it("offers only signing out when there is no other workspace", () => {
        state.tenants = [broken];
        open();
        expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Log out"]);
    });
});

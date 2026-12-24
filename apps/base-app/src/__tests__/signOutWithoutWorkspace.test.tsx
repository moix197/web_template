// @vitest-environment jsdom
/** Somebody signed in without a workspace (or with an invitation for another address) can sign out, on every page outside a workspace. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const route = vi.hoisted(() => ({ params: {} as Record<string, string> }));
const authSignOut = vi.hoisted(() => vi.fn(async () => undefined));
const passThrough = vi.hoisted(() => ({ children }: { children?: React.ReactNode }) => children);

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
    useParams: () => route.params,
    usePathname: () => "/dashboard",
    useSearchParams: () => new URLSearchParams("token=t&tenantId=1"),
}));
vi.mock("@moix197/auth", () => ({
    AuthProvider: passThrough,
    SessionInvalidationListener: () => null,
    UserSessionDataContainer: passThrough,
    useUserSessionData: () => ({ session: { user: { id: "u1", name: "Ann", email: "ann@example.com" } } }),
    authSignOut,
}));
vi.mock("@moix197/workspaces", () => ({ useTenantData: () => ({ activeTenant: null, configState: { status: "success", isNewUser: true } }) }));
vi.mock("@moix197/dashboard", async () => {
    const { createContext, useEffect } = await import("react");
    return {
        DashboardDataContext: createContext({ config: {}, getCachedData: () => null }),
        DashboardSeedContext: createContext(null),
        useDashboardData: (_category: string, set: (rows: unknown[]) => void) => useEffect(() => set([]), [set]),
        useCategoryStatus: () => ({ phase: "idle" }),
    };
});
vi.mock("@/DashboardContext", () => ({
    DashboardContext: passThrough,
    useDashboardRoot: () => ({ availableTenants: [], branding: { appName: "App" } }),
}));
vi.mock("@/components/ThemeSyncer", () => ({ ThemeSyncer: () => null }));
vi.mock("@/components/BrandingSyncer", () => ({ BrandingSyncer: () => null }));
vi.mock("@/components/DashboardLocaleBridge", () => ({ DashboardLocaleBridge: () => null }));
vi.mock("@/utils/getClientSocket", () => ({ getClientSocket: () => null }));

import { NotificationContainer } from "@moix197/notifications";
import { DashboardShell } from "@/components/dashboard/DashboardShell";
import DashboardPage from "@/app/dashboard/page";
import AcceptInvitePage from "@/app/dashboard/acceptinvite/page";

const inShell = (page: React.ReactNode) => render(<NotificationContainer><DashboardShell seed={null}>{page}</DashboardShell></NotificationContainer>);

beforeEach(() => {
    route.params = {};
    authSignOut.mockClear();
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe("signing out without a workspace", () => {
    it.each([["the welcome", <DashboardPage key="p" />], ["an invitation", <AcceptInvitePage key="p" />]])("%s offers it in the dialog that covers the page", async (_name, page) => {
        render(<NotificationContainer>{page}</NotificationContainer>);
        fireEvent.click(await screen.findByRole("button", { name: "Log out" }));
        await waitFor(() => expect(authSignOut).toHaveBeenCalledTimes(1));
    });

    it("a page outside a workspace has the user menu", async () => {
        inShell("a form");
        expect(await screen.findByRole("button", { name: "User menu for Ann" })).toBeTruthy();
    });

    it("a page of a workspace brings its own, so there is no second one", async () => {
        route.params = { tenantSlug: "acme" };
        inShell("a page");
        expect(await screen.findByText("a page")).toBeTruthy();
        expect(screen.queryByRole("button", { name: /^User menu/ })).toBeNull();
    });
});

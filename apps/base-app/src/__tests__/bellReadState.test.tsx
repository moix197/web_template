// @vitest-environment jsdom
/** The bell after "mark read": right at once, with and without live updates, and right again when the save fails. */
import React, { useContext } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }), useParams: () => ({ tenantSlug: "acme" }), usePathname: () => "/dashboard/acme" }));
vi.mock("@moix197/auth", () => ({ useUserSessionData: () => ({ session: { user: { id: "u1", name: "Ann" } } }), authSignOut: vi.fn() }));
vi.mock("@moix197/workspaces", () => ({ useTenantData: () => ({ activeTenant: { _id: "t1", slug: "acme", status: "active" } }) }));
vi.mock("@moix197/forms", () => ({ AutoSaveStatusProvider: ({ children }: { children?: React.ReactNode }) => children }));
vi.mock("@/components/PwaInstallBanner", () => ({ PwaInstallBanner: () => null }));
vi.mock("@/components/WorkspaceLoadErrorAlert", () => ({ WorkspaceLoadErrorAlert: () => null }));

import { SidebarProvider } from "@moix197/base-ui";
import { DashboardDataContainer, DashboardDataContext } from "@moix197/dashboard";
import { NotificationContainer } from "@moix197/notifications";
import TenantLayout from "@/app/dashboard/[tenantSlug]/layout";

const makeRow = (_id: string) => ({
    _id, tenantId: "t1", title: `Title ${_id}`, message: "Text", type: "info", priority: "normal", read: false, createdAt: new Date().toISOString(),
});
const CONFIG = { categories: ["notifications", "userTenants"].map((name) => ({ name, config: {} })) };

/** What the server holds, and how it answers. `savesFirst`: rows of a bulk save stored before it fails. */
const server = { rows: [makeRow("a"), makeRow("b")], saves: true, reads: true, savesFirst: 0, gate: Promise.resolve() };
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

async function save(body: { id?: string; ids?: string[] }) {
    await server.gate;
    const ids = body.ids ?? [body.id];
    const stored = server.saves ? ids : ids.slice(0, server.savesFirst);
    server.rows = server.rows.map((row) => (stored.includes(row._id) ? { ...row, read: true } : row));
    return server.saves ? answer(200, { result: {} }) : answer(500, { err: true, message: "no" });
}

const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (/update/i.test(url)) return save(JSON.parse(String(init?.body)));
    if (!server.reads) return answer(500, { err: true, message: "no" });
    return answer(200, { result: { value: `${url}${String(init?.body)}`.includes("userTenants") ? [{ _id: "m1" }] : server.rows } });
});

const seen = vi.fn<(context: React.ContextType<typeof DashboardDataContext>) => void>();
function Probe() {
    seen(useContext(DashboardDataContext));
    return null;
}
const dashboard = () => seen.mock.lastCall![0];

const bell = () => screen.getByLabelText(/^Notifications( \(|$)/, { selector: "button" }).getAttribute("aria-label");
const row = (id: string) => screen.getByRole("button", { name: new RegExp(`Title ${id}`) });
const isUnread = (id: string) => /^Unread/i.test(row(id).getAttribute("aria-label") ?? "");
const cachedUnread = () => (dashboard().getCachedData("notifications") ?? []).filter((item) => !item.read).length;

async function openBell() {
    render(
        <NotificationContainer>
            <DashboardDataContainer config={CONFIG} scopeKey="acme" activeTenantId="t1" userId="u1">
                <SidebarProvider>
                    <TenantLayout><Probe /></TenantLayout>
                </SidebarProvider>
            </DashboardDataContainer>
        </NotificationContainer>,
    );
    await waitFor(() => expect(bell()).toBe("Notifications (2 unread)"));
    fireEvent.click(screen.getByLabelText("Notifications (2 unread)"));
    await waitFor(() => expect(row("a")).toBeTruthy());
}
const markOne = () => fireEvent.click(row("a"));
const markAll = () => fireEvent.click(screen.getByRole("button", { name: /Mark all read/ }));

/** Holds the answer of the save until the returned function is called. */
function holdSave() {
    let release = () => {};
    server.gate = new Promise((resolve) => { release = resolve; });
    return () => act(async () => release());
}

beforeEach(() => {
    Object.assign(server, { rows: [makeRow("a"), makeRow("b")], saves: true, reads: true, savesFirst: 0, gate: Promise.resolve() });
    fetchMock.mockClear();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("the bell after marking as read, without the live-updates server", () => {
    it("shows one as read before the save is answered, and keeps it", async () => {
        await openBell();
        const release = holdSave();
        markOne();
        await waitFor(() => expect(bell()).toBe("Notifications (1 unread)"));
        expect([isUnread("a"), isUnread("b")]).toEqual([false, true]);
        await release();
        expect(bell()).toBe("Notifications (1 unread)");
        expect(cachedUnread()).toBe(1);
    });

    it("shows all as read before the save is answered, and keeps it", async () => {
        await openBell();
        const release = holdSave();
        markAll();
        await waitFor(() => expect(bell()).toBe("Notifications"));
        expect([isUnread("a"), isUnread("b")]).toEqual([false, false]);
        await release();
        expect(bell()).toBe("Notifications");
        expect(cachedUnread()).toBe(0);
    });

    it.each([["one", markOne, 1], ["all", markAll, 0]])("puts the count back when saving %s fails", async (_what, mark, meanwhile) => {
        await openBell();
        server.saves = false;
        const release = holdSave();
        mark();
        await waitFor(() => expect(bell()).toBe(meanwhile ? `Notifications (${meanwhile} unread)` : "Notifications"));
        await release();
        await waitFor(() => expect(bell()).toBe("Notifications (2 unread)"));
        expect([isUnread("a"), isUnread("b")]).toEqual([true, true]);
    });

    it("asks the server what was saved when marking all stops halfway", async () => {
        await openBell();
        Object.assign(server, { saves: false, savesFirst: 1 });
        markAll();
        await waitFor(() => expect(bell()).toBe("Notifications (1 unread)"));
        expect([isUnread("a"), isUnread("b")]).toEqual([false, true]);
    });

    it.each([["one", markOne], ["all", markAll]])("puts the count back also when the server cannot be read after %s failed", async (_what, mark) => {
        await openBell();
        Object.assign(server, { saves: false, reads: false });
        const reads = fetchMock.mock.calls.length;
        mark();
        // The save and the question after it
        await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(reads + 1));
        await waitFor(() => expect(bell()).toBe("Notifications (2 unread)"));
    });
});

describe("with the live-updates server", () => {
    it("the event of the save reads the list again and the count stays right", async () => {
        await openBell();
        markOne();
        await waitFor(() => expect(server.rows[0]!.read).toBe(true));
        // What RealtimeDashboardBridge does on "category:itemChanged"
        act(() => dashboard().clearCategoryCache("notifications"));
        await waitFor(() => expect(cachedUnread()).toBe(1));
        expect(bell()).toBe("Notifications (1 unread)");
    });
});

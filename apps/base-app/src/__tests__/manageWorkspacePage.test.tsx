// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, waitFor } from "@testing-library/react";
import React from "react";

type TabProps = {
    mainRelatedData: Record<string, unknown>;
    regularTabData: Record<string, unknown>;
    isLoadingMainRelated: boolean;
    isLoadingRegularTab: boolean;
    onTabChange: (tab: string) => void;
    updateCb: (options: {
        data: Record<string, unknown>;
        category: string;
        itemId: unknown;
    }) => Promise<unknown>;
};
const tabs = vi.hoisted(() => ({ last: null as TabProps | null }));

// @moix197/base-dashboard and @moix197/dashboard resolve to the same package.
const dashboardMock = vi.hoisted(() => async () => {
    const { createContext, useEffect } = await import("react");
    const { toAutoSaveResult } = await import("@moix197/dashboard/src/utils/apiResponse");
    return {
        toAutoSaveResult,
        DashboardDataContext: createContext<unknown>(null),
        useDashboardData: (
            category: string,
            setter: (v: unknown) => void,
        ) => {
            useEffect(() => {
                if (category === "tenants") setter({ _id: "t1" });
            }, [category, setter]);
        },
        MainWithTabs: (props: TabProps) => {
            tabs.last = props;
            return null;
        },
    };
});
vi.mock("@moix197/base-dashboard", dashboardMock);
vi.mock("@moix197/dashboard", dashboardMock);
vi.mock("@moix197/base-ui", () => ({
    postCall: vi.fn(async () => ({ err: false })),
    TitleXl: ({ children }: { children: React.ReactNode }) =>
        React.createElement("h1", null, children),
}));
vi.mock("@moix197/notifications", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/notifications")>()),
    useNotificationActions: () => ({ showNotification: vi.fn() }),
}));
vi.mock("@moix197/workspaces", () => ({
    useTenantData: () => ({ activeTenant: { _id: "t1" } }),
}));
vi.mock("next/navigation", () => ({
    useParams: () => ({ tenantSlug: "acme" }),
}));
vi.mock("@paypal/react-paypal-js", () => ({
    PayPalScriptProvider: ({ children }: { children: React.ReactNode }) =>
        React.createElement(React.Fragment, null, children),
}));
vi.mock("@moix197/i18n", () => ({
    useLocale: () => ({ locale: "en" }),
    uiStrings: { nav: { manageYourWorkspace: { en: "Manage" } } },
}));

import { DashboardDataContext } from "@moix197/base-dashboard";
import { postCall } from "@moix197/base-ui";
import OptionsPage from "@/app/dashboard/[tenantSlug]/manage/page";

type Deferred = { resolve: (v: unknown) => void };
const pending: Deferred[] = [];
const getAllItems = vi.fn(
    () =>
        new Promise((resolve) => {
            pending.push({ resolve });
        }),
);

const config = {
    tenants: {
        forms: {
            update: {
                related: [
                    { name: "contacts", relatedValue: "tenantId", showAtMain: true },
                    { name: "invoices", relatedValue: "tenantId" },
                    { name: "payments", relatedValue: "tenantId" },
                ],
            },
        },
    },
};

function tree(cacheVersion: number) {
    return React.createElement(
        DashboardDataContext.Provider,
        { value: { config, getAllItems, cacheVersion } as never },
        React.createElement(OptionsPage),
    );
}

const tab = () => tabs.last!;

beforeEach(() => {
    vi.clearAllMocks();
    pending.length = 0;
    tabs.last = null;
});

describe("manage workspace page related data", () => {
    it("keeps the newest main related data when an older fetch finishes last", async () => {
        const { rerender } = render(tree(1));
        await waitFor(() => expect(pending.length).toBe(1));

        // A cache bump starts an overlapping fetch.
        rerender(tree(2));
        await waitFor(() => expect(pending.length).toBe(2));

        // The older fetch finishing first must not clear the loading flag.
        await act(async () => pending[0]!.resolve({ data: ["old"] }));
        expect(tab().isLoadingMainRelated).toBe(true);
        expect(tab().mainRelatedData).toEqual({});

        await act(async () => pending[1]!.resolve({ data: ["new"] }));
        expect(tab().isLoadingMainRelated).toBe(false);
        expect(tab().mainRelatedData).toEqual({ contacts: ["new"] });
    });

    it("ignores an older main related fetch that finishes after a newer one", async () => {
        const { rerender } = render(tree(1));
        await waitFor(() => expect(pending.length).toBe(1));
        rerender(tree(2));
        await waitFor(() => expect(pending.length).toBe(2));

        await act(async () => pending[1]!.resolve({ data: ["new"] }));
        await act(async () => pending[0]!.resolve({ data: ["old"] }));

        expect(tab().mainRelatedData).toEqual({ contacts: ["new"] });
        expect(tab().isLoadingMainRelated).toBe(false);
    });

    it("keeps the rows on the screen when reading them again fails", async () => {
        const { rerender } = render(tree(1));
        await waitFor(() => expect(pending.length).toBe(1));
        await act(async () => pending[0]!.resolve({ data: ["main"] }));
        act(() => tab().onTabChange("invoices"));
        await waitFor(() => expect(pending.length).toBe(2));
        await act(async () => pending[1]!.resolve({ data: ["inv"] }));

        rerender(tree(2));
        await waitFor(() => expect(pending.length).toBe(3));
        await act(async () => pending[2]!.resolve(undefined));
        expect(tab().regularTabData).toMatchObject({ invoices: ["inv"] });

        act(() => tab().onTabChange("general"));
        await waitFor(() => expect(pending.length).toBe(4));
        await act(async () => pending[3]!.resolve(undefined));
        expect(tab().mainRelatedData).toEqual({ contacts: ["main"] });
    });

    it("does not let a previous tab's fetch clear the current tab's loading flag", async () => {
        render(tree(1));
        await waitFor(() => expect(pending.length).toBe(1));
        await act(async () => pending[0]!.resolve({ data: [] }));

        act(() => tab().onTabChange("invoices"));
        await waitFor(() => expect(pending.length).toBe(2));
        act(() => tab().onTabChange("payments"));
        await waitFor(() => expect(pending.length).toBe(3));

        await act(async () => pending[1]!.resolve({ data: ["inv"] }));
        expect(tab().isLoadingRegularTab).toBe(true);

        await act(async () => pending[2]!.resolve({ data: ["pay"] }));
        expect(tab().isLoadingRegularTab).toBe(false);
        expect(tab().regularTabData).toMatchObject({ payments: ["pay"] });
    });
});

describe("manage workspace page update callback", () => {
    it("posts the options object as { data, category, id }", async () => {
        render(tree(1));
        await waitFor(() => expect(pending.length).toBe(1));

        await act(async () =>
            tab().updateCb({
                data: { name: "New" },
                category: "tenants",
                itemId: "t9",
            }),
        );

        expect(postCall).toHaveBeenCalledWith(
            "/api/update",
            expect.objectContaining({
                data: { name: "New" },
                category: "tenants",
                id: "t9",
            }),
        );
    });
});

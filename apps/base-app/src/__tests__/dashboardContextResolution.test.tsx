// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import React from "react";

const nav = vi.hoisted(() => ({
    params: {} as Record<string, string>,
    pathname: "/dashboard",
    replace: vi.fn(),
}));
const getCall = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => ({ value: { user: { id: "u1" } } as unknown }));
// Every committed render of the provider's output, with the URL slug at that time.
const commits = vi.hoisted(
    () =>
        [] as Array<{
            urlSlug: string | undefined;
            active: string;
            status: string;
            marker: string | undefined;
            tenants: string;
            message: string | undefined;
        }>,
);

vi.mock("next/navigation", () => ({
    useParams: () => nav.params,
    useRouter: () => ({ replace: nav.replace }),
    usePathname: () => nav.pathname,
}));
vi.mock("@moix197/base-ui", () => ({ getCall }));
vi.mock("@moix197/auth", async () => {
    const { createContext, useContext } = await import("react");
    const UserSessionDataContext = createContext({ session: null });
    return {
        UserSessionDataContext,
        useUserSessionData: () => useContext(UserSessionDataContext),
    };
});
vi.mock("@moix197/notifications", () => ({
    NotificationContainer: ({ children }: { children: React.ReactNode }) =>
        React.createElement(React.Fragment, null, children),
}));
vi.mock("@moix197/dashboard", () => ({ DashboardDataContainer: () => null }));
vi.mock("@moix197/workspaces", async () => {
    const { useLayoutEffect } = await import("react");
    type ProbeConfigState = {
        status: string;
        message?: string;
        data?: {
            common?: {
                categories?: Array<{ config?: { data?: { marker?: string } } }>;
            };
        } | null;
    };
    function TenantDataContainer({
        activeTenantSlug,
        configState,
        userTenants,
    }: {
        activeTenantSlug: string;
        configState: ProbeConfigState;
        userTenants: Array<{ slug: string }>;
    }) {
        const marker =
            configState.status === "success"
                ? configState.data?.common?.categories?.[0]?.config?.data?.marker
                : undefined;
        const tenants = userTenants.map((t) => t.slug).join(",");
        const urlSlug = nav.params.tenantSlug;
        useLayoutEffect(() => {
            commits.push({
                urlSlug,
                active: activeTenantSlug,
                status: configState.status,
                marker,
                tenants,
                message: configState.message,
            });
        });
        return React.createElement(
            "div",
            { "data-testid": "probe" },
            `${activeTenantSlug}|${configState.status}`,
        );
    }
    return { TenantDataContainer };
});

import { UserSessionDataContext } from "@moix197/auth";
import { setCachedConfigs } from "@moix197/helpers";
import { DashboardContext } from "@/DashboardContext";
import type { DashboardPageSeed } from "@/lib/dashboardSeed";

const seedRef: { value: DashboardPageSeed | null } = { value: null };

function tree(strict = false) {
    const inner = React.createElement(
        UserSessionDataContext.Provider,
        { value: { session: session.value } as never },
        <DashboardContext seed={seedRef.value}><span /></DashboardContext>,
    );
    return strict ? React.createElement(React.StrictMode, null, inner) : inner;
}

function mount(strict = false) {
    const utils = render(tree(strict));
    return { ...utils, update: () => utils.rerender(tree(strict)) };
}

const probe = () => screen.getByTestId("probe").textContent;

function mockApi(tenants: Array<{ slug: string }>) {
    getCall.mockImplementation(async (url: string) =>
        url === "/api/getData"
            ? { result: { value: tenants } }
            : { value: { configs: {} } },
    );
}

type Deferred<T> = { promise: Promise<T>; resolve: (v: T) => void };
function deferred<T = unknown>(): Deferred<T> {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>((r) => {
        resolve = r;
    });
    return { promise, resolve };
}

const tenantsResponse = (...slugs: string[]) => ({
    result: { value: slugs.map((slug) => ({ slug })) },
});
// A config named "contacts" (lands in the "common" bucket) tagged with the tenant.
const configsFor = (slug: string) => ({
    value: { configs: { contacts: { data: { marker: slug } } } },
});
const cachedConfigsFor = (slug: string) => ({
    common: {
        categories: [{ name: "contacts", config: { data: { marker: slug } } }],
    },
    workshop: { categories: [] },
    kiosk: { categories: [] },
    system: { categories: [] },
});

// Queue of pending responses per endpoint; tests resolve them in any order.
function queueApi() {
    const pending: Record<string, Deferred<unknown>[]> = {};
    getCall.mockImplementation((url: string) => {
        const d = deferred();
        (pending[url] ??= []).push(d);
        return d.promise;
    });
    return {
        tenants: (i: number) => pending["/api/getData"]?.[i],
        configs: (i: number) => pending["/api/getFilteredConfigs"]?.[i],
        count: (url: string) => pending[url]?.length ?? 0,
    };
}

function goTo(slug: string, rest = "") {
    nav.params = { tenantSlug: slug };
    nav.pathname = `/dashboard/${slug}${rest}`;
}

// No commit may show another tenant (or its configs) under the URL's tenant.
function expectNoCrossTenantCommit() {
    for (const c of commits) {
        if (!c.urlSlug) continue;
        if (c.active) expect(c.active).toBe(c.urlSlug);
        if (c.marker) expect(c.marker).toBe(c.urlSlug);
    }
}

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    commits.length = 0;
    seedRef.value = null;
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

describe("DashboardContext config load errors", () => {
    it("surfaces the apiHandler message when the configs request fails", async () => {
        nav.params = { tenantSlug: "acme" };
        nav.pathname = "/dashboard/acme";
        getCall.mockImplementation(async (url: string) =>
            url === "/api/getData"
                ? { result: { value: [{ slug: "acme" }] } }
                : { err: true, message: "Forbidden for role" },
        );
        mount();

        await waitFor(() => expect(probe()).toBe("acme|error"));
        expect(commits.at(-1)?.message).toBe("Forbidden for role");
    });
});

describe("DashboardContext latest-wins resolution", () => {
    it("navigating A -> B never exposes A's tenant or configs under B", async () => {
        const api = queueApi();
        goTo("a");
        const { update } = mount();
        await act(async () => api.tenants(0)!.resolve(tenantsResponse("a", "b")));
        await act(async () => api.configs(0)!.resolve(configsFor("a")));
        expect(probe()).toBe("a|success");

        goTo("b");
        update();
        await waitFor(() => expect(api.count("/api/getData")).toBe(2));
        await act(async () => api.tenants(1)!.resolve(tenantsResponse("a", "b")));
        await act(async () => api.configs(1)!.resolve(configsFor("b")));

        expect(probe()).toBe("b|success");
        expect(commits.at(-1)).toMatchObject({ active: "b", marker: "b" });
        expectNoCrossTenantCommit();
    });

    it("ignores A's tenant response when it lands after B's", async () => {
        const api = queueApi();
        goTo("a");
        const { update } = mount();
        await waitFor(() => expect(api.count("/api/getData")).toBe(1));

        goTo("b");
        update();
        await waitFor(() => expect(api.count("/api/getData")).toBe(2));

        await act(async () => api.tenants(1)!.resolve(tenantsResponse("a", "b")));
        await act(async () => api.configs(0)!.resolve(configsFor("b")));
        expect(probe()).toBe("b|success");

        // A's (stale) response lands last.
        await act(async () => api.tenants(0)!.resolve(tenantsResponse("a", "b")));

        expect(probe()).toBe("b|success");
        expect(api.count("/api/getFilteredConfigs")).toBe(1);
        expect(getCall).not.toHaveBeenCalledWith("/api/getFilteredConfigs", {
            tenantSlug: "a",
        });
        expectNoCrossTenantCommit();
    });

    it("ignores A's config response when it lands after navigating to B", async () => {
        const api = queueApi();
        goTo("a");
        const { update } = mount();
        await act(async () => api.tenants(0)!.resolve(tenantsResponse("a", "b")));
        expect(api.count("/api/getFilteredConfigs")).toBe(1);

        goTo("b");
        update();
        await waitFor(() => expect(api.count("/api/getData")).toBe(2));
        await act(async () => api.tenants(1)!.resolve(tenantsResponse("a", "b")));
        await act(async () => api.configs(1)!.resolve(configsFor("b")));
        await act(async () => api.configs(0)!.resolve(configsFor("a")));

        expect(commits.at(-1)).toMatchObject({ active: "b", marker: "b" });
        expectNoCrossTenantCommit();
    });

    it("does not refetch when navigating within the same tenant", async () => {
        mockApi([{ slug: "acme" }]);
        goTo("acme");
        const { update } = mount();
        await waitFor(() => expect(probe()).toBe("acme|success"));
        const callsBefore = getCall.mock.calls.length;
        const commitsBefore = commits.length;

        goTo("acme", "/contacts");
        update();
        await act(async () => {});

        expect(getCall.mock.calls.length).toBe(callsBefore);
        expect(probe()).toBe("acme|success");
        expect(
            commits.slice(commitsBefore).every((c) => c.status === "success"),
        ).toBe(true);
    });

    it("seeds configs from this user's cache instantly, before the fetch returns", async () => {
        setCachedConfigs("acme", "u1", cachedConfigsFor("acme"));
        const api = queueApi();
        goTo("acme");
        mount();
        await waitFor(() => expect(api.count("/api/getData")).toBe(1));
        const commitsBefore = commits.length;
        await act(async () => api.tenants(0)!.resolve(tenantsResponse("acme")));

        // Config fetch still pending, cached configs shown from the first
        // resolved commit on (no loading flash).
        expect(api.count("/api/getFilteredConfigs")).toBe(1);
        const resolvedCommits = commits.slice(commitsBefore);
        expect(resolvedCommits.length).toBeGreaterThan(0);
        for (const c of resolvedCommits) {
            expect(c).toMatchObject({
                active: "acme",
                status: "success",
                marker: "acme",
            });
        }
    });

    it("never seeds configs cached for another user", async () => {
        setCachedConfigs("acme", "u2", cachedConfigsFor("acme"));
        const api = queueApi();
        goTo("acme");
        mount();
        await act(async () => api.tenants(0)!.resolve(tenantsResponse("acme")));

        expect(probe()).toBe("acme|loading");
    });

    it("re-resolves the tenant when another user signs in on the same slug", async () => {
        const api = queueApi();
        goTo("acme");
        const { update } = mount();
        await act(async () => api.tenants(0)!.resolve(tenantsResponse("acme")));
        await act(async () => api.configs(0)!.resolve(configsFor("acme")));
        expect(probe()).toBe("acme|success");
        const commitsBefore = commits.length;

        session.value = { user: { id: "u2" } };
        update();
        await waitFor(() => expect(api.count("/api/getData")).toBe(2));
        // While u2's tenants are loading, u1's tenant, configs and tenant list
        // must not be shown.
        for (const c of commits.slice(commitsBefore)) {
            expect(c.status).not.toBe("success");
            expect(c.tenants).toBe("");
        }

        await act(async () => api.tenants(1)!.resolve(tenantsResponse("other")));
        expect(nav.replace).toHaveBeenCalledWith("/dashboard/other");
        expect(commits.at(-1)).toMatchObject({ active: "other", tenants: "other" });
    });

    it("re-resolves after logout and login as another user on the same slug", async () => {
        mockApi([{ slug: "acme" }]);
        goTo("acme");
        const { update } = mount();
        await waitFor(() => expect(probe()).toBe("acme|success"));
        const tenantCalls = () =>
            getCall.mock.calls.filter(([url]) => url === "/api/getData").length;
        expect(tenantCalls()).toBe(1);

        session.value = null;
        update();
        session.value = { user: { id: "u2" } };
        update();

        await waitFor(() => expect(tenantCalls()).toBe(2));
    });

    it("applies only the latest effect run's response under StrictMode", async () => {
        const api = queueApi();
        goTo("acme");
        mount(true);
        // StrictMode mounts, cleans up and re-runs the effect: two requests.
        await waitFor(() => expect(api.count("/api/getData")).toBe(2));

        await act(async () => api.tenants(1)!.resolve(tenantsResponse("acme")));
        await waitFor(() => expect(api.count("/api/getFilteredConfigs")).toBeGreaterThan(0));
        const lastConfig = api.count("/api/getFilteredConfigs") - 1;
        await act(async () => api.configs(lastConfig)!.resolve(configsFor("acme")));
        expect(probe()).toBe("acme|success");

        // The discarded first run's response lands last with an error.
        await act(async () => api.tenants(0)!.resolve({ err: true, message: "stale" }));

        expect(probe()).toBe("acme|success");
        expect(nav.replace).not.toHaveBeenCalled();
    });
});

describe("DashboardContext with data the server already read", () => {
    const makeSeed = (overrides: Partial<DashboardPageSeed> = {}): DashboardPageSeed => ({
        id: "seed-1",
        userId: "u1",
        session: { user: { id: "u1" }, expires: "" } as DashboardPageSeed["session"],
        tenants: [{ _id: "t1", slug: "acme" }],
        workspace: {
            tenantId: "t1",
            slug: "acme",
            configs: configsFor("acme").value as never,
            lists: [],
            rendersPage: true,
        },
        ...overrides,
    });

    it("shows the workspace on the first render and requests nothing", async () => {
        goTo("acme");
        seedRef.value = makeSeed();
        mount();

        expect(commits[0]).toMatchObject({ active: "acme", status: "success", marker: "acme", tenants: "acme" });
        await act(async () => {});
        expect(getCall).not.toHaveBeenCalled();
        expect(nav.replace).not.toHaveBeenCalled();
    });

    it("ignores a seed made for another user", async () => {
        goTo("acme");
        mockApi([{ slug: "acme" }]);
        seedRef.value = makeSeed({ userId: "someone-else" });
        mount();

        expect(commits[0]).toMatchObject({ status: "loading", tenants: "" });
        await waitFor(() => expect(getCall).toHaveBeenCalledWith("/api/getData", { category: "tenants" }));
    });

    it("ignores a seeded workspace that is not the one in the URL", async () => {
        goTo("other");
        mockApi([{ slug: "other" }]);
        seedRef.value = makeSeed({ tenants: undefined });
        mount();

        await waitFor(() => expect(probe()).toBe("other|success"));
        expectNoCrossTenantCommit();
    });

    it("uses the seeded tenants to redirect a slug that is not the user's", async () => {
        goTo("not-mine");
        mockApi([]);
        seedRef.value = makeSeed({ workspace: undefined });
        mount();

        await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/dashboard/acme"));
        expect(getCall).not.toHaveBeenCalledWith("/api/getData", expect.anything());
    });

    it("fetches again after switching to another workspace and back", async () => {
        const api = queueApi();
        goTo("acme");
        seedRef.value = makeSeed({ tenants: [{ _id: "t1", slug: "acme" }, { _id: "t2", slug: "other" }] });
        const { update } = mount();
        goTo("other");
        update();
        await waitFor(() => expect(api.count("/api/getData")).toBe(1));
        await act(async () => api.tenants(0)!.resolve(tenantsResponse("acme", "other")));
        await act(async () => api.configs(0)!.resolve(configsFor("other")));
        expect(probe()).toBe("other|success");
        goTo("acme");
        update();
        await waitFor(() => expect(api.count("/api/getData")).toBe(2));
        await act(async () => api.tenants(1)!.resolve(tenantsResponse("acme", "other")));
        await waitFor(() => expect(api.count("/api/getFilteredConfigs")).toBe(2));
        expectNoCrossTenantCommit();
    });

    it("fetches the configs again when the same user comes back after a sign-out", async () => {
        const api = queueApi();
        goTo("acme");
        seedRef.value = makeSeed();
        const { update } = mount();
        session.value = null;
        update();
        expect(api.count("/api/getFilteredConfigs")).toBe(0);
        session.value = { user: { id: "u1" } };
        update();

        await waitFor(() => expect(api.count("/api/getFilteredConfigs")).toBe(1));
    });

    it("does not show the seeded workspace to the next user", async () => {
        const api = queueApi();
        goTo("acme");
        seedRef.value = makeSeed();
        const { update } = mount();
        const before = commits.length;
        session.value = { user: { id: "u2" } };
        update();

        await waitFor(() => expect(api.count("/api/getData")).toBe(1));
        for (const commit of commits.slice(before)) {
            expect(commit.status).not.toBe("success");
            expect(commit.tenants).toBe("");
        }
    });
});

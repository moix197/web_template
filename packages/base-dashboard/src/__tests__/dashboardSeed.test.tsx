import { useContext, useState } from "react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";

vi.mock("@moix197/base-ui", () => ({
    getCall: vi.fn(),
    postCall: vi.fn(),
    mergeObjects: (a: object | null | undefined, b: object | null | undefined) => ({ ...a, ...b }),
    toDateValue: (value: string) => new Date(value),
    toRenderableNode: (value: unknown) => value as ReactNode,
    SectionBorder: ({ title, children }: { title: string; children: ReactNode }) => (
        <section>
            {title}
            {children}
        </section>
    ),
    Skeleton: () => <i>skeleton</i>,
}));
vi.mock("@moix197/next-ui", () => ({
    Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

import { getCall, postCall } from "@moix197/base-ui";
import { DashboardDataContainer, DashboardDataContext } from "../providers/DashboardDataContextProvider";
import { DashboardSeedContext, type DashboardSeed } from "../providers/dashboardSeed";
import { useDashboardData } from "../hooks/useDashboardData";
import { useAssignedItems } from "../hooks/useAssignedItems";
import { useCategoryStatus } from "../hooks/useCategoryStatus";
import { useUserPreferences } from "../hooks/useUserPreferences";
import { UpcomingItemsWidget } from "../components/widgets/UpcomingItemsWidget";
import type { DashboardItem } from "../types/dashboard.types";
import { makeClientConfig } from "./testConfigs";

const CONFIG = {
    categories: ["tasks", "projects", "userTenants", "userPreferences", "tenants"].map((name) => ({
        name,
        config: makeClientConfig(name),
    })),
};
const MEMBER = { userId: "u1", tenantId: "t1" };
const PROJECT = { _id: "p1", seqId: 7, title: "Acme wedding", eventDate: "2999-01-01" };

const makeSeed = (overrides: Partial<DashboardSeed> = {}): DashboardSeed => ({
    ...MEMBER,
    lists: [
        { category: "projects", rows: [PROJECT] },
        { category: "tasks", filters: { status: "todo" }, rows: [{ _id: "k1", title: "Call" }] },
        { category: "userTenants", filters: MEMBER, rows: [{ _id: "m1", role: "owner", ...MEMBER }] },
        { category: "userPreferences", rows: [{ _id: "x", preferences: { locale: "es" } }] },
        { category: "system.plans", rows: [{ _id: "plan" }] },
    ],
    ...overrides,
});

function Dashboard({ seed, children, slug = "acme", ...ids }: {
    seed: DashboardSeed | null;
    children: ReactNode;
    slug?: string;
    activeTenantId?: string;
    activeTenant?: { _id: string; slug: string };
    userId?: string;
}) {
    return (
        <DashboardSeedContext.Provider value={seed}>
            <DashboardDataContainer
                config={CONFIG}
                scopeKey={slug}
                activeTenantId="t1"
                userId="u1"
                preloadSystemCategories={["plans"]}
                {...ids}
            >
                {children}
            </DashboardDataContainer>
        </DashboardSeedContext.Provider>
    );
}

const useCtx = () => useContext(DashboardDataContext);

const delivered = vi.fn();
/** Reads one project by its id, as an item page does. */
function ItemPage({ id }: { id: string }) {
    useDashboardData("projects", delivered, id);
    return null;
}

beforeEach(() => {
    vi.mocked(getCall).mockReset().mockResolvedValue({ result: { value: [], allowed: true } });
    vi.mocked(postCall).mockReset();
    delivered.mockReset();
});

describe("DashboardDataContainer with lists the server already read", () => {
    it("has them on the first render and requests none of them", async () => {
        const seed = makeSeed();
        const { result } = renderHook(
            () => {
                const ctx = useCtx();
                const [tasks, setTasks] = useState<DashboardItem[] | null>(null);
                useDashboardData("tasks", setTasks, false, null, { status: "todo" });
                const [first] = useState({ ctx, member: ctx.activeUserTenant, projects: ctx.getCachedData("projects") });
                return { first, ctx, tasks, phase: useCategoryStatus("userTenants", MEMBER).phase, prefs: useUserPreferences() };
            },
            { wrapper: ({ children }) => <Dashboard seed={seed}>{children}</Dashboard> },
        );
        await act(async () => {});

        expect(result.current.first.projects).toEqual([PROJECT]);
        expect(result.current.first.member).toMatchObject({ _id: "m1", role: "owner" });
        expect(result.current.ctx.getItem("projects", "7")).toEqual(PROJECT);
        expect(result.current.ctx.system.plans).toEqual([{ _id: "plan" }]);
        expect(result.current.tasks).toEqual([{ _id: "k1", title: "Call" }]);
        expect(result.current.phase).toBe("success");
        expect(result.current.prefs).toMatchObject({ isLoading: false, preferences: { locale: "es" } });
        expect(getCall).not.toHaveBeenCalled();
    });

    it.each([
        ["another tenant", { activeTenantId: "t2" }],
        ["another user", { userId: "u2" }],
    ])("ignores them for %s", (_name, ids) => {
        const { result } = renderHook(useCtx, {
            wrapper: ({ children }) => <Dashboard seed={makeSeed()} {...ids}>{children}</Dashboard>,
        });
        expect(result.current.getCachedData("projects")).toBeNull();
        expect(result.current.getItem("projects", "p1")).toBeUndefined();
        expect(result.current.activeUserTenant).toBeNull();
    });

    it("drops them on a workspace switch and does not bring them back", async () => {
        const seed = makeSeed();
        const where = { slug: "acme", activeTenantId: "t1" };
        const { result, rerender } = renderHook(useCtx, {
            wrapper: ({ children }) => <Dashboard seed={seed} {...where}>{children}</Dashboard>,
        });
        for (const next of [{ slug: "rival", activeTenantId: "t2" }, { slug: "acme", activeTenantId: "t1" }]) {
            Object.assign(where, next);
            await act(async () => rerender());
            expect(result.current.getCachedData("projects")).toBeNull();
            expect(result.current.getCachedData("tasks", { status: "todo" })).toBeNull();
        }
    });

    // Regression: the slug of an unknown workspace is replaced by the last one's before any tenant id changes.
    it("reads the membership and the lists on screen again after a detour to an unknown workspace", async () => {
        const seed = makeSeed();
        const member = { _id: "m1", role: "owner", ...MEMBER };
        vi.mocked(getCall).mockResolvedValue({ result: { value: [member], allowed: true } });
        const where = { slug: "acme" };
        const { result, rerender } = renderHook(
            () => {
                const [rows, setRows] = useState<DashboardItem[] | null>(null);
                useDashboardData("userTenants", setRows, false, MEMBER);
                return { rows, ctx: useCtx(), phase: useCategoryStatus("userTenants", MEMBER).phase };
            },
            { wrapper: ({ children }) => <Dashboard seed={seed} activeTenant={{ _id: "t1", slug: "acme" }} {...where}>{children}</Dashboard> },
        );
        for (const slug of ["nowhere", "acme"]) {
            where.slug = slug;
            await act(async () => rerender());
        }
        expect(result.current.phase).toBe("success");
        expect(result.current.rows).toEqual([member]);
        expect(result.current.ctx.activeUserTenant).toEqual(member);
    });

    it("applies live updates to them", async () => {
        const { result } = renderHook(useCtx, {
            wrapper: ({ children }) => <Dashboard seed={makeSeed()}>{children}</Dashboard>,
        });
        await act(async () => {
            result.current.updateFrontData("projects", "p1", { title: "Renamed" }, false);
            result.current.updateFrontData("tasks", "k1", { title: "Call back" }, false);
        });
        expect(result.current.getCachedData("projects")?.[0]?.title).toBe("Renamed");
        expect(result.current.getItem("projects", "p1")?.title).toBe("Renamed");
        expect(result.current.getCachedData("tasks", { status: "todo" })?.[0]?.title).toBe("Call back");
        await act(async () => result.current.removeItemFromFrontData("projects", "p1", false));
        expect(result.current.getCachedData("projects")).toEqual([]);
    });

    it("finds an item created after the list was read, once the list is cleared", async () => {
        const created = { _id: "p2", seqId: 8, title: "New wedding" };
        vi.mocked(getCall).mockResolvedValue({ result: { value: [created, PROJECT], allowed: true } });
        const { result } = renderHook(useCtx, {
            wrapper: ({ children }) => <Dashboard seed={makeSeed()}>{children}<ItemPage id="8" /></Dashboard>,
        });
        await act(async () => {});
        expect(delivered).toHaveBeenLastCalledWith(null); // absent from the old list: the page takes it for removed
        delivered.mockClear();
        await act(async () => result.current.clearCategoryCache("projects"));
        expect(delivered).toHaveBeenLastCalledWith(created);
        expect(delivered).not.toHaveBeenCalledWith(null);
    });

    it("does not keep the rows of a list request that started before the item was created", async () => {
        const created = { _id: "p2", seqId: 8, title: "New wedding" };
        let answerOld: (response: unknown) => void = () => {};
        vi.mocked(getCall).mockReturnValueOnce(new Promise((resolve) => { answerOld = resolve; }));
        const seed = makeSeed({ lists: makeSeed().lists.filter(({ category }) => category !== "projects") });
        const shown = { item: false };
        const { result, rerender } = renderHook(useCtx, {
            wrapper: ({ children }) => <Dashboard seed={seed}>{children}{shown.item && <ItemPage id="8" />}</Dashboard>,
        });
        await act(async () => void result.current.getAllItems("projects"));
        await act(async () => result.current.clearCategoryCache("projects"));
        await act(async () => answerOld({ result: { value: [PROJECT], allowed: true } }));
        expect(result.current.getCachedData("projects")).toBeNull();
        expect(result.current.getCategoryStatus("projects::t1::none").phase).not.toBe("error");

        vi.mocked(getCall).mockResolvedValue({ result: { value: [created, PROJECT], allowed: true } });
        shown.item = true;
        await act(async () => rerender());
        expect(delivered).toHaveBeenLastCalledWith(created);
        expect(delivered).not.toHaveBeenCalledWith(null);
    });

    it.each([
        ["before", ["old", "new"]],
        ["after", ["new", "old"]],
    ])("keeps the new rows on a mounted list when the abandoned request answers %s the new one", async (_when, order) => {
        const answers: Record<string, (response: unknown) => void> = {};
        for (const name of ["old", "new"]) {
            vi.mocked(getCall).mockReturnValueOnce(new Promise((resolve) => { answers[name] = resolve; }));
        }
        const rows = [{ _id: "k2", title: "Call back" }];
        const shown: unknown[] = [];
        const { result } = renderHook(
            () => {
                useDashboardData("tasks", (value) => shown.push(value), false, null, { status: "late" });
                return useCtx();
            },
            { wrapper: ({ children }) => <Dashboard seed={makeSeed()}>{children}</Dashboard> },
        );
        await act(async () => result.current.clearCategoryCache("tasks"));
        for (const name of order) {
            await act(async () => answers[name]?.({ result: { value: name === "new" ? rows : [], allowed: true } }));
        }
        expect(shown.length).toBeGreaterThan(0);
        expect(shown.every((value) => value === rows)).toBe(true);
    });

    describe("quick switches between sorts or pages", () => {
        const sorted = (field: string) => ({ _sort: field });
        const rowsOf = (name: string) => [{ _id: name, title: name }];
        /** Requests wait here, oldest first, until the test answers them. */
        let waiting: { params: unknown; answer: (name: string) => Promise<void> }[] = [];
        beforeEach(() => {
            waiting = [];
            vi.mocked(getCall).mockImplementation((_url, params) => new Promise((resolve) => {
                waiting.push({ params, answer: (name) => act(async () => resolve({ result: { value: rowsOf(name), allowed: true } })) });
            }));
        });
        type UseList = (sort: string, show: (rows: unknown) => void) => void;
        const useAll: UseList = (sort, show) => void useDashboardData("tasks", show, false, null, sorted(sort));
        const useAssigned: UseList = (sort, show) => useAssignedItems("tasks", show, sorted(sort));

        function renderList(useList: UseList) {
            const view = { sort: "A", slug: "acme", activeTenantId: "t1" };
            const seed = makeSeed();
            const { result, rerender } = renderHook(
                () => {
                    const [rows, setRows] = useState<unknown>(null);
                    useList(view.sort, setRows);
                    return { rows, ctx: useCtx() };
                },
                { wrapper: ({ children }) => <Dashboard seed={seed} slug={view.slug} activeTenantId={view.activeTenantId}>{children}</Dashboard> },
            );
            const show = (next: Partial<typeof view>) => { Object.assign(view, next); return act(async () => rerender()); };
            return { result, show };
        }

        describe.each([["the list", useAll], ["the assigned list", useAssigned]])("%s", (_name, useList) => {
            it.each([
                ["in order", ["A", "B"]],
                ["the other way round", ["B", "A"]],
            ])("shows A after A, B, A when the answers come %s", async (_when, order) => {
                const { result, show } = renderList(useList);
                await show({ sort: "B" });
                await show({ sort: "A" });
                const byName = { A: waiting[0], B: waiting[1] };
                for (const name of order as ("A" | "B")[]) await byName[name]?.answer(name);
                expect(result.current.rows).toEqual(rowsOf("A"));
            });

            it("never shows a late answer of the sort it left", async () => {
                const { result, show } = renderList(useList);
                await show({ sort: "B" });
                await waiting[1]?.answer("B");
                await waiting[0]?.answer("A");
                expect(result.current.rows).toEqual(rowsOf("B"));
            });

            it("drops every request under way when the list is cleared, and shows the newer rows", async () => {
                const { result, show } = renderList(useList);
                await show({ sort: "B" });
                await act(async () => result.current.ctx.clearCategoryCache("tasks"));
                expect(waiting).toHaveLength(3);
                await waiting[2]?.answer("new B");
                await waiting[1]?.answer("old B");
                await waiting[0]?.answer("old A");
                expect(result.current.rows).toEqual(rowsOf("new B"));
                await show({ sort: "A" });
                await waiting[3]?.answer("new A");
                expect(result.current.rows).toEqual(rowsOf("new A"));
            });

            it("shows the new workspace's rows after a workspace switch, never the old one's", async () => {
                const { result, show } = renderList(useList);
                await show({ slug: "rival", activeTenantId: "t2" });
                for (const { params, answer } of waiting) {
                    await answer(JSON.stringify(params).includes('"t2"') ? "rival" : "acme");
                }
                expect(result.current.rows).toEqual(rowsOf("rival"));
            });
        });

        it("keeps the newest rows for item pages when an older request answers last", async () => {
            const { result, show } = renderList(useAll);
            await show({ sort: "B" });
            await waiting[1]?.answer("B");
            await waiting[0]?.answer("A");
            expect(result.current.ctx.getItem("tasks", "B")).toEqual(rowsOf("B")[0]);
            expect(result.current.ctx.getItem("tasks", "A")).toBeUndefined();
        });

        // The app changes the address first and knows the new workspace's id a render later.
        it("drops what lists request for the old workspace while the new one's id is not known yet", async () => {
            const { result, show } = renderList((_sort, show) => void useDashboardData("tasks", show));
            await waiting[0]?.answer("acme");
            await show({ slug: "rival" });
            await show({ activeTenantId: "t2" });
            for (const { params, answer } of waiting.slice(1)) {
                if (!JSON.stringify(params).includes('"t2"')) await answer("acme");
            }
            expect(result.current.ctx.getCachedData("tasks")).toBeNull();
            for (const { params, answer } of waiting.slice(1)) {
                if (JSON.stringify(params).includes('"t2"')) await answer("rival");
            }
            expect(result.current.rows).toEqual(rowsOf("rival"));
        });

        it("answers two filters of one category in one bulk call with their own rows", async () => {
            // The server's bulk answer has one entry per category.
            vi.mocked(postCall).mockImplementation(async (_url, body) => {
                const { requests } = body as { requests: { category: string; filters?: string }[] };
                return { result: { results: Object.fromEntries(requests.map(({ category, filters }) => [category, { value: rowsOf(filters ?? ""), allowed: true }])) } };
            });
            const { result } = renderList(useAll);
            await act(async () => result.current.ctx.bulkFetch([
                { category: "projects", filters: { stage: "a" } },
                { category: "projects", filters: { stage: "b" } },
                { category: "projects", filters: { stage: "b" } },
            ]));
            for (const stage of ["a", "b"]) {
                expect(result.current.ctx.getCachedData("projects", { stage })).toEqual(rowsOf(JSON.stringify({ stage })));
                expect(result.current.ctx.getCategoryStatus(`projects::t1::${JSON.stringify({ stage })}`).phase).not.toBe("loading");
            }
            expect(vi.mocked(postCall).mock.calls.flatMap(([, body]) => (body as { requests: unknown[] }).requests)).toHaveLength(2);
        });

        it.each([
            ["removed", (ctx: ReturnType<typeof useCtx>) => ctx.removeItemFromFrontData("contacts_x", "c1", false)],
            ["changed", (ctx: ReturnType<typeof useCtx>) => ctx.updateFrontData("contacts_x", "c1", { name: "New" }, false)],
            ["added", (ctx: ReturnType<typeof useCtx>) => ctx.attachItemToFrontData("contacts_x", "c1", { name: "New" }, false)],
        ])("still reads a list that was not loaded when one of its items is %s", async (_name, change) => {
            const { result } = renderList(useAll);
            await act(async () => change(result.current.ctx));
            expect(result.current.ctx.getCachedData("contacts_x")).toBeNull();
        });

        it("ignores the old workspace's membership when it answers after the new one's", async () => {
            const { result, show } = renderList(useAll);
            await act(async () => result.current.ctx.clearCategoryCache("tasks"));
            await show({ slug: "rival", activeTenantId: "t2" });
            await show({ slug: "acme", activeTenantId: "t1" });
            const members = waiting.filter(({ params }) => JSON.stringify(params).includes('"userTenants"'));
            expect(members).toHaveLength(2);
            await members[1]?.answer("own");
            await members[0]?.answer("rival");
            expect(result.current.ctx.activeUserTenant?._id).toBe("own");
        });

        it("does not write the old workspace's late answer into the new workspace's cache", async () => {
            const { result, show } = renderList(useAll);
            await act(async () => void result.current.ctx.getAllItems("projects_x"));
            await show({ slug: "rival", activeTenantId: "t2" });
            await act(async () => void result.current.ctx.getAllItems("projects_x"));
            const old = waiting.find(({ params }) => /projects_x.*"t1"/.test(JSON.stringify(params)));
            await old?.answer("acme");
            expect(result.current.ctx.getCachedData("projects_x")).toBeNull();
        });
    });

    it("fetches again once a list is cleared after an edit", async () => {
        const { result } = renderHook(useCtx, {
            wrapper: ({ children }) => <Dashboard seed={makeSeed()}>{children}</Dashboard>,
        });
        await act(async () => result.current.clearCategoryCache("projects"));
        await act(async () => void (await result.current.getAllItems("projects")));
        expect(getCall).toHaveBeenCalledWith("/api/getData", expect.objectContaining({ category: "projects" }));
    });
});

describe("server rendering", () => {
    const page = (seed: DashboardSeed | null, ids = {}) => (
        <Dashboard seed={seed} {...ids}>
            <UpcomingItemsWidget
                title="Upcoming"
                category="projects"
                dateField="eventDate"
                displayFields={[{ key: "title", label: "Title" }]}
                linkPattern="/dashboard/acme/projects/{_id}"
            />
        </Dashboard>
    );

    it("puts each user's own rows in the HTML and keeps nothing for the next", () => {
        const rival = makeSeed({ userId: "u2", tenantId: "t2", lists: [{ category: "projects", rows: [{ ...PROJECT, title: "Rival wedding" }] }] });
        const own = renderToString(page(makeSeed()));
        const other = renderToString(page(rival, { userId: "u2", activeTenantId: "t2" }));
        const none = renderToString(page(null));

        expect(own).toContain("Acme wedding");
        expect(own).not.toContain("Rival wedding");
        expect(other).toContain("Rival wedding");
        expect(other).not.toContain("Acme wedding");
        expect(none).not.toMatch(/wedding/i);
    });

    it("keeps every table row directly in the table, so browsers read the HTML as React wrote it", () => {
        const { container } = render(page(makeSeed()));
        expect(container.querySelector("a tr")).toBeNull();
        expect(screen.getByText("Acme wedding").closest("a")?.getAttribute("href")).toBe("/dashboard/acme/projects/p1");
    });
});

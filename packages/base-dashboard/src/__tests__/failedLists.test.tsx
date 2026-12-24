import { useContext } from "react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";

vi.mock("@moix197/base-ui", () => ({
    getCall: vi.fn(),
    postCall: vi.fn(),
    mergeObjects: (a: object | null | undefined, b: object | null | undefined) => ({ ...a, ...b }),
    toDateValue: (value: string) => new Date(value),
    toRenderableNode: (value: unknown) => value as ReactNode,
    SectionBorder: ({ children }: { children: ReactNode }) => <section>{children}</section>,
    Skeleton: () => <i>skeleton</i>,
    TableHover: ({ data }: { data: { title: string }[] }) => <p>{data.map((row) => row.title).join()}</p>,
    AlertBanner: ({ title, description, action }: { title: string; description: string; action: ReactNode }) => (
        <div role="alert">{title}. {description}{action}</div>
    ),
    SolidButton: ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
        <button onClick={onClick}>{children}</button>
    ),
}));
vi.mock("@moix197/next-ui", () => ({
    Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

import { getCall, postCall } from "@moix197/base-ui";
import { LocaleProvider } from "@moix197/i18n";
import { DashboardDataContainer, DashboardDataContext } from "../providers/DashboardDataContextProvider";
import { useCategoryList } from "../hooks/useCategoryList";
import { useUserPreferences } from "../hooks/useUserPreferences";
import { RecentItemsWidget } from "../components/widgets/RecentItemsWidget";
import { StatsWidget } from "../components/widgets/StatsWidget";
import { UpcomingItemsWidget } from "../components/widgets/UpcomingItemsWidget";
import type { DashboardItem } from "../types/dashboard.types";
import { makeClientConfig } from "./testConfigs";

const CONFIG = {
    categories: ["tasks", "userTenants", "userPreferences"].map((name) => ({ name, config: makeClientConfig(name) })),
};
const NO_PRELOAD: string[] = [];
const FAILED = { err: true, message: "Boom" };
const ok = (...titles: string[]) => ({
    result: { value: titles.map((title) => ({ _id: title, title, eventDate: "2999-01-01" })), allowed: true },
});

let locale: "en" | "es" = "en";
function Dashboard({ children }: { children: ReactNode }) {
    return (
        <LocaleProvider initialLocale={locale}>
            <DashboardDataContainer
                config={CONFIG}
                scopeKey="acme"
                activeTenantId="t1"
                userId="u1"
                preloadSystemCategories={NO_PRELOAD}
            >
                {children}
            </DashboardDataContainer>
        </LocaleProvider>
    );
}

/** What the API answers for the tasks lists: `answer(sort)`. */
let answer: (sort: string | undefined) => unknown;
beforeEach(() => {
    locale = "en";
    answer = () => FAILED;
    vi.mocked(getCall).mockReset().mockImplementation(async (_url, params) => {
        const { category, filters } = params as { category: string; filters?: string };
        if (category !== "tasks") return ok();
        return answer((JSON.parse(filters ?? "{}") as { _sort?: string })._sort);
    });
    vi.mocked(postCall).mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
});

const useCtx = () => useContext(DashboardDataContext);
const titles = (rows: DashboardItem[] | null) => rows?.map((row) => row.title);

describe.each([["the list", false], ["the assigned list", true]])("%s after a failed request", (_name, assigned) => {
    function renderList(sort?: string) {
        const view = { sort };
        const seen: unknown[] = [];
        const { result, rerender } = renderHook(
            () => {
                const list = useCategoryList("tasks", view.sort ? { _sort: view.sort } : {}, { assigned });
                seen.push(titles(list.rows));
                return { list, ctx: useCtx() };
            },
            { wrapper: Dashboard },
        );
        const show = (next: string) => { view.sort = next; return act(async () => rerender()); };
        return { result, show, seen };
    }

    it.each([[undefined], ["title"]])("reports the failure and no rows, not an empty list (sort %s)", async (sort) => {
        const { result, seen } = renderList(sort);
        expect(result.current.list).toMatchObject({ rows: null, failed: false, isPending: true });
        await act(async () => {});
        expect(result.current.list).toMatchObject({ rows: null, failed: true, isPending: false });
        expect(seen).not.toContainEqual([]);
    });

    it("loads the rows with a retry", async () => {
        const { result, seen } = renderList("title");
        await act(async () => {});
        answer = () => ok("Call");
        await act(async () => result.current.ctx.retryFailedLists());
        expect(titles(result.current.list.rows)).toEqual(["Call"]);
        expect(result.current.list.failed).toBe(false);
        expect(seen).not.toContainEqual([]);
    });

    it("fails again when the retry fails, without asking on its own", async () => {
        const { result } = renderList("title");
        await act(async () => {});
        const before = vi.mocked(getCall).mock.calls.length;
        await act(async () => result.current.ctx.retryFailedLists());
        await act(async () => {});
        expect(result.current.list.failed).toBe(true);
        expect(vi.mocked(getCall).mock.calls.length).toBe(before + 1);
    });

    // Regression: a failure that arrived while the page was still rendering made the list ask again, endlessly.
    it("asks only once per retry, also when it fails faster than the page renders", async () => {
        const { result } = renderHook(
            () => {
                const until = performance.now() + 15;
                while (performance.now() < until);
                return { list: useCategoryList("tasks", { _sort: "title" }, { assigned }), ctx: useCtx() };
            },
            { wrapper: Dashboard },
        );
        await act(async () => {});
        answer = () => new Promise((resolve) => setTimeout(() => resolve(FAILED), 5));
        const before = vi.mocked(getCall).mock.calls.length;
        // Outside act(), which would batch the renders in between.
        const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
        env.IS_REACT_ACT_ENVIRONMENT = false;
        try {
            result.current.ctx.retryFailedLists();
            await new Promise((resolve) => setTimeout(resolve, 500));
        } finally {
            env.IS_REACT_ACT_ENVIRONMENT = true;
        }
        expect(vi.mocked(getCall).mock.calls.length).toBe(before + 1);
        expect(result.current.list.failed).toBe(true);
    });

    it.each([[undefined], ["title"]])("keeps the rows on screen when a refresh fails (sort %s)", async (sort) => {
        answer = () => ok("Call");
        const { result } = renderList(sort);
        await act(async () => {});
        answer = () => FAILED;
        await act(async () => result.current.ctx.clearCategoryCache("tasks"));
        expect(titles(result.current.list.rows)).toEqual(["Call"]);
        expect(result.current.list.failed).toBe(true);
    });

    it("does not show another sort's rows as the rows of the one that failed", async () => {
        answer = (sort) => (sort === "A" ? ok("a") : FAILED);
        const { result, show } = renderList("A");
        await act(async () => {});
        await show("B");
        expect(result.current.list).toMatchObject({ rows: null, failed: true });
        await show("A");
        expect(result.current.list.failed).toBe(false);
        expect(titles(result.current.list.rows)).toEqual(["a"]);
    });

    it("says whose rows it shows while another sort loads", async () => {
        answer = (sort) => (sort === "A" ? ok("a") : new Promise(() => {}));
        const { result, show } = renderList("A");
        await act(async () => {});
        expect(result.current.list.isCurrent).toBe(true);
        await show("B");
        expect(titles(result.current.list.rows)).toEqual(["a"]);
        expect(result.current.list.isCurrent).toBe(false);
    });

    it("shows the failure while another request is still under way", async () => {
        const { result, show } = renderList("A");
        await act(async () => {});
        answer = (sort) => (sort === "slow" ? new Promise(() => {}) : FAILED);
        await act(async () => void result.current.ctx.getAllItems("tasks", null, { _sort: "slow" }));
        await show("B");
        await act(async () => {});
        expect(result.current.list.failed).toBe(true);
    });

    it.each([[false], [true]])("shows the rows when someone else reads the failed list again (others loading: %s)", async (busy) => {
        const { result } = renderList("title");
        await act(async () => {});
        let arrive: (response: unknown) => void = () => {};
        answer = (sort) => (sort === "slow" ? new Promise(() => {}) : new Promise((resolve) => { arrive = resolve; }));
        const { getAllItems, getAssignedItems } = result.current.ctx;
        if (busy) await act(async () => void getAllItems("tasks", null, { _sort: "slow" }));
        const filters = { _sort: "title" };
        await act(async () => void (assigned ? getAssignedItems("tasks", filters) : getAllItems("tasks", null, filters)));
        await act(async () => arrive(ok("Call")));
        expect(titles(result.current.list.rows)).toEqual(["Call"]);
    });

    it("is not empty for a moment when an abandoned request answers before the new one", async () => {
        let answerOld: (response: unknown) => void = () => {};
        answer = () => new Promise((resolve) => { answerOld = resolve; });
        const { result, seen } = renderList("title");
        await act(async () => {
            answer = () => ok("New");
            result.current.ctx.clearCategoryCache("tasks");
            // The old answer arrives before the page has rendered again after the change.
            answerOld(ok("Old"));
            await new Promise((resolve) => setTimeout(resolve));
        });
        expect(titles(result.current.list.rows)).toEqual(["New"]);
        expect(seen).not.toContainEqual([]);
    });
});

describe("widgets after a failed request", () => {
    const shared = { title: "Box", category: "tasks" };
    const fields = { displayFields: [{ key: "title", label: "Title" }] };
    const widgets: [string, ReactNode][] = [
        ["recent", <RecentItemsWidget key="r" {...shared} {...fields} />],
        ["stats", <StatsWidget key="s" {...shared} statType="count" />],
        ["upcoming", <UpcomingItemsWidget key="u" {...shared} {...fields} dateField="eventDate" />],
    ];
    let ctx: ReturnType<typeof useCtx>;
    function Grab() {
        ctx = useCtx();
        return null;
    }

    it.each([
        ["en" as const, "We couldn't load this information", "Retry"],
        ["es" as const, "No pudimos cargar esta información", "Reintentar"],
    ])("say so with a retry (%s)", async (language, text, retry) => {
        locale = language;
        for (const [, widget] of widgets) {
            answer = () => FAILED;
            const { unmount } = render(<Dashboard>{widget}</Dashboard>);
            await act(async () => {});
            expect(screen.getByRole("alert").textContent).toContain(text);
            expect(screen.queryByText("0")).toBeNull();
            answer = () => ok("Call");
            await act(async () => void fireEvent.click(screen.getByText(retry)));
            expect(screen.queryByRole("alert")).toBeNull();
            expect(screen.getByText(/^(Call|1)$/)).toBeTruthy();
            unmount();
        }
    });

    it.each(widgets)("keep what is on screen when a refresh fails (%s)", async (_name, widget) => {
        answer = () => ok("Call");
        render(<Dashboard>{widget}<Grab /></Dashboard>);
        await act(async () => {});
        answer = () => FAILED;
        await act(async () => ctx.clearCategoryCache("tasks"));
        expect(screen.getByText(/^(Call|1)$/)).toBeTruthy();
        expect(screen.getByRole("alert").textContent).toContain("We couldn't refresh this information");
    });
});

describe("preferences after a failed request", () => {
    it("use the defaults, and never save over the ones that could not be read", async () => {
        vi.mocked(getCall).mockResolvedValue(FAILED);
        const { result } = renderHook(useUserPreferences, { wrapper: Dashboard });
        await act(async () => {});
        expect(result.current.isLoading).toBe(false);
        await act(async () => result.current.updatePreference({ path: "theme", value: "dark" }));
        expect(postCall).not.toHaveBeenCalled();
    });
});

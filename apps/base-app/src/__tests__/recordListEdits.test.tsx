// @vitest-environment jsdom
/** Rows inside a record are saved as one list: a quick second change must not write back the list from before the first. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import React from "react";
import type { UpdateCbFn } from "@moix197/dashboard";

type Rows = { title: string; note?: string }[];
type Load = (record: object) => void;
type Tabs = { updateCb: UpdateCbFn; existingValues: { parts?: Rows } };
const page = vi.hoisted(() => ({ tabs: null as unknown, load: (() => {}) as unknown, clearCategoryCache: vi.fn() }));

vi.mock("@moix197/dashboard", async () => {
    const { createContext, useEffect } = await import("react");
    const { toAutoSaveResult } = await import("@moix197/dashboard/src/utils/apiResponse");
    const { useRecordLists } = await import("@moix197/dashboard/src/hooks/useRecordLists");
    return {
        toAutoSaveResult,
        useRecordLists,
        DashboardDataContext: createContext({ config: {}, clearCategoryCache: page.clearCategoryCache }),
        useDashboardData: (_category: string, load: Load) => {
            useEffect(() => void (page.load = load), [load]);
        },
        useCategoryStatus: () => ({ phase: "idle" }),
        useRelatedItemsData: () => ({}),
        MainWithTabs: (props: Tabs) => {
            page.tabs = props;
            return null;
        },
    };
});
vi.mock("@moix197/base-ui", () => ({ postCall: vi.fn(), AlertBanner: () => null, CategoryPageHeader: () => null }));
vi.mock("@moix197/notifications", () => ({ useNotificationActions: () => ({ showNotification: vi.fn() }), notificationFromResponse: vi.fn() }));
vi.mock("@moix197/workspaces", () => ({ useTenantData: () => ({ activeTenant: { _id: "t1" } }) }));
vi.mock("next/navigation", () => ({
    useParams: () => ({ tenantSlug: "acme", category: "repairs", itemId: "r1" }),
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

import { postCall } from "@moix197/base-ui";
import ItemPage from "@/app/dashboard/[tenantSlug]/[category]/[itemId]/[[...tab]]/page";

const tabs = () => page.tabs as Tabs;
const load = (parts: Rows, _id = "r1") => act(() => (page.load as Load)({ _id, parts }));
const sent = () => vi.mocked(postCall).mock.lastCall?.[1] as { id: string; data: { parts: Rows } };
/** What a form does that was opened with `record`. */
const edit = (record: unknown, data: Record<string, unknown>, itemId = "r1", category = "repairs") =>
    act(async () => void (await tabs().updateCb({ data, category, itemId, arrayContext: { arrayName: "parts", index: 0 }, parentValues: record })));
const changeRows = (record: unknown, change: (rows: unknown[]) => unknown[] | null, itemId = "r1", category = "repairs") =>
    act(async () => void (await tabs().updateCb({ data: {}, category, itemId, changeRows: { arrayName: "parts", change }, parentValues: record })));

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(postCall).mockResolvedValue({ err: false });
    render(<ItemPage />);
    load([{ title: "Belt" }, { title: "Lamp" }]);
});

describe("quick changes of the rows inside a record", () => {
    it("keeps the first of two fields changed in one row", async () => {
        const opened = tabs().existingValues;
        await edit(opened, { title: "Chain" });
        await edit(opened, { note: "new" });
        expect(sent().data).toEqual({ parts: [{ title: "Chain", note: "new" }, { title: "Lamp" }] });
    });

    it("does not carry on a change that was refused", async () => {
        const opened = tabs().existingValues;
        vi.mocked(postCall).mockResolvedValueOnce({ err: true });
        await edit(opened, { title: "Chain" });
        await edit(opened, { note: "new" });
        expect(sent().data.parts[0]).toEqual({ title: "Belt", note: "new" });
    });

    it("starts from the rows the page loaded after the last save", async () => {
        await edit(tabs().existingValues, { title: "Chain" });
        load([{ title: "Changed by somebody else" }]);
        await edit(tabs().existingValues, { note: "new" });
        expect(sent().data).toEqual({ parts: [{ title: "Changed by somebody else", note: "new" }] });
    });

    it("deletes a row without undoing the edit before it, sends only the list, and shows it", async () => {
        const opened = tabs().existingValues;
        await edit(opened, { title: "Chain" });
        await changeRows(opened, (rows) => rows.slice(0, 1));
        expect(sent().data).toEqual({ parts: [{ title: "Chain" }] });
        expect(tabs().existingValues.parts).toEqual([{ title: "Chain" }]);
    });

    it("sends nothing when the rows on the page no longer fit", async () => {
        await changeRows(tabs().existingValues, () => null);
        expect(postCall).not.toHaveBeenCalled();
    });

    it("keeps the lists of two records apart, and reads a related record again", async () => {
        const related = { _id: "r2", parts: [{ title: "Wheel" }] };
        await edit(tabs().existingValues, { title: "Chain" });
        await changeRows(related, (rows) => [...rows, { title: "Bell" }], "r2", "bikes");
        expect(sent()).toMatchObject({ id: "r2", data: { parts: [{ title: "Wheel" }, { title: "Bell" }] } });
        expect(tabs().existingValues.parts?.[0]).toEqual({ title: "Chain" });
        expect(page.clearCategoryCache.mock.calls).toEqual([["bikes"]]);
    });
});

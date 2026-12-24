/** Live updates may be off (`NEXT_PUBLIC_REALTIME_DRIVER=none`): the page itself must show what it changed. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import React from "react";
import { makeDashboardConfig } from "./testConfigs";

type Change = (value: unknown, category?: string) => Promise<void>;
const seen = vi.hoisted(() => ({
    deleteItemCb: null as unknown,
    onCreate: null as unknown,
    drawer: null as null | { cb: (options: object) => Promise<unknown>; resetValues: () => void },
    openRow: null as unknown,
    reloadData: null as unknown,
    postCall: vi.fn(),
    context: { config: {} as Record<string, unknown>, removeItemFromFrontData: vi.fn(), clearCategoryCache: vi.fn(), getAllItems: vi.fn() },
}));

vi.mock("@moix197/base-ui", () => {
    const none = () => null;
    const list = ({ deleteItemCb, cb }: { deleteItemCb?: unknown; cb?: unknown }) => {
        seen.deleteItemCb = deleteItemCb;
        seen.openRow = cb;
        return null;
    };
    return {
        TableHover: list, StackedList: list, TimelineList: list,
        LoadingCont: none, SolidButton: none, DropdownButton: none, HoverTooltip: none, ListSkeleton: none,
        SelectionGridRelatedWrapper: ({ reloadData }: { reloadData?: unknown }) => {
            seen.reloadData = reloadData;
            return null;
        },
        FileListDisplay: none, CommentList: none,
        postCall: seen.postCall, mergeObjects: vi.fn(), groupItems: () => [], columnDef: (column: unknown) => column,
    };
});
vi.mock("@moix197/forms/src/components/FormDrawer", () => ({
    default: (props: NonNullable<typeof seen.drawer>) => {
        seen.drawer = props;
        return null;
    },
}));
vi.mock("@moix197/forms/src/components/FormModal", () => ({ default: () => null }));
vi.mock("@moix197/forms/src/components/RelatedListInput", () => ({
    RelatedListInput: ({ createNew }: { createNew: unknown }) => {
        seen.onCreate = createNew;
        return null;
    },
}));
vi.mock("@moix197/forms/src/components/RelatedListInputGroup", () => ({ RelatedListInputGroup: () => null }));
vi.mock("../components/tabs/MainWithTabs", () => ({ MainWithTabs: () => null }));
vi.mock("@moix197/notifications", () => ({
    useNotificationActions: () => ({ showNotification: vi.fn() }),
    notificationFromResponse: (value: unknown) => value,
}));
vi.mock("../hooks/useTenantTimezone", () => ({ useTenantTimezone: () => "UTC" }));
vi.mock("../providers/DashboardDataContextProvider", () => ({ DashboardDataContext: React.createContext(seen.context) }));
vi.mock("../components/PersistentSection", () => ({
    PersistentSection: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));

import { RelatedItemWithList } from "../components/lists/RelatedItemWithList";

function renderList(layout: { showAsArrayList: true; useDrawerToUpdate?: boolean } | { showListInput: true } | { customComponent: "SelectionGrid" }, updateCb = vi.fn()) {
    const config = { visits: makeDashboardConfig("visits", {}) };
    seen.context.config = config;
    render(
        <RelatedItemWithList
            existingValues={[]}
            category="visits"
            parentCategory="orders"
            sectionTitle="Visits"
            config={config}
            updateCb={updateCb}
            relatedItemsAry={[]}
            arrayListItems={[]}
            itemId={undefined}
            relatedItem={{ name: "visits", relatedValue: "orderId", values: [{ _id: "v1" }], itemsTable: { values: [{ key: "Title", value: "title" }] }, ...layout }}
            parentId="o1"
            activeTenantId="t1"
            tenantSlug="acme"
        />,
    );
}

beforeEach(() => {
    vi.clearAllMocks();
});

describe("a related list without live updates", () => {
    it("drops a row once it is deleted", async () => {
        seen.postCall.mockResolvedValueOnce({ err: false });
        renderList({ showAsArrayList: true });
        await (seen.deleteItemCb as Change)({ _id: "v1", index: 0 });
        expect(seen.context.removeItemFromFrontData).toHaveBeenCalledWith("visits", "v1", false);
    });

    it("keeps the row when the deletion was refused", async () => {
        seen.postCall.mockResolvedValueOnce({ err: true });
        renderList({ showAsArrayList: true });
        await (seen.deleteItemCb as Change)({ _id: "v1", index: 0 });
        expect(seen.context.removeItemFromFrontData).not.toHaveBeenCalled();
    });

    it.each([
        ["reads the rows again when the form of a changed row closes, not before", { err: false }, [["visits"]]],
        ["reads nothing when the change was refused", { err: true }, []],
    ])("%s", async (_label, answer, cleared) => {
        renderList({ showAsArrayList: true, useDrawerToUpdate: true }, vi.fn().mockResolvedValue(answer));
        act(() => (seen.openRow as (item: object, index: number) => void)({ _id: "v1" }, 0));
        await act(async () => seen.drawer?.cb({ data: { title: "Changed" } }));
        expect(seen.context.clearCategoryCache).not.toHaveBeenCalled();

        act(() => seen.drawer?.resetValues());
        expect(seen.context.clearCategoryCache.mock.calls).toEqual(cleared);
    });

    it.each([
        ["reads the rows again when the change is saved after the form was closed", { err: false }, [["visits"]]],
        ["reads nothing when that change was refused", { err: true }, []],
    ])("%s", async (_label, answer, cleared) => {
        let answerSave = (_answer: object) => {};
        renderList({ showAsArrayList: true, useDrawerToUpdate: true }, vi.fn(() => new Promise<object>((resolve) => (answerSave = resolve))));
        act(() => (seen.openRow as (item: object, index: number) => void)({ _id: "v1" }, 0));
        const saving = seen.drawer?.cb({ data: { title: "Changed" } });
        act(() => seen.drawer?.resetValues());
        expect(seen.context.clearCategoryCache).not.toHaveBeenCalled();

        answerSave(answer);
        await saving;
        expect(seen.context.clearCategoryCache.mock.calls).toEqual(cleared);
    });

    it("lets the plan picker read the plans again", () => {
        renderList({ customComponent: "SelectionGrid" });
        (seen.reloadData as () => void)();
        expect(seen.context.clearCategoryCache).toHaveBeenCalledWith("visits");
    });

    it.each([
        ["reads the rows again after adding one", { err: false }, [["visits"]]],
        ["reads nothing when adding was refused", { err: true }, []],
    ])("%s", async (_label, answer, cleared) => {
        seen.postCall.mockResolvedValueOnce(answer);
        renderList({ showListInput: true });
        await (seen.onCreate as Change)({ title: "First" }, "visits");
        expect(seen.context.clearCategoryCache.mock.calls).toEqual(cleared);
    });
});

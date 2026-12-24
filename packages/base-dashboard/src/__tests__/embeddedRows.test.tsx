/** Rows kept inside a record: moving, deleting and adding change the rows saved last, not the ones somebody happened to see. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import React from "react";
import type { UpdateCbFn } from "../types/updateCb";

type RowChange = (row: { index: number; itemName: string }, direction?: "up" | "down") => Promise<void>;
const seen = vi.hoisted(() => ({ deleteRow: null as unknown, moveRow: null as unknown, add: null as unknown, open: null as unknown, form: null as unknown, close: null as unknown }));

vi.mock("@moix197/base-ui", async () => {
    const none = () => null;
    const list = ({ deleteItemCb, moveItemCb, cb }: { deleteItemCb?: unknown; moveItemCb?: unknown; cb?: unknown }) => {
        Object.assign(seen, { deleteRow: deleteItemCb, moveRow: moveItemCb, open: cb });
        return null;
    };
    return {
        TableHover: list, StackedList: list, TimelineList: list,
        LoadingCont: none, SolidButton: none, DropdownButton: none, HoverTooltip: none,
        postCall: vi.fn(), groupItems: () => [], columnDef: (column: unknown) => column,
        saveInOrder: (await import("@moix197/base-ui/src/hooks/saveInOrder")).saveInOrder,
    };
});
vi.mock("@moix197/forms/src/components/FormDrawer", () => ({
    default: ({ cb, resetValues }: { cb: unknown; resetValues: unknown }) => {
        Object.assign(seen, { form: cb, close: resetValues });
        return null;
    },
}));
vi.mock("@moix197/forms/src/components/FormModal", () => ({
    default: ({ cb }: { cb: unknown }) => {
        seen.add = cb;
        return null;
    },
}));
vi.mock("@moix197/notifications", () => ({ useNotificationActions: () => ({ showNotification: vi.fn() }), notificationFromResponse: vi.fn() }));
vi.mock("../hooks/useTenantTimezone", () => ({ useTenantTimezone: () => "UTC" }));
vi.mock("../providers/DashboardDataContextProvider", () => ({ DashboardDataContext: React.createContext({ config: {}, clearCategoryCache: () => {} }) }));
vi.mock("../components/PersistentSection", () => ({
    PersistentSection: ({ children, headerContent }: { children?: React.ReactNode; headerContent?: React.ReactNode }) => <div>{headerContent}{children}</div>,
}));
vi.mock("../components/lists/arrayListHelpers", async (original) => ({ ...(await original<object>()), readCreatePermission: () => true }));

import { ArrayList } from "../components/lists/ArrayList";

const updateCb = vi.fn<UpdateCbFn>();
const [a, b, c] = ["a", "b", "c"].map((_id) => ({ _id }));
const row = (index: number) => ({ index, itemName: "parts" });
const change = (rows: unknown[]) => updateCb.mock.lastCall![0].changeRows!.change(rows);
const remove = (index: number) => act(() => (seen.deleteRow as RowChange)(row(index)));
const move = (index: number, direction: "up" | "down") => act(() => (seen.moveRow as RowChange)(row(index), direction));

function show(parts: unknown[], related = false) {
    const list = (rows: unknown[]) => (
        <ArrayList
            arrayListItem={{ name: "parts", itemsTable: { values: [{ key: "Title", value: "title" }] } }}
            useDrawerToUpdate
            isRelated={related}
            existingValues={related ? (rows as { _id: string }[]) : { _id: "r1", title: "Not part of the change", parts: rows }}
            formValues={[]}
            category="repairs"
            parentCategory=""
            sectionTitle="Parts"
            updateCb={updateCb}
            activeTenantId="t1"
        />
    );
    const { rerender } = render(list(parts));
    return (rows: unknown[]) => rerender(list(rows));
}

beforeEach(() => void updateCb.mockReset().mockResolvedValue({ err: false }));

describe("rows inside a record", () => {
    it("deletes that row wherever it is saved now, and sends nothing else of the record", async () => {
        show([a, b, c]);
        await remove(0);
        expect(updateCb).toHaveBeenCalledWith(expect.objectContaining({ itemId: "r1", data: { parts: [b, c] } }));
        expect(change([b, a, c])).toEqual([b, c]);
        expect(change([b, c])).toBeNull();
    });

    it("moves that row from where it is saved now, not past the ends", async () => {
        show([a, b, c]);
        await move(1, "up");
        expect(change([a, b, c])).toEqual([b, a, c]);
        expect(change([a, c, b])).toEqual([a, b, c]);
        expect(change([b, a, c])).toEqual([b, a, c]);
        expect(change([a, c])).toBeNull();

        updateCb.mockClear();
        await move(0, "up");
        await move(2, "down");
        expect(updateCb).not.toHaveBeenCalled();
    });

    it("counts rows without an id by their place, while there are as many as on the screen", async () => {
        show(["x", "y"]);
        await remove(0);
        expect(change(["x", "y changed"])).toEqual(["y changed"]);
        expect(change(["y"])).toBeNull();
    });

    it.each([["inside the record", false, "r1"], ["of a related list", true, "c"]])("saves the row the form was opened with, when the rows %s change under it", async (_label, related, itemId) => {
        const showNow = show([a, b, c], related);
        const open = (item: unknown, index: number) => act(() => (seen.open as (item: unknown, index: number) => void)(item, index));
        open(c, 2);
        const d = { _id: "d" };
        showNow([b, c, d]);
        open(d, 2); // what the tables do when their rows change
        await act(async () => void (await (seen.form as UpdateCbFn)({ data: { title: "new" }, category: "", itemId: "" })));
        expect(updateCb).toHaveBeenCalledWith(expect.objectContaining({ itemId, activeRow: c, activeCount: 3 }));
    });

    it.each([["inside the record", false, "r1"], ["of a related list", true, "a"]])("saves a change that waited to its own row %s, when another row is open by then", async (_label, related, itemId) => {
        show([a, b], related);
        const open = (item: unknown, index: number) => act(() => (seen.open as (item: unknown, index: number) => void)(item, index));
        open(a, 0);
        const waiting = seen.form as UpdateCbFn;
        act(() => (seen.close as () => void)());
        open(b, 1);
        await act(async () => void (await waiting({ data: { title: "new" }, category: "", itemId: "" })));
        expect(updateCb).toHaveBeenCalledWith(expect.objectContaining({ itemId, activeRow: a }));
        await act(async () => void (await (seen.form as UpdateCbFn)({ data: {}, category: "", itemId: "" })));
        expect(updateCb).toHaveBeenLastCalledWith(expect.objectContaining({ activeRow: b }));
    });

    it("adds a row to whatever is saved", async () => {
        show([a]);
        await act(() => (seen.add as (item: unknown) => Promise<void>)("d"));
        expect(change([b, c])).toEqual([b, c, "d"]);
    });
});

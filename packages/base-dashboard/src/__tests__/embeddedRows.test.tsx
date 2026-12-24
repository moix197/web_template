/** Rows kept inside a record: moving, deleting and adding change the rows saved last, not the ones somebody happened to see. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import React from "react";
import type { UpdateCbFn } from "../types/updateCb";

type RowChange = (row: { index: number; itemName: string }, direction?: "up" | "down") => Promise<void>;
const seen = vi.hoisted(() => ({ deleteRow: null as unknown, moveRow: null as unknown, add: null as unknown }));

vi.mock("@moix197/base-ui", async () => {
    const none = () => null;
    const list = ({ deleteItemCb, moveItemCb }: { deleteItemCb?: unknown; moveItemCb?: unknown }) => {
        Object.assign(seen, { deleteRow: deleteItemCb, moveRow: moveItemCb });
        return null;
    };
    return {
        TableHover: list, StackedList: list, TimelineList: list,
        LoadingCont: none, SolidButton: none, DropdownButton: none, HoverTooltip: none,
        postCall: vi.fn(), groupItems: () => [], columnDef: (column: unknown) => column,
        saveInOrder: (await import("@moix197/base-ui/src/hooks/saveInOrder")).saveInOrder,
    };
});
vi.mock("@moix197/forms/src/components/FormDrawer", () => ({ default: () => null }));
vi.mock("@moix197/forms/src/components/FormModal", () => ({
    default: ({ cb }: { cb: unknown }) => {
        seen.add = cb;
        return null;
    },
}));
vi.mock("@moix197/notifications", () => ({ useNotificationActions: () => ({ showNotification: vi.fn() }), notificationFromResponse: vi.fn() }));
vi.mock("../hooks/useTenantTimezone", () => ({ useTenantTimezone: () => "UTC" }));
vi.mock("../providers/DashboardDataContextProvider", () => ({ DashboardDataContext: React.createContext({ config: {} }) }));
vi.mock("../components/PersistentSection", () => ({
    PersistentSection: ({ children, headerContent }: { children?: React.ReactNode; headerContent?: React.ReactNode }) => <div>{headerContent}{children}</div>,
}));
vi.mock("../components/lists/arrayListHelpers", async (original) => ({ ...(await original<object>()), readCreatePermission: () => true }));

import { ArrayList } from "../components/lists/ArrayList";

const updateCb = vi.fn<UpdateCbFn>();
const row = (index: number) => ({ index, itemName: "parts" });
const change = (rows: string[]) => updateCb.mock.lastCall![0].changeRows!.change(rows);

beforeEach(() => {
    updateCb.mockReset().mockResolvedValue({ err: false });
    render(
        <ArrayList
            arrayListItem={{ name: "parts", itemsTable: { values: [{ key: "Title", value: "title" }] } }}
            existingValues={{ _id: "r1", title: "Not part of the change", parts: ["a", "b", "c"] }}
            formValues={[]}
            category="repairs"
            parentCategory=""
            sectionTitle="Parts"
            updateCb={updateCb}
            activeTenantId="t1"
        />,
    );
});

describe("rows inside a record", () => {
    it("deletes and moves the row in the saved list, and sends nothing else of the record", async () => {
        await act(() => (seen.deleteRow as RowChange)(row(0)));
        expect(updateCb).toHaveBeenCalledWith(expect.objectContaining({ itemId: "r1", data: { parts: ["b", "c"] } }));
        expect(change(["a", "b changed", "c"])).toEqual(["b changed", "c"]);

        await act(() => (seen.moveRow as RowChange)(row(0), "down"));
        expect(change(["a", "b changed", "c"])).toEqual(["b changed", "a", "c"]);
    });

    it("changes no row when the saved list has other rows than the screen", async () => {
        await act(() => (seen.deleteRow as RowChange)(row(0)));
        expect(change(["b", "c"])).toBeNull();
    });

    it("counts a double click once", async () => {
        await act(async () => void (await Promise.all([(seen.deleteRow as RowChange)(row(0)), (seen.deleteRow as RowChange)(row(0))])));
        expect(updateCb).toHaveBeenCalledTimes(1);
    });

    it("does not move a row past the ends", async () => {
        await act(() => (seen.moveRow as RowChange)(row(0), "up"));
        await act(() => (seen.moveRow as RowChange)(row(2), "down"));
        expect(updateCb).not.toHaveBeenCalled();
    });

    it("adds a row to whatever is saved", async () => {
        await act(() => (seen.add as (item: unknown) => Promise<void>)("d"));
        expect(change(["b changed"])).toEqual(["b changed", "d"]);
    });
});

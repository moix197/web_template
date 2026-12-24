import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import React from "react";
import { makeDashboardConfig } from "./testConfigs";

const seen = vi.hoisted(() => ({ config: {} as Record<string, unknown>, deleteItemCb: [] as unknown[] }));

vi.mock("@moix197/base-ui", () => {
    const list = (props: { deleteItemCb?: unknown }) => {
        seen.deleteItemCb.push(props.deleteItemCb);
        return null;
    };
    const none = () => null;
    return {
        TableHover: list,
        StackedList: list,
        TimelineList: list,
        LoadingCont: none,
        SolidButton: none,
        DropdownButton: none,
        HoverTooltip: none,
        postCall: vi.fn(),
        mergeObjects: vi.fn(),
        groupItems: () => [],
        columnDef: (column: unknown) => column,
    };
});
vi.mock("@moix197/forms/src/components/FormDrawer", () => ({ default: () => null }));
vi.mock("@moix197/forms/src/components/FormModal", () => ({ default: () => null }));
vi.mock("@moix197/notifications", () => ({
    useNotificationActions: () => ({ showNotification: vi.fn() }),
    notificationFromResponse: (value: unknown) => value,
}));
vi.mock("../hooks/useTenantTimezone", () => ({ useTenantTimezone: () => "UTC" }));
vi.mock("../providers/DashboardDataContextProvider", () => ({
    DashboardDataContext: React.createContext({
        get config() {
            return seen.config;
        },
    }),
}));
vi.mock("../components/PersistentSection", () => ({
    PersistentSection: (props: { children?: React.ReactNode }) => <div>{props.children}</div>,
}));

import * as arrayListModule from "../components/lists/ArrayList";

const ArrayList = arrayListModule.ArrayList;

function renderList(preventDelete: boolean) {
    seen.config = {
        transactions: { ...makeDashboardConfig("transactions", {}), ...(preventDelete ? { preventDelete: true } : {}) },
    };
    render(
        <ArrayList
            arrayListItem={{ name: "transactions", itemsTable: { values: [{ key: "ID", value: "transactionId" }] } }}
            existingValues={[{ _id: "t1", transactionId: "x" }]}
            formValues={[]}
            category="transactions"
            parentCategory="invoices"
            sectionTitle="Transactions"
            isRelated
            updateCb={vi.fn()}
            activeTenantId="tenant1"
        />,
    );
}

beforeEach(() => {
    seen.deleteItemCb.length = 0;
});

describe("ArrayList delete button", () => {
    it("is not offered for related records that are kept", () => {
        renderList(true);
        expect(seen.deleteItemCb.length).toBeGreaterThan(0);
        expect(seen.deleteItemCb.every((cb) => cb === undefined)).toBe(true);
    });

    it("stays for other related items", () => {
        renderList(false);
        expect(seen.deleteItemCb.some((cb) => typeof cb === "function")).toBe(true);
    });
});

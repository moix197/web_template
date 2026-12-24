import { describe, it, expect } from "vitest";
import {
    EMPTY_VALUES,
    isDeletePrevented,
    readCreatePermission,
    readTableRows,
} from "../components/lists/arrayListHelpers";
import type { DashboardConfigMap } from "../types/sections.types";

function makeConfig(entry: unknown): DashboardConfigMap {
    return { contacts: entry } as DashboardConfigMap;
}

describe("readCreatePermission", () => {
    it("reads perm[category].create", () => {
        const config = makeConfig({ perm: { contacts: { create: true } } });
        expect(readCreatePermission(config, "contacts")).toBe(true);
    });

    it("does not throw when perm is missing", () => {
        expect(readCreatePermission(makeConfig({}), "contacts")).toBeUndefined();
    });

    it("does not throw when perm has no entry for the category", () => {
        const config = makeConfig({ perm: { other: { create: true } } });
        expect(readCreatePermission(config, "contacts")).toBeUndefined();
    });

    it("is undefined for an unknown category", () => {
        expect(readCreatePermission({}, "contacts")).toBeUndefined();
    });
});

describe("readTableRows", () => {
    it("returns the rows of a list", () => {
        const rows = [{ _id: "1" }];
        expect(readTableRows(rows)).toBe(rows);
    });

    it("returns an empty list when the array field is missing", () => {
        expect(readTableRows(EMPTY_VALUES)).toEqual([]);
        expect(readTableRows(undefined)).toEqual([]);
    });
});

describe("isDeletePrevented", () => {
    it("is true only for a category whose records are kept", () => {
        expect(isDeletePrevented(makeConfig({ preventDelete: true }), "contacts")).toBe(true);
        expect(isDeletePrevented(makeConfig({}), "contacts")).toBe(false);
        expect(isDeletePrevented({}, "contacts")).toBe(false);
    });
});

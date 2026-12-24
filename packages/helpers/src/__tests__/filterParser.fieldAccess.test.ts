import { describe, it, expect } from "vitest";
import { parseFiltersAndSort, getDeclaredCategoryFields } from "../filterParser";

// Regression: restricted roles could filter/sort on fields outside their
// readable set and infer hidden values (e.g. regex-probe `salary`).
const cfg = {
    forms: {
        read: { values: [{ name: "title" }, { name: "salary" }] },
        update: { values: [{ name: "notes" }], fieldList: [{ name: "assignees" }] },
    },
};
const access = { readable: new Set(["title"]), declared: getDeclaredCategoryFields(cfg) };
const parse = (filters: Record<string, unknown>) =>
    parseFiltersAndSort(JSON.stringify(filters), undefined, access);

describe("getDeclaredCategoryFields", () => {
    it("collects field roots from every form list", () => {
        expect([...getDeclaredCategoryFields(cfg)].sort()).toEqual(
            ["assignees", "notes", "salary", "title"],
        );
        expect(getDeclaredCategoryFields(undefined).size).toBe(0);
    });
});

describe("parseFiltersAndSort with fieldAccess", () => {
    it("drops filters on declared fields the caller can't read", () => {
        const { filterQuery } = parse({ salary: "9", notes: "x", "assignees.role": "lead" });
        expect(filterQuery).toEqual({});
    });

    it("drops sorting on unreadable fields", () => {
        expect(parse({ _sort: "salary", _order: "desc" }).sortObject).toEqual({});
        expect(parse({ _sort: "scopeId" }).sortObject).toEqual({});
    });

    it("keeps readable fields and system keys", () => {
        const { filterQuery, sortObject } = parse({
            title: "Hello",
            _id: "64b000000000000000000001",
            _sort: "createdAt",
            _order: "desc",
        });
        expect(filterQuery).toEqual({
            title: { $regex: "Hello", $options: "i" },
            _id: "64b000000000000000000001",
        });
        expect(sortObject).toEqual({ createdAt: -1 });
    });

    it("allows undeclared reference keys as exact match only", () => {
        const { filterQuery } = parse({
            scope: "projects",
            scopeId: "64b000000000000000000002",
            "assigneesX.subjectId": ["a", "b"],
            createdBy: { $regex: "^a" },
        });
        expect(filterQuery).toEqual({
            scope: "projects",
            scopeId: "64b000000000000000000002",
            "assigneesX.subjectId": { $in: ["a", "b"] },
        });
    });

    it("drops private fields, also as an exact match, unless the caller may read them", () => {
        const contacts = { data: { privateFields: ["taxId", "vendorProfile"] }, forms: { read: { values: [{ name: "title" }] } } };
        const declared = getDeclaredCategoryFields(contacts);
        const hidden = JSON.stringify({ taxId: "20-1", "vendorProfile.blocked": true, _sort: "taxId" });
        const { filterQuery, sortObject } = parseFiltersAndSort(hidden, undefined, { readable: ["title"], declared });
        expect({ filterQuery, sortObject }).toEqual({ filterQuery: {}, sortObject: {} });
        expect(parseFiltersAndSort('{"taxId":"20"}', undefined, { readable: ["taxId"], declared }).filterQuery).toEqual({ taxId: { $regex: "20", $options: "i" } });
    });

    it("is unchanged without fieldAccess", () => {
        const { filterQuery } = parseFiltersAndSort(JSON.stringify({ salary: "9" }));
        expect(filterQuery).toEqual({ salary: { $regex: "9", $options: "i" } });
    });
});

import { describe, it, expect } from "vitest";
import {
    parseFiltersAndSort,
    sanitizeEqualityFilter,
    scopeFilterToTenant,
    escapeRegex,
    MAX_REGEX_FILTER_LENGTH,
} from "../filterParser";

const TENANT = "64b7f0c2a1b2c3d4e5f60718";
const OTHER_TENANT = "aaaaaaaaaaaaaaaaaaaaaaaa";

describe("parseFiltersAndSort (security)", () => {
    it("ignores operator keys like $where and $or", () => {
        const { filterQuery } = parseFiltersAndSort(
            JSON.stringify({ $where: "sleep(1000)", $or: ["a"], name: "x" }),
        );
        expect(Object.keys(filterQuery)).toEqual(["name"]);
    });

    it("ignores object values (no nested operator injection)", () => {
        const { filterQuery } = parseFiltersAndSort(
            JSON.stringify({ status: { $ne: null }, ids: [{ $gt: "" }] }),
        );
        expect(filterQuery).toEqual({});
    });

    it("escapes regex metacharacters in text filters", () => {
        const { filterQuery } = parseFiltersAndSort(JSON.stringify({ name: "(a+)+$" }));
        expect(filterQuery.name).toEqual({ $regex: String.raw`\(a\+\)\+\$`, $options: "i" });
        expect(new RegExp(filterQuery.name.$regex).test("(a+)+$")).toBe(true);
    });

    it("caps regex filter length", () => {
        const long = "x".repeat(MAX_REGEX_FILTER_LENGTH + 50);
        const { filterQuery } = parseFiltersAndSort(JSON.stringify({ name: long }));
        expect(filterQuery.name.$regex).toHaveLength(MAX_REGEX_FILTER_LENGTH);
    });

    it("ignores $-prefixed sort fields", () => {
        const { sortObject } = parseFiltersAndSort(JSON.stringify({ _sort: "$natural" }));
        expect(sortObject).toEqual({});
    });

    it("returns empty for non-object JSON", () => {
        expect(parseFiltersAndSort("[1,2]").filterQuery).toEqual({});
    });
});

describe("sanitizeEqualityFilter", () => {
    it("drops operator keys, prototype keys and object values", () => {
        const out = sanitizeEqualityFilter(
            '{"_id":"abc","$where":"1","__proto__":{"x":1},"tenantId":{"$ne":null},"n":2}',
        );
        expect(out).toEqual({ _id: "abc", n: 2 });
    });

    it("enforces the key allow-list", () => {
        expect(sanitizeEqualityFilter({ _id: "a", rootName: "b", tenantId: OTHER_TENANT }, ["_id", "rootName"]))
            .toEqual({ _id: "a", rootName: "b" });
    });

    it("returns {} for invalid JSON", () => {
        expect(sanitizeEqualityFilter("{not json")).toEqual({});
    });
});

describe("scopeFilterToTenant", () => {
    it("client filters can't override the server tenantId", () => {
        const { filterQuery } = parseFiltersAndSort(JSON.stringify({ tenantId: OTHER_TENANT }));
        const data = sanitizeEqualityFilter({ tenantId: OTHER_TENANT });
        expect(scopeFilterToTenant({ ...data, ...filterQuery }, TENANT).tenantId).toBe(TENANT);
    });

    it("throws without a tenant", () => {
        expect(() => scopeFilterToTenant({}, undefined)).toThrow();
        expect(() => scopeFilterToTenant({}, { $ne: null })).toThrow();
    });
});

describe("escapeRegex", () => {
    it("escapes all metacharacters", () => {
        const meta = ".*+?^${}()|[]\\";
        const expected = meta.split("").map((c) => "\\" + c).join("");
        expect(escapeRegex(meta)).toBe(expected);
    });
});

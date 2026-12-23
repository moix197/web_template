import { describe, expect, it } from "vitest";
import { DEFAULT_LIST_STATE, buildListBulkRequests, buildListFilters } from "@/lib/listPageRequests";

type ListConfig = NonNullable<Parameters<typeof buildListFilters>[0]>;
const makeConfig = (config: object = {}) => config as ListConfig;

describe("buildListFilters", () => {
    it("is empty for a plain list, so it shares the unfiltered cache slot", () => {
        expect(buildListFilters(makeConfig({ itemsTable: { values: ["title"] } }), DEFAULT_LIST_STATE)).toEqual({});
    });

    it("adds the types of non-text columns and the page size", () => {
        const config = makeConfig({
            itemsTable: { pageSize: 20, values: [{ value: "date", type: "date" }, { value: "x", type: "quickMenu" }] },
        });
        expect(buildListFilters(config, DEFAULT_LIST_STATE)).toEqual({
            _fieldTypes: { date: "date" },
            _limit: "20",
            _offset: "0",
        });
    });

    it("adds the URL's filters, sorting and date filter", () => {
        const state = { ...DEFAULT_LIST_STATE, filters: { title: "a" }, sortField: "title", sortOrder: "desc", dateFilter: "past" };
        expect(buildListFilters(undefined, state)).toEqual({
            title: "a",
            _sort: "title",
            _order: "desc",
            _dateFilter: "past",
        });
    });
});

describe("buildListBulkRequests", () => {
    it("asks once per category the row actions depend on, three at most", () => {
        const on = (category: string) => ({ disableCondition: { category } });
        const config = makeConfig({
            itemsTable: { customActions: [on("a"), on("a"), { disableCondition: [{ category: "b" }, { category: "c" }] }, on("d")] },
            filters: { allowFilterByMember: true },
        });
        expect(buildListBulkRequests(config, "main").map(({ category }) => category)).toEqual(["a", "b", "c", "userTenants", "main"]);
    });
});

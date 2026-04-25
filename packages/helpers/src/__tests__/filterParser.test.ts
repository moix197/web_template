import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { parseFiltersAndSort, resolveUpcomingConfig } from "../filterParser";

describe("parseFiltersAndSort — _dateFilter token (Phase 2)", () => {
    const FIXED_NOW = new Date("2026-04-24T12:00:00.000Z");

    let warnSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(FIXED_NOW);
        // Silence the expected console.warn calls for malformed-config branches
        warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        warnSpy.mockRestore();
        vi.useRealTimers();
    });

    it("upcoming mode with config injects $gte clause and ascending sort", () => {
        const { filterQuery, sortObject } = parseFiltersAndSort(
            JSON.stringify({ _dateFilter: "upcoming" }),
            { dateField: "eventDate" }
        );

        expect(filterQuery.$and).toEqual([
            { eventDate: { $gte: FIXED_NOW } },
        ]);
        expect(sortObject).toEqual({ eventDate: 1 });
    });

    it("past mode with config injects $lt clause and descending sort", () => {
        const { filterQuery, sortObject } = parseFiltersAndSort(
            JSON.stringify({ _dateFilter: "past" }),
            { dateField: "eventDate" }
        );

        expect(filterQuery.$and).toEqual([
            { eventDate: { $lt: FIXED_NOW } },
        ]);
        expect(sortObject).toEqual({ eventDate: -1 });
    });

    it("user-supplied _sort/_order wins over toggle-injected sort", () => {
        const { filterQuery, sortObject } = parseFiltersAndSort(
            JSON.stringify({
                _dateFilter: "upcoming",
                _sort: "title",
                _order: "desc",
            }),
            { dateField: "eventDate" }
        );

        expect(filterQuery.$and).toEqual([
            { eventDate: { $gte: FIXED_NOW } },
        ]);
        // User sort wins; the helper does NOT inject its default sort
        expect(sortObject).toEqual({ title: -1 });
        expect(sortObject).not.toHaveProperty("eventDate");
    });

    it("excludeStatuses adds a $nin status clause to the date-window clause", () => {
        const { filterQuery } = parseFiltersAndSort(
            JSON.stringify({ _dateFilter: "upcoming" }),
            {
                dateField: "eventDate",
                excludeStatuses: ["cancelled", "completed"],
            }
        );

        expect(filterQuery.$and).toEqual([
            {
                eventDate: { $gte: FIXED_NOW },
                status: { $nin: ["cancelled", "completed"] },
            },
        ]);
    });

    it("ignores _dateFilter when upcomingConfig is omitted (no clause, no throw, no warn)", () => {
        const { filterQuery, sortObject } = parseFiltersAndSort(
            JSON.stringify({ _dateFilter: "upcoming" })
        );

        expect(filterQuery).toEqual({});
        expect(sortObject).toEqual({});
        // Not opted in is the normal path — should NOT log a warning
        expect(warnSpy).not.toHaveBeenCalled();
    });

    it("ignores _dateFilter and warns when upcomingConfig.dateField is empty", () => {
        const { filterQuery, sortObject } = parseFiltersAndSort(
            JSON.stringify({ _dateFilter: "upcoming" }),
            { dateField: "" }
        );

        expect(filterQuery).toEqual({});
        expect(sortObject).toEqual({});
        // Misconfigured opt-in IS surfaced loudly
        expect(warnSpy).toHaveBeenCalledTimes(1);
    });

    it('silently ignores _dateFilter="all" (key stripped, no clause)', () => {
        const { filterQuery, sortObject } = parseFiltersAndSort(
            JSON.stringify({ _dateFilter: "all" }),
            { dateField: "eventDate" }
        );

        expect(filterQuery).toEqual({});
        expect(filterQuery).not.toHaveProperty("_dateFilter");
        expect(sortObject).toEqual({});
    });

    it("silently ignores arbitrary invalid _dateFilter values (key stripped)", () => {
        const { filterQuery, sortObject } = parseFiltersAndSort(
            JSON.stringify({ _dateFilter: "tomorrow" }),
            { dateField: "eventDate" }
        );

        expect(filterQuery).toEqual({});
        expect(filterQuery).not.toHaveProperty("_dateFilter");
        expect(sortObject).toEqual({});
    });

    it("strips _dateFilter from the final filterQuery (never reaches DB as raw field)", () => {
        const { filterQuery } = parseFiltersAndSort(
            JSON.stringify({ _dateFilter: "upcoming" }),
            { dateField: "eventDate" }
        );

        expect(filterQuery).not.toHaveProperty("_dateFilter");
    });

    it("preserves a user date-range filter on the same dateField via $and (no silent overwrite)", () => {
        const { filterQuery } = parseFiltersAndSort(
            JSON.stringify({
                eventDate: "2026-05-01",
                _fieldTypes: { eventDate: "date" },
                _dateFilter: "upcoming",
            }),
            { dateField: "eventDate" }
        );

        // User's date-range clause is still on the top level with exact
        // day boundaries from the _fieldTypes: "date" branch
        expect(filterQuery.eventDate).toEqual({
            $gte: new Date("2026-05-01"),
            $lt: new Date("2026-05-02"),
        });

        // Helper's clause is preserved under $and (no clobber)
        expect(filterQuery.$and).toEqual([
            { eventDate: { $gte: FIXED_NOW } },
        ]);
    });

    it("does not inject any clause when _dateFilter is absent", () => {
        const { filterQuery, sortObject } = parseFiltersAndSort(
            JSON.stringify({ name: "Alice" }),
            { dateField: "eventDate" }
        );

        expect(filterQuery).not.toHaveProperty("$and");
        expect(filterQuery).toEqual({
            name: { $regex: "Alice", $options: "i" },
        });
        expect(sortObject).toEqual({});
    });

    // The strict `=== "upcoming"` / `=== "past"` guard means any non-string
    // value (number, array, object) is silently ignored — even when the
    // category IS opted in. The well-formed-config + invalid-value path
    // does NOT warn (only malformed config does).

    it("silently ignores _dateFilter as a number (no warn, no clause)", () => {
        const { filterQuery, sortObject } = parseFiltersAndSort(
            JSON.stringify({ _dateFilter: 42 }),
            { dateField: "eventDate" }
        );

        expect(filterQuery).toEqual({});
        expect(filterQuery).not.toHaveProperty("$and");
        expect(filterQuery).not.toHaveProperty("_dateFilter");
        expect(sortObject).toEqual({});
        expect(warnSpy).not.toHaveBeenCalled();
    });

    it("silently ignores _dateFilter as an array (no warn, no clause)", () => {
        const { filterQuery, sortObject } = parseFiltersAndSort(
            JSON.stringify({ _dateFilter: ["upcoming"] }),
            { dateField: "eventDate" }
        );

        expect(filterQuery).toEqual({});
        expect(filterQuery).not.toHaveProperty("$and");
        expect(filterQuery).not.toHaveProperty("_dateFilter");
        expect(sortObject).toEqual({});
        expect(warnSpy).not.toHaveBeenCalled();
    });

    it("silently ignores _dateFilter as an object (no warn, no clause)", () => {
        const { filterQuery, sortObject } = parseFiltersAndSort(
            JSON.stringify({ _dateFilter: { mode: "upcoming" } }),
            { dateField: "eventDate" }
        );

        expect(filterQuery).toEqual({});
        expect(filterQuery).not.toHaveProperty("$and");
        expect(filterQuery).not.toHaveProperty("_dateFilter");
        expect(sortObject).toEqual({});
        expect(warnSpy).not.toHaveBeenCalled();
    });
});

describe("resolveUpcomingConfig", () => {
    let warnSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        warnSpy.mockRestore();
    });

    it("returns undefined silently when cfgForCat is undefined", () => {
        expect(resolveUpcomingConfig(undefined, "weddings")).toBeUndefined();
        expect(warnSpy).not.toHaveBeenCalled();
    });

    it("returns undefined silently when cfgForCat.filters is absent", () => {
        expect(
            resolveUpcomingConfig({ data: { model: "Wedding" } }, "weddings"),
        ).toBeUndefined();
        expect(warnSpy).not.toHaveBeenCalled();
    });

    it("returns undefined silently when filters.upcoming is absent (not opted in)", () => {
        expect(
            resolveUpcomingConfig(
                { filters: { allowFilterByMember: true } },
                "videography_projects",
            ),
        ).toBeUndefined();
        expect(warnSpy).not.toHaveBeenCalled();
    });

    it("returns undefined and warns when dateField is an empty string", () => {
        expect(
            resolveUpcomingConfig(
                { filters: { upcoming: { dateField: "" } } },
                "weddings",
            ),
        ).toBeUndefined();
        expect(warnSpy).toHaveBeenCalledTimes(1);
        expect(warnSpy.mock.calls[0][0]).toContain("weddings");
    });

    it("returns undefined and warns when dateField is a number", () => {
        expect(
            resolveUpcomingConfig(
                { filters: { upcoming: { dateField: 42 } } },
                "weddings",
            ),
        ).toBeUndefined();
        expect(warnSpy).toHaveBeenCalledTimes(1);
        expect(warnSpy.mock.calls[0][0]).toContain("weddings");
    });

    it("returns undefined and warns when dateField is null", () => {
        expect(
            resolveUpcomingConfig(
                { filters: { upcoming: { dateField: null } } },
                "weddings",
            ),
        ).toBeUndefined();
        expect(warnSpy).toHaveBeenCalledTimes(1);
        expect(warnSpy.mock.calls[0][0]).toContain("weddings");
    });

    it("returns the upcoming config object when valid (reference equality)", () => {
        const upcoming = {
            dateField: "eventDate",
            excludeStatuses: ["cancelled", "completed"],
        };
        const result = resolveUpcomingConfig(
            { filters: { upcoming } },
            "videography_projects",
        );

        // Pass-through: returns the same object reference, no copy
        expect(result).toBe(upcoming);
        expect(warnSpy).not.toHaveBeenCalled();
    });

    it("returns the upcoming config object when valid without excludeStatuses", () => {
        const result = resolveUpcomingConfig(
            { filters: { upcoming: { dateField: "eventDate" } } },
            "weddings",
        );

        expect(result).toEqual({ dateField: "eventDate" });
        expect(warnSpy).not.toHaveBeenCalled();
    });
});

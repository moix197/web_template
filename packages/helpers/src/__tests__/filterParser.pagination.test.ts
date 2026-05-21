import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { parseFiltersAndSort } from "../filterParser";

/**
 * Phase 2 — `_limit` / `_offset` reserved tokens.
 *
 * Verifies the four contract guarantees of the parser change:
 *   1. Coercion: invalid / out-of-range values fall through as `undefined`.
 *   2. Asymmetry: `0` is invalid for `_limit` but valid for `_offset`.
 *   3. Exclusion: both tokens are stripped from `filterQuery`.
 *   4. No regression: existing tokens (`_sort`, `_order`, `_dateFilter`,
 *      `_fieldTypes`) keep their pre-pagination behavior.
 */
describe("parseFiltersAndSort — _limit / _offset reserved tokens (Phase 2)", () => {
    let warnSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        // Silence the "Invalid filters format" warn from the JSON.parse catch
        // path; none of these tests exercise that path but the spy keeps the
        // suite output clean if a fixture is ever malformed.
        warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        warnSpy.mockRestore();
    });

    it("_limit/_offset absent: limit and skip are undefined on result", () => {
        const result = parseFiltersAndSort(JSON.stringify({ name: "Alice" }));

        expect(result.limit).toBeUndefined();
        expect(result.skip).toBeUndefined();
    });

    it("_limit=10: limit is 10, not present in filterQuery", () => {
        const result = parseFiltersAndSort(JSON.stringify({ _limit: 10 }));

        expect(result.limit).toBe(10);
        expect(result.skip).toBeUndefined();
        expect(result.filterQuery).not.toHaveProperty("_limit");
    });

    it("_offset=20: skip is 20, not present in filterQuery", () => {
        const result = parseFiltersAndSort(JSON.stringify({ _offset: 20 }));

        expect(result.skip).toBe(20);
        expect(result.limit).toBeUndefined();
        expect(result.filterQuery).not.toHaveProperty("_offset");
    });

    it("_limit=0: limit is undefined (coerced away — page size of zero is meaningless)", () => {
        const result = parseFiltersAndSort(JSON.stringify({ _limit: 0 }));

        expect(result.limit).toBeUndefined();
        expect(result.filterQuery).not.toHaveProperty("_limit");
    });

    it("_limit=-5: limit is undefined (negative coerced away)", () => {
        const result = parseFiltersAndSort(JSON.stringify({ _limit: -5 }));

        expect(result.limit).toBeUndefined();
        expect(result.filterQuery).not.toHaveProperty("_limit");
    });

    it("_limit=abc: limit is undefined (NaN coercion)", () => {
        const result = parseFiltersAndSort(JSON.stringify({ _limit: "abc" }));

        expect(result.limit).toBeUndefined();
        expect(result.filterQuery).not.toHaveProperty("_limit");
    });

    it("_offset=0: skip is 0 (valid first-page marker — distinct from undefined)", () => {
        const result = parseFiltersAndSort(JSON.stringify({ _offset: 0 }));

        // Asymmetry with _limit: zero is a legitimate offset value.
        // The DB layer treats skip:0 as a no-op via its own `> 0` guard, but
        // the parser must surface it so callers know the page position.
        expect(result.skip).toBe(0);
        expect(result.filterQuery).not.toHaveProperty("_offset");
    });

    it("_offset=-1: skip is undefined (negative coerced away)", () => {
        const result = parseFiltersAndSort(JSON.stringify({ _offset: -1 }));

        expect(result.skip).toBeUndefined();
        expect(result.filterQuery).not.toHaveProperty("_offset");
    });

    it("_offset=xyz: skip is undefined (NaN coercion)", () => {
        const result = parseFiltersAndSort(JSON.stringify({ _offset: "xyz" }));

        expect(result.skip).toBeUndefined();
        expect(result.filterQuery).not.toHaveProperty("_offset");
    });

    it("both _limit and _offset present: both returned and both stripped from filterQuery", () => {
        const result = parseFiltersAndSort(
            JSON.stringify({ _limit: 25, _offset: 50, name: "Alice" })
        );

        expect(result.limit).toBe(25);
        expect(result.skip).toBe(50);
        expect(result.filterQuery).not.toHaveProperty("_limit");
        expect(result.filterQuery).not.toHaveProperty("_offset");
        // Sanity check: real filter fields still get their normal handling.
        expect(result.filterQuery).toEqual({
            name: { $regex: "Alice", $options: "i" },
        });
    });

    it("string-form _limit/_offset (URL params arrive as strings) coerce identically", () => {
        const result = parseFiltersAndSort(
            JSON.stringify({ _limit: "25", _offset: "50" })
        );

        expect(result.limit).toBe(25);
        expect(result.skip).toBe(50);
    });

    it("existing _sort / _order / _fieldTypes behavior unchanged when pagination tokens are absent (regression guard)", () => {
        const result = parseFiltersAndSort(
            JSON.stringify({
                _sort: "createdAt",
                _order: "desc",
                _fieldTypes: { dueAt: "date" },
                dueAt: "2026-05-01",
                name: "Alice",
            })
        );

        expect(result.sortObject).toEqual({ createdAt: -1 });
        expect(result.filterQuery).toEqual({
            name: { $regex: "Alice", $options: "i" },
            dueAt: {
                $gte: new Date("2026-05-01"),
                $lt: new Date("2026-05-02"),
            },
        });
        // Pagination fields are absent — no side effect on existing tokens.
        expect(result.limit).toBeUndefined();
        expect(result.skip).toBeUndefined();
    });

    it("existing _dateFilter behavior unchanged when pagination tokens are present (regression guard)", () => {
        const FIXED_NOW = new Date("2026-04-24T12:00:00.000Z");
        vi.useFakeTimers();
        vi.setSystemTime(FIXED_NOW);

        try {
            const result = parseFiltersAndSort(
                JSON.stringify({
                    _dateFilter: "upcoming",
                    _limit: 10,
                    _offset: 20,
                }),
                { dateField: "eventDate" }
            );

            // _dateFilter clause still injected, sort still applied.
            expect(result.filterQuery.$and).toEqual([
                { eventDate: { $gte: FIXED_NOW } },
            ]);
            expect(result.sortObject).toEqual({ eventDate: 1 });
            // Pagination fields surfaced alongside.
            expect(result.limit).toBe(10);
            expect(result.skip).toBe(20);
            // None of the reserved tokens leaked into filterQuery.
            expect(result.filterQuery).not.toHaveProperty("_dateFilter");
            expect(result.filterQuery).not.toHaveProperty("_limit");
            expect(result.filterQuery).not.toHaveProperty("_offset");
        } finally {
            vi.useRealTimers();
        }
    });
});

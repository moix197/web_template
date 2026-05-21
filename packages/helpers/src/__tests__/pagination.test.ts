import { describe, it, expect } from "vitest";
import {
	parsePageOffset,
	previousOffset,
	shouldShowPagerControls,
} from "../pagination";

/**
 * Phase 4 — pure pagination math.
 *
 * Pinned contract:
 *   - `parsePageOffset` always returns a safe non-negative integer.
 *   - `previousOffset` clamps at zero so it can power both the Prev button
 *     and the exact-multiple snap-back effect.
 */
describe("parsePageOffset", () => {
	it("null → 0", () => {
		expect(parsePageOffset(null)).toBe(0);
	});

	it("'0' → 0", () => {
		expect(parsePageOffset("0")).toBe(0);
	});

	it("'25' → 25", () => {
		expect(parsePageOffset("25")).toBe(25);
	});

	it("'-5' → 0 (negative coerced)", () => {
		expect(parsePageOffset("-5")).toBe(0);
	});

	it("'abc' → 0 (NaN coerced)", () => {
		expect(parsePageOffset("abc")).toBe(0);
	});

	it("'' → 0 (empty string)", () => {
		expect(parsePageOffset("")).toBe(0);
	});

	it("'25.7' → 25 (parseInt truncates)", () => {
		expect(parsePageOffset("25.7")).toBe(25);
	});
});

describe("previousOffset", () => {
	it("(0, 25) → 0 (already at start, clamped)", () => {
		expect(previousOffset(0, 25)).toBe(0);
	});

	it("(25, 25) → 0", () => {
		expect(previousOffset(25, 25)).toBe(0);
	});

	it("(50, 25) → 25", () => {
		expect(previousOffset(50, 25)).toBe(25);
	});

	it("(10, 25) → 0 (clamp on underflow)", () => {
		expect(previousOffset(10, 25)).toBe(0);
	});

	it("handles non-multiple positions: (30, 25) → 5", () => {
		expect(previousOffset(30, 25)).toBe(5);
	});
});

/**
 * Phase 6.5 — hide-rule for the Prev/Next pager controls.
 *
 * Pure function of `(pageSize, currentOffset, displayDataLength)`. The
 * `displayDataLength: null` argument represents the mid-fetch state where
 * `displayData` is not yet populated; on page 0 that resolves to "not full",
 * past page 0 the offset alone keeps controls visible.
 */
describe("shouldShowPagerControls", () => {
	it("pageSize undefined → false (non-paginated category)", () => {
		expect(shouldShowPagerControls(undefined, 0, 5)).toBe(false);
	});

	it("pageSize 0 → false (zero is falsy, treated as not configured)", () => {
		expect(shouldShowPagerControls(0, 0, 5)).toBe(false);
	});

	it("paginated, page 0, length < pageSize → false (single-page case)", () => {
		expect(shouldShowPagerControls(25, 0, 10)).toBe(false);
	});

	it("paginated, page 0, length === pageSize → true (full first page, might be more)", () => {
		expect(shouldShowPagerControls(25, 0, 25)).toBe(true);
	});

	it("paginated, page 0, length > pageSize → true (defensive >= branch)", () => {
		expect(shouldShowPagerControls(25, 0, 30)).toBe(true);
	});

	it("paginated, page 0, length null → false (initial mid-fetch)", () => {
		expect(shouldShowPagerControls(25, 0, null)).toBe(false);
	});

	it("paginated, page > 0, length < pageSize → true (final short page)", () => {
		expect(shouldShowPagerControls(25, 50, 7)).toBe(true);
	});

	it("paginated, page > 0, length === pageSize → true (full mid-collection page)", () => {
		expect(shouldShowPagerControls(25, 50, 25)).toBe(true);
	});

	it("paginated, page > 0, length 0 → true (out-of-range URL, snap-back firing)", () => {
		expect(shouldShowPagerControls(25, 50, 0)).toBe(true);
	});
});

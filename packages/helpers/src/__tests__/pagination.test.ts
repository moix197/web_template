import { describe, it, expect } from "vitest";
import { parsePageOffset, previousOffset } from "../pagination";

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

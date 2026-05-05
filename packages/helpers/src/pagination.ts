/**
 * Pure pagination math for URL-driven page navigation.
 *
 * `parsePageOffset` coerces the raw `_offset` URL param into a safe
 * non-negative integer. `previousOffset` computes the prior page's offset,
 * clamping at zero so it can be reused for both the Prev button and the
 * exact-multiple snap-back effect.
 *
 * Both functions are pure and have no DOM/React/Mongo dependencies.
 */

export function parsePageOffset(raw: string | null): number {
	if (raw === null) return 0;
	const parsed = parseInt(raw, 10);
	if (Number.isNaN(parsed) || parsed < 0) return 0;
	return parsed;
}

export function previousOffset(currentOffset: number, pageSize: number): number {
	return Math.max(0, currentOffset - pageSize);
}

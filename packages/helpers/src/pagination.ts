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

/**
 * Decide whether the Prev/Next pager controls should be visible.
 *
 * Pure function of `(pageSize, currentOffset, displayDataLength)` — extracted
 * from the dashboard category page so the hide-rule math is unit-testable.
 *
 * `displayDataLength: null` represents the mid-fetch state where the data
 * array is not yet populated. On page 0 mid-fetch this returns `false`
 * (avoids a flash of controls before the first response arrives); past
 * page 0 the offset alone forces controls visible so Prev stays reachable.
 *
 * The `>=` comparison against `pageSize` is defensive — Mongo's
 * `.limit(pageSize)` cannot return more rows than asked today, but `>=`
 * keeps controls visible if a future change ever does.
 */
export function shouldShowPagerControls(
	pageSize: number | undefined,
	currentOffset: number,
	displayDataLength: number | null,
): boolean {
	if (!pageSize) return false;
	if (currentOffset > 0) return true;
	if (displayDataLength !== null && displayDataLength >= pageSize) return true;
	return false;
}

import type { UserPreferences } from "./userPreferencesDefaults";

/**
 * Sparse patch for a single box state.
 *
 * - `{ path, value: false }` → store the closed state (`false`) at the key.
 * - `{ path, unset: true }`  → remove the key entirely (open = key absent).
 *
 * The default-open state is implicit: only deviations from open (i.e. closed
 * boxes) are ever stored, so the value is always `false` — `true` is never
 * written. Re-opening removes the key rather than storing `true`.
 */
export type BoxPatch =
    | { path: string; value: false; unset?: never }
    | { path: string; unset: true; value?: never };

/**
 * Returns the persisted open/closed state for a given box.
 *
 * Defaults to `true` (open) when the key is absent — consistent with
 * `SectionBorder`'s `defaultExpanded={true}` default.
 *
 * @param preferences  The resolved preferences object (or DEFAULT_PREFERENCES).
 * @param boxId        The sectionId used to key the box state.
 */
export function getBoxState(
    preferences: UserPreferences,
    boxId: string,
): boolean {
    const stored = preferences.boxes[boxId];
    return stored === undefined ? true : stored;
}

/**
 * Builds a sparse {@link BoxPatch} for a single box state update.
 *
 * Sparse storage: only closed boxes are persisted. Closing a box stores
 * `false`; re-opening a box removes the key (open is the implicit default).
 * `true` is never written.
 *
 * @param sectionId  The sectionId that identifies the box.
 * @param closed     `true` = closed (store `false`); `false` = open (unset key).
 */
export function buildBoxPatch(sectionId: string, closed: boolean): BoxPatch {
    const path = `boxes.${sectionId}`;
    return closed
        ? { path, value: false as const }
        : { path, unset: true as const };
}

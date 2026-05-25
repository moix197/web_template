import type { UserPreferences } from "./userPreferencesDefaults";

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
 * Builds the dot-notation patch path for a single box state update.
 *
 * The returned object maps the dot-notation key `"boxes.<boxId>"` to the
 * given state so callers can pass it directly to `updatePreference`.
 *
 * @param boxId  The sectionId that identifies the box.
 * @param state  `true` = open, `false` = closed.
 */
export function buildBoxPatch(
    boxId: string,
    state: boolean,
): { path: string; value: boolean } {
    return { path: `boxes.${boxId}`, value: state };
}

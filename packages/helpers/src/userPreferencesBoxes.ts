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
 * Generalised preference patch — a superset of {@link BoxPatch}.
 *
 * Unlike `BoxPatch` (which can only store `false` at a `boxes.<id>` path),
 * a `PreferencePatch` can set an arbitrary scalar value at any dot-notation
 * path (e.g. `{ path: "theme", value: "dark" }`) or unset a key.
 *
 * - `{ path, value }`      → set the value at the path.
 * - `{ path, unset: true }` → remove the key entirely.
 */
export type PreferencePatch =
    | { path: string; value: unknown; unset?: never }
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

/**
 * Builds a {@link PreferencePatch} that sets a scalar value at a dot-notation
 * path. Used for scalar preferences such as `theme` and `locale`.
 *
 * @example
 * buildScalarPatch("theme", "dark")  // → { path: "theme", value: "dark" }
 * buildScalarPatch("locale", "es")   // → { path: "locale", value: "es" }
 *
 * @param path   The dot-notation path to set (e.g. `"theme"`, `"locale"`).
 * @param value  The value to store at the path.
 */
export function buildScalarPatch(path: string, value: unknown): PreferencePatch {
    return { path, value };
}

/**
 * Translates a BasicForm per-field partial object (update mode) into a sparse
 * {@link PreferencePatch} relative to the stored preferences object.
 *
 * BasicForm in `operationType="update"` invokes its `cb` once per changed
 * field with a partial keyed by the field's dot-path name. The exact shape
 * depends on the input component:
 *   - `InputSelect` emits a FLAT dot-path key — `{ "preferences.theme": "dark" }`.
 *   - text/date inputs (via `setNestedValue`) emit a NESTED object —
 *     `{ preferences: { theme: "dark" } }`.
 * Both encode the same logical path. This adapter flattens either shape to its
 * leaf dot-path, finds the leaf under the `preferences` namespace, and strips
 * the leading `preferences.` so the result is relative to the inner
 * preferences object (what `updatePreference` expects):
 * `{ path: "theme", value: "dark" }`. Top-level keys outside `preferences`
 * (e.g. tenant-scoping fields) are ignored.
 *
 * Returns `null` when the partial carries no `preferences.<leaf>` value
 * (defensive — the caller skips the write).
 *
 * @param formData  The per-field partial object passed to the BasicForm `cb`.
 */
export function buildPreferencePatchFromFormData(
    formData: Record<string, unknown>,
): PreferencePatch | null {
    const prefix = "preferences.";
    for (const [path, value] of flattenToLeaves(formData, "")) {
        if (path.startsWith(prefix)) {
            return { path: path.slice(prefix.length), value };
        }
    }
    return null;
}

/**
 * Flattens an object to `[dotPath, value]` leaf tuples. Recurses into plain
 * nested objects; keys that already contain dots are kept verbatim as path
 * segments. So both `{ "preferences.theme": "dark" }` (flat — InputSelect) and
 * `{ preferences: { theme: "dark" } }` (nested — text inputs) flatten to the
 * same `["preferences.theme", "dark"]`.
 */
function flattenToLeaves(
    obj: Record<string, unknown>,
    prefix: string,
): [string, unknown][] {
    const out: [string, unknown][] = [];
    for (const [key, value] of Object.entries(obj)) {
        const path = prefix ? `${prefix}.${key}` : key;
        if (value !== null && typeof value === "object" && !Array.isArray(value)) {
            out.push(...flattenToLeaves(value as Record<string, unknown>, path));
        } else {
            out.push([path, value]);
        }
    }
    return out;
}

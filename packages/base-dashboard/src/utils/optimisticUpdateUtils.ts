/**
 * Pure utility functions for config-driven optimistic updates.
 *
 * These functions have zero side effects and no imports from app-level code.
 * They are consumed by `useOptimisticUpdate` (Phase 3) and tested in isolation.
 */

/**
 * Removes transient client-side keys (prefixed with `_`) from a patch object
 * before dispatching it to the API. This prevents keys like `_isPending` from
 * leaking into the server payload.
 *
 * @example
 * ```ts
 * stripTransientFields({ name: "foo", _isPending: true, _localTs: 123 })
 * // => { name: "foo" }
 * ```
 */
export function stripTransientFields(
    patch: Record<string, unknown>,
): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(patch)) {
        if (!key.startsWith("_")) {
            result[key] = patch[key];
        }
    }
    return result;
}

/**
 * Merges a patch onto an existing cached item and marks the result as pending.
 * The returned object is a shallow copy — the original item is never mutated.
 *
 * @example
 * ```ts
 * buildOptimisticPatch({ id: "1", name: "old" }, { name: "new" })
 * // => { id: "1", name: "new", _isPending: true }
 * ```
 */
export function buildOptimisticPatch(
    existingItem: Record<string, unknown>,
    patch: Record<string, unknown>,
): Record<string, unknown> {
    return { ...existingItem, ...patch, _isPending: true };
}

/**
 * Builds a deterministic composite key for per-item version tracking and
 * debounce timer storage. Format: `category::id`.
 *
 * @example
 * ```ts
 * makeVersionKey("filterPresets", "abc123")
 * // => "filterPresets::abc123"
 * ```
 */
export function makeVersionKey(category: string, id: string): string {
    return `${category}::${id}`;
}

/**
 * Returns `true` when the API response belongs to an older version than the
 * current in-flight version, meaning it should be discarded as stale.
 *
 * @example
 * ```ts
 * shouldDiscardResponse(3, 2) // => true  (response is stale)
 * shouldDiscardResponse(3, 3) // => false (response is current)
 * shouldDiscardResponse(3, 4) // => false (response is newer — should not happen but is safe)
 * ```
 */
export function shouldDiscardResponse(
    currentVersion: number,
    responseVersion: number,
): boolean {
    return responseVersion < currentVersion;
}

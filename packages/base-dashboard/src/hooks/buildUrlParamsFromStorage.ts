import type { UrlParamSpecMap } from "./useUrlState";

/**
 * Pure helper that mirrors the localStorage-hydration logic from `useUrlState`'s
 * mount-time `useEffect`. Builds a `URLSearchParams` by reading each spec entry
 * that has a `localStorage` config from the injected storage accessor.
 *
 * **No React, no router, no global `window.localStorage` access** — the caller
 * injects a `getStorageValue` function so this helper is usable in both:
 * - `useUrlState` (passes `(key) => window.localStorage.getItem(key)`)
 * - the app's `buildCategoryHref` (side menu links)
 *
 * The accessor must return the stored text unparsed (not `getLocalStorage`, which
 * parses it: a record would then be skipped here).
 *
 * Rules (must stay in sync with `useUrlState`'s hydration `useEffect`):
 * - Spec entries without a `localStorage` config are never read.
 * - `null` or `""` values, raw or as stored JSON → skip (no param emitted).
 * - `kind: "record"` → JSON.parse; each non-empty entry key becomes a top-level
 *   URL param. Keys matching the spec's `reserved` list are excluded. Empty-string
 *   values are excluded.
 * - `kind: "int"` → parseInt; NaN → skip.
 * - `kind: "string"` | `kind: "enum"` → JSON-encoded in storage; unwrap via
 *   `JSON.parse` so the URL param is raw (`"all"`, not `'"all"'`). Legacy raw
 *   values (non-JSON) fall back to the raw string.
 */
export function buildUrlParamsFromStorage(
    spec: UrlParamSpecMap,
    getStorageValue: (key: string) => string | null,
): URLSearchParams {
    const params = new URLSearchParams();

    for (const [specKey, entry] of Object.entries(spec)) {
        if (!entry.localStorage) continue;

        const raw = getStorageValue(entry.localStorage.key);
        if (raw === null || raw === "") continue;

        const urlKey = entry.urlKey ?? specKey;

        try {
            if (entry.kind === "record") {
                const reserved = new Set(entry.reserved ?? []);
                const parsed: Record<string, unknown> = JSON.parse(raw);
                for (const [k, v] of Object.entries(parsed)) {
                    if (reserved.has(k)) continue;
                    const strVal = v !== null && v !== undefined ? String(v) : "";
                    if (strVal !== "") {
                        params.set(k, strVal);
                    }
                }
            } else if (entry.kind === "int") {
                const parsed = parseInt(raw, 10);
                if (!isNaN(parsed)) {
                    params.set(urlKey, String(parsed));
                }
            } else {
                // "string" | "enum" — stored as JSON; unwrap before setting URL param so value is raw ("all", not '"all"').
                // Inner try handles legacy raw values (e.g. 'all' → JSON.parse throws → fall back to raw).
                let value: unknown = raw;
                try {
                    value = JSON.parse(raw);
                } catch {
                    // legacy raw value
                }
                // `""` / null: saved as "nothing chosen", so no param.
                if (value !== "" && value !== null) params.set(urlKey, String(value));
            }
        } catch {
            // Malformed JSON for record kind — skip this entry.
        }
    }

    return params;
}

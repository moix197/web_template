"use client";

import { useEffect, useMemo, useRef, useCallback } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { isRecord } from "@moix197/helpers";
import { buildUrlParamsFromStorage } from "./buildUrlParamsFromStorage";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Parse kind for a single URL parameter. */
export type UrlParamKind = "string" | "enum" | "int" | "record";

/** Configuration for one managed URL parameter. */
export interface UrlParamSpec<K extends UrlParamKind = UrlParamKind> {
    /** How the raw string from the URL is parsed. */
    kind: K;
    /**
     * The URL query-string key. Defaults to the spec object key if not
     * provided, but we keep it explicit for clarity.
     */
    urlKey?: string;
    /**
     * Default value returned when the URL key is absent or invalid.
     * For `kind: "int"` with `optional: true`, this field is ignored —
     * the hook returns `undefined` when the key is absent.
     */
    default?: string | number;
    /** `kind: "enum"` — allowed string values. */
    values?: string[];
    /** `kind: "int"` — minimum accepted integer (inclusive). */
    min?: number;
    /**
     * `kind: "int"` — when true, returns `undefined` (not `default`) when
     * the URL key is absent entirely.
     */
    optional?: boolean;
    /**
     * `kind: "record"` — URL keys that should be excluded from the returned
     * record (e.g. pagination tokens that live in the URL alongside filters).
     */
    reserved?: string[];
    /**
     * When this param changes, also set the listed params to their `default`
     * value in the same `router.replace` call.
     */
    resetOnChange?: string[];
    /**
     * Debounce writes to this param by N milliseconds. Non-debounced calls
     * (`set`, `clearFilters`, `applyBulk`) are never debounced regardless of
     * this field.
     */
    debounce?: number;
    /** Optional localStorage persistence config for this param. */
    localStorage?: {
        /** Key to read/write in `window.localStorage`. */
        key: string;
    };
}

/** A map of spec-key → UrlParamSpec that describes all managed URL params. */
export type UrlParamSpecMap = Record<string, UrlParamSpec>;

/** Derive the TypeScript value type for one UrlParamSpec. */
type ValueForSpec<S extends UrlParamSpec> =
    S["kind"] extends "int"
        ? S extends { optional: true }
            ? number | undefined
            : number
        : S["kind"] extends "enum"
          ? string
          : S["kind"] extends "record"
            ? Record<string, string>
            : string;

/**
 * A parsed param value (the read layer's output for any kind). `default`
 * may be a string or a number whatever the kind, so both appear.
 */
type UrlParamReadValue = string | number | undefined | Record<string, string>;

/**
 * A value written to a param: a scalar (`""`, `null` and `undefined` remove
 * the key) or, for `kind: "record"`, a map whose non-empty values become URL
 * keys (stringified).
 */
export type UrlParamWriteValue =
    | string
    | number
    | null
    | undefined
    | Readonly<Record<string, unknown>>;

/** Writes keyed by spec key. */
export type UrlParamUpdates<Spec extends UrlParamSpecMap> = Partial<
    Record<keyof Spec & string, UrlParamWriteValue>
>;

/** Derive the full values type from a spec map. */
export type ValuesFromSpec<Spec extends UrlParamSpecMap> = {
    [K in keyof Spec]: ValueForSpec<Spec[K]>;
};

/** The object returned by `useUrlState`. */
export interface UseUrlStateReturn<Spec extends UrlParamSpecMap> {
    /** Derived values from the current URL, keyed by spec key. */
    values: ValuesFromSpec<Spec>;
    /**
     * `true` when ANY managed param (from the spec) is present in the URL at
     * the time of the last render. Useful for gating default-preset auto-load.
     */
    hasAnyManagedParam: boolean;
    /**
     * Set one named param immediately (no debounce). Applies `resetOnChange`
     * cascades declared in the spec.
     */
    set: (key: keyof Spec & string, value: UrlParamWriteValue) => void;
    /**
     * Set a single filter field. Uses the debounce delay declared in the
     * spec for the `filters` (or `record`-kind) param. Applies
     * `resetOnChange` cascades (e.g. resets `_offset` to 0).
     *
     * **Empty-string semantics:** `setFilter(name, "")` removes the key from
     * the URL entirely rather than setting it to an empty string. This is the
     * canonical way to clear an individual filter field.
     */
    setFilter: (name: string, value: unknown) => void;
    /** Clear all record/filter params immediately. Applies `resetOnChange` cascades. */
    clearFilters: () => void;
    /**
     * Write multiple params in one `router.replace` call. Cancels any
     * pending debounced write before flushing. Applies `resetOnChange`
     * cascades for every key present in `updates`.
     */
    applyBulk: (updates: UrlParamUpdates<Spec>) => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Build a sorted-keys URLSearchParams string from an existing URLSearchParams
 * for stable dedup comparisons.
 */
function sortedString(sp: URLSearchParams): string {
    const copy = new URLSearchParams(sp.toString());
    copy.sort();
    return copy.toString();
}

/** Safe localStorage read — returns `null` on any error. */
function safeLocalStorageGet(key: string): string | null {
    try {
        return typeof window !== "undefined"
            ? window.localStorage.getItem(key)
            : null;
    } catch {
        return null;
    }
}

/** Safe localStorage write — silently swallows errors. */
function safeLocalStorageSet(key: string, value: string): void {
    try {
        if (typeof window !== "undefined") {
            window.localStorage.setItem(key, value);
        }
    } catch {
        // ignore — quota exceeded etc.
    }
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

/**
 * Declarative URL-as-source-of-truth state hook.
 *
 * Manages a set of URL query-string params described by a spec object.
 * Provides:
 * - **Read layer:** memoized per-param derivation from `useSearchParams()`.
 * - **Write layer:** `set` / `setFilter` / `clearFilters` / `applyBulk`
 *   that collapse to a single internal `setUrlParams` core with dedup and
 *   `resetOnChange` cascade support.
 * - **Debounce layer:** per-param `debounce: N` schedules writes through a
 *   single `useRef` timer (never read for a branch decision — only
 *   `clearTimeout`/`setTimeout`).
 * - **localStorage hydration:** runs once on mount. If ANY managed param is
 *   present in the URL at mount time, hydration is skipped. Otherwise each
 *   param with a `localStorage` config is read from storage and written
 *   to the URL in one bulk `router.replace`.
 * - **localStorage write-back:** every successful `setUrlParams` also
 *   persists params that have a `localStorage` config to their storage key.
 *
 * @example
 * ```tsx
 * const url = useUrlState({
 *   filters: { kind: "record", reserved: ["_limit","_offset"], resetOnChange: ["_offset"], debounce: 500, localStorage: { key: "myFilters" } },
 *   sort:    { kind: "string", default: "createdAt", resetOnChange: ["_offset"] },
 *   _offset: { kind: "int",   default: 0, min: 0 },
 * });
 *
 * url.setFilter("status", "active");  // schedules debounced write; also sets _offset=0
 * url.set("sort", "title");           // immediate write; also sets _offset=0
 * url.clearFilters();                 // immediate; removes all filter keys + _offset=0
 * ```
 */
export function useUrlState<Spec extends UrlParamSpecMap>(
    spec: Spec,
): UseUrlStateReturn<Spec> {
    const searchParams = useSearchParams();
    const router = useRouter();
    const pathname = usePathname();

    // Single timer ref — never read for a branch decision.
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // ---------------------------------------------------------------------------
    // Read layer
    // ---------------------------------------------------------------------------

    const parsedValues = useMemo(() => {
        const result: Record<string, UrlParamReadValue> = {};
        for (const specKey of Object.keys(spec)) {
            const entry = spec[specKey];
            const urlKey = entry.urlKey ?? specKey;
            const raw = searchParams.get(urlKey);

            if (entry.kind === "string") {
                result[specKey] =
                    raw !== null ? raw : entry.default ?? "";
            } else if (entry.kind === "enum") {
                const allowed = entry.values ?? [];
                result[specKey] =
                    raw !== null && allowed.includes(raw)
                        ? raw
                        : (entry.default ?? (allowed[0] ?? ""));
            } else if (entry.kind === "int") {
                if (raw === null) {
                    result[specKey] = entry.optional
                        ? undefined
                        : (entry.default ?? 0);
                } else {
                    const parsed = parseInt(raw, 10);
                    if (isNaN(parsed)) {
                        result[specKey] = entry.optional
                            ? undefined
                            : (entry.default ?? 0);
                    } else if (
                        entry.min !== undefined &&
                        parsed < entry.min
                    ) {
                        result[specKey] = entry.optional
                            ? undefined
                            : (entry.default ?? 0);
                    } else {
                        result[specKey] = parsed;
                    }
                }
            } else if (entry.kind === "record") {
                const reserved = new Set(entry.reserved ?? []);
                const record: Record<string, string> = {};
                searchParams.forEach((value, key) => {
                    if (!reserved.has(key)) {
                        record[key] = value;
                    }
                });
                result[specKey] = record;
            }
        }
        return result;
    }, [searchParams, spec]);
    // The one place the parsed map meets the spec-derived value types: the
    // read layer above parses each key by its spec's `kind`.
    const values = parsedValues as ValuesFromSpec<Spec>;

    // ---------------------------------------------------------------------------
    // hasAnyManagedParam
    // ---------------------------------------------------------------------------

    const hasAnyManagedParam = useMemo(() => {
        for (const specKey of Object.keys(spec)) {
            const entry = spec[specKey];
            const urlKey = entry.urlKey ?? specKey;
            if (searchParams.has(urlKey)) return true;
            // For record kind: check if any non-reserved key is present
            if (entry.kind === "record") {
                const reserved = new Set(entry.reserved ?? []);
                let found = false;
                searchParams.forEach((_, key) => {
                    if (!reserved.has(key)) found = true;
                });
                if (found) return true;
            }
        }
        return false;
    }, [searchParams, spec]);

    // ---------------------------------------------------------------------------
    // Write layer
    // ---------------------------------------------------------------------------

    /**
     * Core write function. Builds a new URLSearchParams from the current URL,
     * applies `updates`, resolves `resetOnChange` cascades, dedups against
     * current querystring, and calls `router.replace` only if changed.
     * Also writes updated keys with `localStorage` config back to storage.
     */
    const setUrlParams = useCallback(
        (updates: Readonly<Record<string, UrlParamWriteValue>>) => {
            const next = new URLSearchParams(searchParams.toString());

            // Collect all keys being updated (for cascade resolution).
            const updatedSpecKeys = Object.keys(updates);

            // Collect cascade resets from all updated keys.
            const cascadeResets: Record<string, UrlParamWriteValue> = {};
            for (const specKey of updatedSpecKeys) {
                const entry = spec[specKey];
                if (entry?.resetOnChange) {
                    for (const resetKey of entry.resetOnChange) {
                        const resetEntry = spec[resetKey];
                        if (resetEntry) {
                            cascadeResets[resetKey] =
                                resetEntry.default ?? (resetEntry.kind === "int" ? 0 : "");
                        }
                    }
                }
            }

            // Merge cascades into updates (updates win over cascades for same key).
            const merged: Record<string, UrlParamWriteValue> = { ...cascadeResets, ...updates };

            // Apply merged updates to URLSearchParams.
            for (const specKey of Object.keys(merged)) {
                const entry = spec[specKey];
                if (!entry) continue;
                const urlKey = entry.urlKey ?? specKey;
                const value = merged[specKey];

                if (entry.kind === "record") {
                    // Remove all current non-reserved keys first.
                    const reserved = new Set(entry.reserved ?? []);
                    const keysToRemove: string[] = [];
                    next.forEach((_, key) => {
                        if (!reserved.has(key)) keysToRemove.push(key);
                    });
                    for (const k of keysToRemove) next.delete(k);

                    // Add new record values (skip empty-string values).
                    if (value && typeof value === "object") {
                        for (const [k, v] of Object.entries(value)) {
                            const strVal =
                                v !== null && v !== undefined ? String(v) : "";
                            if (strVal !== "") {
                                next.set(k, strVal);
                            }
                        }
                    }
                } else {
                    // For non-record kinds, empty string or undefined removes key.
                    if (value === "" || value === null || value === undefined) {
                        next.delete(urlKey);
                    } else {
                        next.set(urlKey, String(value));
                    }
                }
            }

            // Dedup: sorted-key comparison with the current querystring.
            const currentSorted = sortedString(searchParams);
            const nextSorted = sortedString(next);
            if (nextSorted === currentSorted) return;

            const nextStr = next.toString();
            router.replace(
                nextStr ? `${pathname}?${nextStr}` : pathname,
                { scroll: false },
            );

            // localStorage write-back for all updated keys that have localStorage config.
            for (const specKey of Object.keys(merged)) {
                const entry = spec[specKey];
                if (!entry?.localStorage) continue;
                const value = merged[specKey];
                const serialized =
                    value === null || value === undefined
                        ? "" // clear-sentinel: "" stored → reader's raw==="" guard skips it (key treated as absent)
                        : JSON.stringify(value); // all real values: string → '"all"', int → '5', record → '{...}'
                safeLocalStorageSet(entry.localStorage.key, serialized);
            }
        },
        [searchParams, spec, router, pathname],
    );

    // ---------------------------------------------------------------------------
    // Public setters
    // ---------------------------------------------------------------------------

    /** Immediately set a named param (no debounce). */
    const set = useCallback(
        (key: keyof Spec & string, value: UrlParamWriteValue) => {
            clearTimeout(timerRef.current ?? undefined);
            timerRef.current = null;
            setUrlParams({ [key]: value });
        },
        [setUrlParams],
    );

    /**
     * Set a single filter field on the "record"-kind param that has a
     * `debounce` config. An empty string value removes the key from the URL.
     */
    const setFilter = useCallback(
        (name: string, value: unknown) => {
            // Find the record-kind param — there should be one debounced record param.
            const recordSpecKey = Object.keys(spec).find(
                (k) => spec[k].kind === "record",
            );

            if (!recordSpecKey) {
                // No record param in spec — ignore
                return;
            }

            const entry = spec[recordSpecKey];
            const debounceMs = entry.debounce;

            // Build the updated record by merging current values with the new field.
            // The read layer always stores a record for `kind: "record"`.
            const currentRecord = parsedValues[recordSpecKey] ?? {};
            const updatedRecord: Record<string, unknown> = {
                ...(isRecord(currentRecord) ? currentRecord : {}),
            };

            if (value === "" || value === null || value === undefined) {
                // Empty string = remove key entirely.
                delete updatedRecord[name];
            } else {
                updatedRecord[name] = value;
            }

            if (debounceMs && debounceMs > 0) {
                // Debounced write — capture the record at scheduling time.
                clearTimeout(timerRef.current ?? undefined);
                timerRef.current = setTimeout(() => {
                    timerRef.current = null;
                    setUrlParams({
                        [recordSpecKey]: updatedRecord,
                    });
                }, debounceMs);
            } else {
                // Immediate write.
                clearTimeout(timerRef.current ?? undefined);
                timerRef.current = null;
                setUrlParams({
                    [recordSpecKey]: updatedRecord,
                });
            }
        },
        [spec, values, setUrlParams],
    );

    /** Immediately clear all record/filter params. Applies resetOnChange cascades. */
    const clearFilters = useCallback(() => {
        clearTimeout(timerRef.current ?? undefined);
        timerRef.current = null;

        const recordSpecKey = Object.keys(spec).find(
            (k) => spec[k].kind === "record",
        );

        if (!recordSpecKey) return;

        setUrlParams({
            [recordSpecKey]: {},
        });
    }, [spec, setUrlParams]);

    /**
     * Write multiple params in one router.replace call. Cancels any pending
     * debounced write before flushing.
     */
    const applyBulk = useCallback(
        (updates: UrlParamUpdates<Spec>) => {
            clearTimeout(timerRef.current ?? undefined);
            timerRef.current = null;
            setUrlParams(updates);
        },
        [setUrlParams],
    );

    // ---------------------------------------------------------------------------
    // localStorage hydration (runs once on mount)
    // ---------------------------------------------------------------------------

    useEffect(() => {
        // Read the URL at mount time.
        const mountSearchParams = new URLSearchParams(window.location.search);

        // Check if ANY managed param is present.
        let hasManaged = false;
        outer: for (const specKey of Object.keys(spec)) {
            const entry = spec[specKey];
            const urlKey = entry.urlKey ?? specKey;

            if (entry.kind === "record") {
                const reserved = new Set(entry.reserved ?? []);
                mountSearchParams.forEach((_, key) => {
                    if (!reserved.has(key)) hasManaged = true;
                });
            } else {
                if (mountSearchParams.has(urlKey)) {
                    hasManaged = true;
                    break outer;
                }
            }
            if (hasManaged) break outer;
        }

        if (hasManaged) return; // URL has managed params — skip hydration.

        // Delegate param building to the shared pure helper.
        const hydratedParams = buildUrlParamsFromStorage(
            spec,
            (key) => safeLocalStorageGet(key),
        );

        // Convert URLSearchParams back to the spec-keyed hydration object so
        // setUrlParams can apply resetOnChange cascades and write-back as usual.
        const hydration: Record<string, UrlParamWriteValue> = {};
        for (const specKey of Object.keys(spec)) {
            const entry = spec[specKey];
            if (!entry.localStorage) continue;
            const urlKey = entry.urlKey ?? specKey;

            if (entry.kind === "record") {
                // Collect all non-reserved params the helper emitted into a record.
                const reserved = new Set(entry.reserved ?? []);
                const record: Record<string, string> = {};
                hydratedParams.forEach((value, key) => {
                    if (!reserved.has(key)) record[key] = value;
                });
                if (Object.keys(record).length > 0) {
                    hydration[specKey] = record;
                }
            } else {
                const val = hydratedParams.get(urlKey);
                if (val !== null) {
                    hydration[specKey] =
                        entry.kind === "int" ? parseInt(val, 10) : val;
                }
            }
        }

        if (Object.keys(hydration).length > 0) {
            setUrlParams(hydration);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []); // Intentionally empty deps — runs once on mount only.

    // ---------------------------------------------------------------------------
    // Unmount cleanup — cancel any pending debounced timer.
    // ---------------------------------------------------------------------------

    useEffect(() => {
        return () => {
            clearTimeout(timerRef.current ?? undefined);
        };
    }, []);

    // ---------------------------------------------------------------------------
    // Return
    // ---------------------------------------------------------------------------

    return { values, hasAnyManagedParam, set, setFilter, clearFilters, applyBulk };
}

"use client";

import { useState, useContext, useCallback, useRef } from "react";
import { useDashboardData } from "./useDashboardData";
import { DashboardDataContext } from "../providers/dashboardDataContext";
import {
    DEFAULT_PREFERENCES,
    type UserPreferences,
} from "@moix197/helpers";
import { postCall } from "@moix197/base-ui";

/**
 * Raw document shape returned by the `userPreferences` CRUD endpoint.
 * The stored preferences object lives under `doc.preferences`.
 */
interface UserPreferencesDoc {
    _id: string;
    preferences: UserPreferences;
    [key: string]: unknown;
}

export interface UseUserPreferencesReturn {
    /** Resolved preferences — falls back to DEFAULT_PREFERENCES when no doc exists. */
    preferences: UserPreferences;
    /** True while the initial fetch is in flight (doc array is null). */
    isLoading: boolean;
    /**
     * Update a single preference field by dot-notation path.
     *
     * - If no document exists yet, calls `/api/create` with the full defaults
     *   merged with the new value, then invalidates the cache.
     * - If a document already exists, calls `/api/update` with a `$set` patch
     *   on the nested path, then invalidates the cache.
     *
     * @param path  Dot-notation path into the preferences object (e.g. `"theme"`, `"boxes.statsPanel"`)
     * @param value New value for that field.
     */
    updatePreference: (path: string, value: unknown) => Promise<void>;
}

/**
 * Hook that wraps `useDashboardData("userPreferences", ...)` and exposes a
 * clean single-document API. `userPreferences` is tenant-scoped (no
 * `system.` prefix) and holds at most one document per user per tenant.
 */
export function useUserPreferences(): UseUserPreferencesReturn {
    const [data, setData] = useState<UserPreferencesDoc[] | null>(null);
    const ctx = useContext(DashboardDataContext);

    // Always tenant-scoped — no `system.` prefix.
    const { optimisticUpdate } = useDashboardData("userPreferences", setData);

    // `data === null`  → fetch not yet resolved (loading)
    // `data.length === 0` → resolved but no doc exists (first-time user)
    // `data.length >= 1` → doc exists; use data[0].preferences
    const isLoading = data === null;
    const hasDoc = !isLoading && data!.length > 0;
    const preferences: UserPreferences = hasDoc
        ? { ...DEFAULT_PREFERENCES, ...data![0].preferences }
        : DEFAULT_PREFERENCES;

    const docId = hasDoc ? data![0]._id : null;
    const isUpdatingRef = useRef(false);

    // Refs for values used inside updatePreference — reading via refs keeps
    // the callback identity stable across re-renders (deps only include
    // primitives that genuinely change the callback's behavior).
    const preferencesRef = useRef(preferences);
    preferencesRef.current = preferences;
    const ctxRef = useRef(ctx);
    ctxRef.current = ctx;
    const optimisticUpdateRef = useRef(optimisticUpdate);
    optimisticUpdateRef.current = optimisticUpdate;

    const updatePreference = useCallback(
        async (path: string, value: unknown) => {
            if (isUpdatingRef.current) return;
            isUpdatingRef.current = true;

            try {
                const activeTenant = ctxRef.current?.activeTenantId
                    ? { _id: ctxRef.current.activeTenantId }
                    : null;

                if (!hasDoc) {
                    // No existing document — must create first; no id to patch optimistically.
                    const merged = applyDotPath(
                        { ...DEFAULT_PREFERENCES } as Record<string, unknown>,
                        path,
                        value,
                    );
                    const result = await postCall("/api/create", {
                        category: "userPreferences",
                        activeTenant,
                        data: {
                            preferences: merged,
                        },
                    });

                    if (result?.err) {
                        throw new Error(result.message || "Failed to save preference");
                    }

                    if (ctxRef.current?.clearCategoryCache) {
                        ctxRef.current.clearCategoryCache("userPreferences");
                    }
                } else {
                    // Document exists — apply optimistic update immediately; debounce API call.
                    const merged = applyDotPath(
                        { ...preferencesRef.current } as Record<string, unknown>,
                        path,
                        value,
                    );
                    optimisticUpdateRef.current(
                        "userPreferences",
                        docId!,
                        { preferences: merged },
                        {
                            category: "userPreferences",
                            activeTenant,
                            id: docId,
                            data: {
                                preferences: merged,
                            },
                        },
                        "/api/update",
                    );
                }
            } finally {
                isUpdatingRef.current = false;
            }
        },
        [hasDoc, docId],
    );

    return { preferences, isLoading, updatePreference };
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Apply a dot-notation path write to a plain object, returning a shallow
 * copy with the value set at that path. Does not mutate the input.
 *
 * When `unset` is `true`, the leaf key is removed instead of being set —
 * the parent object and all sibling keys are preserved; an emptied parent is
 * left as `{}` (it is never pruned or set to `undefined`). Deleting a key
 * that is already absent is a no-op (the object is returned unchanged in
 * content).
 *
 * Examples:
 *   applyDotPath({}, "theme", "dark")
 *     → { theme: "dark" }
 *   applyDotPath({ boxes: {} }, "boxes.statsPanel", false)
 *     → { boxes: { statsPanel: false } }
 *   applyDotPath({ boxes: { statsPanel: false } }, "boxes.statsPanel", undefined, true)
 *     → { boxes: {} }
 */
export function applyDotPath(
    obj: Record<string, unknown>,
    path: string,
    value: unknown,
    unset = false,
): Record<string, unknown> {
    const parts = path.split(".");
    if (parts.length === 1) {
        if (unset) {
            const next = { ...obj };
            delete next[path];
            return next;
        }
        return { ...obj, [path]: value };
    }
    const [head, ...rest] = parts;
    const nested = (obj[head] && typeof obj[head] === "object"
        ? obj[head]
        : {}) as Record<string, unknown>;
    return {
        ...obj,
        [head]: applyDotPath(nested, rest.join("."), value, unset),
    };
}

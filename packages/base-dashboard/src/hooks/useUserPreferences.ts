"use client";

import { useState, useContext, useCallback, useRef } from "react";
import { useDashboardData } from "./useDashboardData";
import { useCategoryStatus } from "./useCategoryStatus";
import { DashboardDataContext } from "../providers/dashboardDataContext";
import {
    DEFAULT_PREFERENCES,
    type UserPreferences,
    type PreferencePatch,
    isRecord,
    readProperty,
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
    /** True until the initial fetch answers or fails. */
    isLoading: boolean;
    /** The stored preferences could not be read: `preferences` are the defaults and can't be saved. */
    failed: boolean;
    /**
     * Update a single preference field using a sparse {@link PreferencePatch}.
     *
     * Accepts both box patches (`{ path: "boxes.<id>", value: false }`, via
     * `buildBoxPatch`) and scalar patches (`{ path: "theme", value: "dark" }`,
     * produced by `buildPreferencePatchFromFormData` from the config form `cb`).
     *
     * - Returns immediately (no-op) until the stored preferences are known (the
     *   initial fetch is in flight, or failed). Such calls are silently
     *   dropped — they are NOT queued.
     * - If no document exists yet and the patch is a set-variant (`value` present),
     *   calls `/api/create` with the value stored; an unset-patch on a nonexistent
     *   key is a no-op (no API call).
     * - If a document already exists, calls `/api/update` via `optimisticUpdate`.
     *   A set-patch writes the value at the key; an unset-patch removes the key.
     *
     * @param patch  A {@link PreferencePatch} — either `{ path, value }` (set)
     *               or `{ path, unset: true }` (reopen / remove key).
     */
    updatePreference: (patch: PreferencePatch) => Promise<void>;
}

/**
 * Hook that wraps `useDashboardData("userPreferences", ...)` and exposes a
 * clean single-document API. `userPreferences` is tenant-scoped (no
 * `system.` prefix) and holds at most one document per user per tenant.
 */
export function useUserPreferences(): UseUserPreferencesReturn {
    const ctx = useContext(DashboardDataContext);
    const [data, setData] = useState<UserPreferencesDoc[] | null>(
        // The cache holds this category's documents as sent (same trust as the delivery below).
        () => (ctx?.getCachedData?.("userPreferences") as UserPreferencesDoc[] | null) ?? null,
    );

    // Always tenant-scoped — no `system.` prefix.
    const { optimisticUpdate } = useDashboardData("userPreferences", setData);

    // `data === null`  → fetch not yet resolved (loading), or failed: the
    //   defaults apply and nothing is saved, as the stored document is unknown
    // `data.length === 0` → resolved but no doc exists (first-time user)
    // `data.length >= 1` → doc exists; use data[0].preferences
    const failed = useCategoryStatus("userPreferences").phase === "error" && data === null;
    const isLoading = data === null && !failed;
    const firstDoc = data !== null && data.length > 0 ? data[0] : undefined;
    const preferences: UserPreferences = firstDoc
        ? { ...DEFAULT_PREFERENCES, ...firstDoc.preferences }
        : DEFAULT_PREFERENCES;

    const docId = firstDoc ? firstDoc._id : null;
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
        async (patch: PreferencePatch) => {
            // Guard: drop calls that arrive before the stored preferences are
            // known. These are NOT queued.
            if (data === null) return;

            if (isUpdatingRef.current) return;
            isUpdatingRef.current = true;

            const { path } = patch;
            const isUnset = "unset" in patch && patch.unset === true;

            try {
                const activeTenant = ctxRef.current?.activeTenantId
                    ? { _id: ctxRef.current.activeTenantId }
                    : null;

                if (data.length === 0) {
                    // No existing document.
                    // Open = key absent = sparse no-op — only create on a close patch.
                    if (isUnset) return;

                    const merged = applyDotPath(
                        { ...DEFAULT_PREFERENCES },
                        path,
                        patch.value,
                    );
                    const result = await postCall("/api/create", {
                        category: "userPreferences",
                        activeTenant,
                        data: {
                            preferences: merged,
                        },
                    });

                    if (readProperty(result, "err")) {
                        throw new Error(
                            String(
                                readProperty(result, "message") ||
                                    "Failed to save preference",
                            ),
                        );
                    }

                    if (ctxRef.current?.clearCategoryCache) {
                        ctxRef.current.clearCategoryCache("userPreferences");
                    }
                } else {
                    // Document exists — apply optimistic update immediately.
                    const merged = applyDotPath(
                        { ...preferencesRef.current },
                        path,
                        isUnset ? undefined : patch.value,
                        isUnset,
                    );
                    if (docId === null) {
                        throw new Error("userPreferences document id is missing");
                    }
                    optimisticUpdateRef.current(
                        "userPreferences",
                        docId,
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
        [data, docId],
    );

    return { preferences, isLoading, failed, updatePreference };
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
    const [head = "", ...rest] = parts; // split() yields at least one part
    const child = obj[head];
    const nested = isRecord(child) ? child : {};
    return {
        ...obj,
        [head]: applyDotPath(nested, rest.join("."), value, unset),
    };
}

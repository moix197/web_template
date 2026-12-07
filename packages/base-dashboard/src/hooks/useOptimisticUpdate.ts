import { useCallback, useRef } from "react";
import { postCall } from "@moix197/base-ui";
import { isRecord, readProperty } from "@moix197/helpers";
import type {
    DashboardItem,
    FrontDataWriteFn,
    ReceivedCategoryConfigs,
} from "../types/dashboard.types";
import {
    buildOptimisticPatch,
    makeVersionKey,
    shouldDiscardResponse,
    stripTransientFields,
} from "../utils/optimisticUpdateUtils";

/** Error notification raised for a failed update (`action` offers a retry). */
type OptimisticUpdateNotification = {
    err: true;
    message: string;
    action?: { label: string; onClick: () => void };
};

/** Receives the failed API response, or a notification built here. */
type ShowNotificationFn = (result: unknown) => void;

// Default notification handler when no provider is available. Logs errors
// to the console so failures are still visible during development.
function defaultShowNotification(result: unknown): void {
    if (readProperty(result, "err")) {
        console.warn(
            "[useOptimisticUpdate] error notification:",
            readProperty(result, "message") ?? result,
        );
    }
}

type UseOptimisticUpdateParams = {
    getItem: (category: string, identifier: string) => DashboardItem | undefined;
    updateFrontData: FrontDataWriteFn;
    /** Client configs as received; `optimisticUpdate` is read field by field. */
    config: ReceivedCategoryConfigs;
    showNotification?: ShowNotificationFn;
};

/** `response.message ?? "Update failed"` (API error text). */
function readErrorMessage(response: unknown): string {
    const message = readProperty(response, "message") ?? "Update failed";
    return typeof message === "string" ? message : String(message);
}

/**
 * The record a successful update response carries (`result.result`), else
 * `fallback`. Update routes return the written document as `result`.
 */
function readUpdatedRecord(
    response: unknown,
    fallback: Record<string, unknown>,
): Record<string, unknown> {
    const result = readProperty(response, "result") ?? fallback;
    return isRecord(result) ? result : fallback;
}

type UseOptimisticUpdateReturn = {
    optimisticUpdate: (
        category: string,
        id: string,
        cachePatch: Record<string, unknown>,
        apiBody: Record<string, unknown>,
        apiUrl: string,
    ) => void;
    cancelPendingTimers: () => void;
};

/**
 * Hook that owns debounce timers and version counters for config-driven
 * optimistic updates. Exposes `optimisticUpdate` (applies patch to cache
 * immediately, debounces API call) and `cancelPendingTimers` (cleanup on
 * unmount).
 *
 * Follows the same hook-per-concern pattern as `useInflightManager` and
 * `useBulkFetch`.
 */
export function useOptimisticUpdate(
    params: UseOptimisticUpdateParams,
): UseOptimisticUpdateReturn {
    const {
        getItem,
        updateFrontData,
        config,
        showNotification = defaultShowNotification,
    } = params;

    // Refs for values used inside callbacks — reading via refs keeps the
    // callback identities stable across re-renders (deps arrays are empty
    // or contain only other stable callbacks).
    const getItemRef = useRef(getItem);
    getItemRef.current = getItem;
    const updateFrontDataRef = useRef(updateFrontData);
    updateFrontDataRef.current = updateFrontData;
    const configRef = useRef(config);
    configRef.current = config;
    const showNotificationRef = useRef(showNotification);
    showNotificationRef.current = showNotification;

    const debounceTimerRefs = useRef<
        Map<string, ReturnType<typeof setTimeout>>
    >(new Map());
    const versionCounterRefs = useRef<Map<string, number>>(new Map());

    const pessimisticFallback = useCallback(
        (
            category: string,
            id: string,
            apiBody: Record<string, unknown>,
            apiUrl: string,
        ): void => {
            postCall(apiUrl, stripTransientFields(apiBody))
                .then((result: unknown) => {
                    if (readProperty(result, "err")) {
                        showNotificationRef.current(result);
                        return;
                    }
                    updateFrontDataRef.current(
                        category,
                        id,
                        readUpdatedRecord(result, apiBody),
                        false,
                    );
                })
                .catch((error: unknown) => {
                    showNotificationRef.current({
                        err: true,
                        message:
                            error instanceof Error
                                ? error.message
                                : "Update failed",
                    });
                });
        },
        [],
    );

    const optimisticUpdate = useCallback(
        (
            category: string,
            id: string,
            cachePatch: Record<string, unknown>,
            apiBody: Record<string, unknown>,
            apiUrl: string,
        ): void => {
            const categoryConfig = readProperty(
                configRef.current[category],
                "optimisticUpdate",
            );

            if (!readProperty(categoryConfig, "enabled")) {
                pessimisticFallback(category, id, apiBody, apiUrl);
                return;
            }

            const currentItem = getItemRef.current(category, id);
            if (currentItem == null) {
                console.warn(
                    `[useOptimisticUpdate] Item "${id}" not found in cache for category "${category}". Falling through to pessimistic path.`,
                );
                pessimisticFallback(category, id, apiBody, apiUrl);
                return;
            }

            // Snapshot for rollback
            const snapshot = { ...currentItem };

            // Increment version counter
            const key = makeVersionKey(category, id);
            const myVersion =
                (versionCounterRefs.current.get(key) ?? 0) + 1;
            versionCounterRefs.current.set(key, myVersion);

            // Apply optimistic patch immediately (cachePatch = flat item fields)
            const optimisticItem = buildOptimisticPatch(currentItem, cachePatch);
            updateFrontDataRef.current(category, id, optimisticItem, false);

            // Guard: apiUrl must be defined
            if (!apiUrl) {
                updateFrontDataRef.current(category, id, snapshot, false);
                throw new Error(
                    `[useOptimisticUpdate] apiUrl is required for category "${category}" item "${id}"`,
                );
            }

            // Cancel existing debounce timer for this key
            const existingTimer = debounceTimerRefs.current.get(key);
            if (existingTimer != null) {
                clearTimeout(existingTimer);
            }

            // Schedule new debounce timer
            // A number by contract; `setTimeout` coerces any other value
            // with the same ToNumber conversion.
            const debounceMs = Number(
                readProperty(categoryConfig, "debounceMs") ?? 300,
            );
            const timer = setTimeout(async () => {
                debounceTimerRefs.current.delete(key);
                try {
                    const result: unknown = await postCall(
                        apiUrl,
                        stripTransientFields(apiBody),
                    );

                    // Check if this response is stale
                    const currentVersion =
                        versionCounterRefs.current.get(key) ?? 0;
                    if (shouldDiscardResponse(currentVersion, myVersion)) {
                        return; // Stale response — a newer call supersedes
                    }

                    if (readProperty(result, "err")) {
                        // Rollback to snapshot
                        updateFrontDataRef.current(category, id, snapshot, false);

                        const notification: OptimisticUpdateNotification = {
                            err: true,
                            message: readErrorMessage(result),
                        };

                        if (readProperty(categoryConfig, "retryOnError")) {
                            notification.action = {
                                label: "Retry",
                                onClick: () =>
                                    optimisticUpdate(
                                        category,
                                        id,
                                        cachePatch,
                                        apiBody,
                                        apiUrl,
                                    ),
                            };
                        }

                        showNotificationRef.current(notification);
                        return;
                    }

                    // Success — clear _isPending
                    const responseData = readUpdatedRecord(result, cachePatch);
                    updateFrontDataRef.current(
                        category,
                        id,
                        { ...responseData, _isPending: false },
                        false,
                    );
                } catch (error) {
                    // Network error — rollback
                    const currentVersion =
                        versionCounterRefs.current.get(key) ?? 0;
                    if (shouldDiscardResponse(currentVersion, myVersion)) {
                        return;
                    }

                    updateFrontDataRef.current(category, id, snapshot, false);

                    const notification: OptimisticUpdateNotification = {
                        err: true,
                        message:
                            error instanceof Error
                                ? error.message
                                : "Update failed",
                    };

                    if (readProperty(categoryConfig, "retryOnError")) {
                        notification.action = {
                            label: "Retry",
                            onClick: () =>
                                optimisticUpdate(
                                    category,
                                    id,
                                    cachePatch,
                                    apiBody,
                                    apiUrl,
                                ),
                        };
                    }

                    showNotificationRef.current(notification);
                }
            }, debounceMs);

            debounceTimerRefs.current.set(key, timer);
        },
        [pessimisticFallback],
    );

    const cancelPendingTimers = useCallback((): void => {
        debounceTimerRefs.current.forEach((timer) => {
            clearTimeout(timer);
        });
        debounceTimerRefs.current.clear();
    }, []);

    return { optimisticUpdate, cancelPendingTimers };
}

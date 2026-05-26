import { useCallback, useRef } from "react";
import { postCall } from "@moix197/base-ui";
import {
    buildOptimisticPatch,
    makeVersionKey,
    shouldDiscardResponse,
    stripTransientFields,
} from "../utils/optimisticUpdateUtils";

type ShowNotificationFn = (result: any) => void;

// Default notification handler when no provider is available. Logs errors
// to the console so failures are still visible during development.
function defaultShowNotification(result: any): void {
    if (result?.err) {
        console.warn(
            "[useOptimisticUpdate] error notification:",
            result.message ?? result,
        );
    }
}

type UseOptimisticUpdateParams = {
    getItem: (category: string, identifier: string) => any | undefined;
    updateFrontData: (
        category: string,
        id: string,
        data: any,
        isError: boolean,
    ) => void;
    config: Record<string, any>;
    showNotification?: ShowNotificationFn;
};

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
                .then((result: any) => {
                    if (result?.err) {
                        showNotification(result);
                        return;
                    }
                    updateFrontData(
                        category,
                        id,
                        result?.result ?? apiBody,
                        false,
                    );
                })
                .catch((error: unknown) => {
                    showNotification({
                        err: true,
                        message:
                            error instanceof Error
                                ? error.message
                                : "Update failed",
                    });
                });
        },
        [updateFrontData, showNotification],
    );

    const optimisticUpdate = useCallback(
        (
            category: string,
            id: string,
            cachePatch: Record<string, unknown>,
            apiBody: Record<string, unknown>,
            apiUrl: string,
        ): void => {
            const categoryConfig = config[category]?.optimisticUpdate;

            if (!categoryConfig?.enabled) {
                pessimisticFallback(category, id, apiBody, apiUrl);
                return;
            }

            const currentItem = getItem(category, id);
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
            updateFrontData(category, id, optimisticItem, false);

            // Guard: apiUrl must be defined
            if (!apiUrl) {
                updateFrontData(category, id, snapshot, false);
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
            const debounceMs = categoryConfig.debounceMs ?? 300;
            const timer = setTimeout(async () => {
                debounceTimerRefs.current.delete(key);
                try {
                    const result = await postCall(
                        apiUrl,
                        stripTransientFields(apiBody),
                    );

                    // Check if this response is stale
                    const currentVersion =
                        versionCounterRefs.current.get(key) ?? 0;
                    if (shouldDiscardResponse(currentVersion, myVersion)) {
                        return; // Stale response — a newer call supersedes
                    }

                    if (result?.err) {
                        // Rollback to snapshot
                        updateFrontData(category, id, snapshot, false);

                        const notification: any = {
                            err: true,
                            message:
                                result.message ?? "Update failed",
                        };

                        if (categoryConfig.retryOnError) {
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

                        showNotification(notification);
                        return;
                    }

                    // Success — clear _isPending
                    const responseData = result?.result ?? cachePatch;
                    updateFrontData(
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

                    updateFrontData(category, id, snapshot, false);

                    const notification: any = {
                        err: true,
                        message:
                            error instanceof Error
                                ? error.message
                                : "Update failed",
                    };

                    if (categoryConfig.retryOnError) {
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

                    showNotification(notification);
                }
            }, debounceMs);

            debounceTimerRefs.current.set(key, timer);
        },
        [config, getItem, updateFrontData, showNotification, pessimisticFallback],
    );

    const cancelPendingTimers = useCallback((): void => {
        debounceTimerRefs.current.forEach((timer) => {
            clearTimeout(timer);
        });
        debounceTimerRefs.current.clear();
    }, []);

    return { optimisticUpdate, cancelPendingTimers };
}

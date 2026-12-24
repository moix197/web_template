import { useCallback, useMemo, useRef } from "react";

// Scope partitions the in-flight and request-id maps. "regular" covers
// tenant-scoped fetches (getAllItems / getAssignedItems). "system" covers
// system-scoped fetches (getSystemItems). Keeping them separate mirrors
// the original provider's two distinct Maps.
export type InflightScope = "regular" | "system";

export type InflightManager = {
    deduplicateOrRun: <T>(
        key: string,
        asyncFn: () => Promise<T>,
        scope?: InflightScope,
    ) => Promise<T>;
    nextRequestId: (key: string, scope?: InflightScope) => number;
    isCurrentRequest: (
        key: string,
        id: number,
        scope?: InflightScope,
    ) => boolean;
    isInflight: (key: string, scope?: InflightScope) => boolean;
    clearInflight: (category?: string) => void;
    supersedeCategory: (category: string) => string[];
    markAnswered: (category: string, id: number) => boolean;
};

// Encapsulates request deduplication and race-condition guards.
// Previously these lived as four refs on the provider
// (inflightRef, inflightSystemRef, lastReqIdRef, lastSystemReqIdRef).
//
// The current request is tracked per cache key, like the shared promises: a
// request for one sort or page must not outdate another's, which a caller
// coming back to it may still be waiting for. Ids come from one counter that
// never restarts, so an abandoned request can never be current again, not even
// after a workspace switch.
export function useInflightManager(): InflightManager {
    const inflightRef = useRef<Map<string, Promise<unknown>>>(new Map());
    const inflightSystemRef = useRef<Map<string, Promise<unknown>>>(new Map());
    const lastReqIdRef = useRef<Map<string, number>>(new Map());
    const lastSystemReqIdRef = useRef<Map<string, number>>(new Map());
    const idCounterRef = useRef(0);
    const newestAnswerRef = useRef<Map<string, number>>(new Map());

    const getInflightMap = (scope: InflightScope) =>
        scope === "system" ? inflightSystemRef.current : inflightRef.current;

    const getReqIdMap = (scope: InflightScope) =>
        scope === "system"
            ? lastSystemReqIdRef.current
            : lastReqIdRef.current;

    const deduplicateOrRun = useCallback(
        <T,>(
            key: string,
            asyncFn: () => Promise<T>,
            scope: InflightScope = "regular",
        ): Promise<T> => {
            const map = getInflightMap(scope);
            // Unchecked: the map holds Promise<unknown>; callers share a key only for the same T.
            const existing = map.get(key) as Promise<T> | undefined;
            if (existing) return existing;

            let promise: Promise<T> | undefined = undefined;
            promise = (async () => {
                try {
                    return await asyncFn();
                } finally {
                    // An evicted request must not remove the one that replaced it.
                    if (map.get(key) === promise) map.delete(key);
                }
            })();
            map.set(key, promise);
            return promise;
        },
        [],
    );

    const nextRequestId = useCallback(
        (key: string, scope: InflightScope = "regular"): number => {
            const next = ++idCounterRef.current;
            getReqIdMap(scope).set(key, next);
            return next;
        },
        [],
    );

    const isCurrentRequest = useCallback(
        (
            key: string,
            id: number,
            scope: InflightScope = "regular",
        ): boolean => {
            return getReqIdMap(scope).get(key) === id;
        },
        [],
    );

    const isInflight = useCallback(
        (key: string, scope: InflightScope = "regular"): boolean => {
            return getInflightMap(scope).has(key);
        },
        [],
    );

    const clearInflight = useCallback((category?: string): void => {
        if (!category) {
            inflightRef.current.clear();
            inflightSystemRef.current.clear();
            lastReqIdRef.current.clear();
            lastSystemReqIdRef.current.clear();
            return;
        }
        const systemKey = `system.${category}`;
        deleteCategoryKeys(inflightRef.current, category);
        deleteCategoryKeys(lastReqIdRef.current, category);
        inflightSystemRef.current.delete(systemKey);
        lastSystemReqIdRef.current.delete(systemKey);
    }, []);

    // Abandons every tenant-scoped request of the category that is under way
    // (its answer may predate the change) and returns their keys.
    const supersedeCategory = useCallback((category: string): string[] => {
        deleteCategoryKeys(lastReqIdRef.current, category);
        return deleteCategoryKeys(inflightRef.current, category);
    }, []);

    // Records that request `id` answered. False when a later request of the
    // category (any sort or page) answered before it: its rows are then the
    // older ones for whatever the category's lists share.
    const markAnswered = useCallback((category: string, id: number): boolean => {
        if ((newestAnswerRef.current.get(category) ?? 0) > id) return false;
        newestAnswerRef.current.set(category, id);
        return true;
    }, []);

    // Stable identity across renders — each callback above has empty deps
    // so the useMemo's deps never change. Without this wrap, every render
    // produces a fresh manager object, which cascades through every
    // `useCallback([...inflightManager])` in the provider (notably `bulkFetch`)
    // and churns the context value's identity, causing consumer effects that
    // depend on `ctx.bulkFetch` to re-fire on every render.
    return useMemo<InflightManager>(
        () => ({
            deduplicateOrRun,
            nextRequestId,
            isCurrentRequest,
            isInflight,
            clearInflight,
            supersedeCategory,
            markAnswered,
        }),
        [
            deduplicateOrRun,
            nextRequestId,
            isCurrentRequest,
            isInflight,
            clearInflight,
            supersedeCategory,
            markAnswered,
        ],
    );
}

/** Removes the category's tenant-scoped cache keys from `map` and returns them. */
function deleteCategoryKeys(map: Map<string, unknown>, category: string): string[] {
    const keys = Array.from(map.keys()).filter((key) => key.startsWith(`${category}::`));
    for (const key of keys) map.delete(key);
    return keys;
}

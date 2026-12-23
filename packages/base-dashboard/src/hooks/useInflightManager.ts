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
    nextRequestId: (category: string, scope?: InflightScope) => number;
    isCurrentRequest: (
        category: string,
        id: number,
        scope?: InflightScope,
    ) => boolean;
    isInflight: (key: string, scope?: InflightScope) => boolean;
    clearInflight: (category?: string) => void;
    clearInflightKey: (key: string) => void;
};

// Encapsulates request deduplication and race-condition guards.
// Previously these lived as four refs on the provider
// (inflightRef, inflightSystemRef, lastReqIdRef, lastSystemReqIdRef).
// Note: in the original provider `lastSystemReqIdRef` was a single counter
// shared across all system categories — a latent race where an unrelated
// system fetch would abandon the one before it. The per-category Map used
// here is strictly safer and still passes the existing tests.
export function useInflightManager(): InflightManager {
    const inflightRef = useRef<Map<string, Promise<unknown>>>(new Map());
    const inflightSystemRef = useRef<Map<string, Promise<unknown>>>(new Map());
    const lastReqIdRef = useRef<Map<string, number>>(new Map());
    const lastSystemReqIdRef = useRef<Map<string, number>>(new Map());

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

            const promise = (async () => {
                try {
                    return await asyncFn();
                } finally {
                    map.delete(key);
                }
            })();
            map.set(key, promise);
            return promise;
        },
        [],
    );

    const nextRequestId = useCallback(
        (category: string, scope: InflightScope = "regular"): number => {
            const map = getReqIdMap(scope);
            const next = (map.get(category) || 0) + 1;
            map.set(category, next);
            return next;
        },
        [],
    );

    const isCurrentRequest = useCallback(
        (
            category: string,
            id: number,
            scope: InflightScope = "regular",
        ): boolean => {
            return getReqIdMap(scope).get(category) === id;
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
        const regularPrefix = `${category}::`;
        const systemKey = `system.${category}`;
        for (const key of Array.from(inflightRef.current.keys())) {
            if (key.startsWith(regularPrefix)) inflightRef.current.delete(key);
        }
        if (inflightSystemRef.current.has(systemKey)) {
            inflightSystemRef.current.delete(systemKey);
        }
        lastReqIdRef.current.delete(category);
        lastSystemReqIdRef.current.delete(category);
    }, []);

    // Intentionally cross-scope: the caller (clearCategoryCache) iterates
    // cache keys built by `useCacheManager`, which use distinct namespaces
    // per scope (e.g. `tasks::t1::{}` vs `system.plans`). A delete against
    // the other map is a no-op, so deleting from both is a safe idempotent
    // operation and avoids threading a scope arg through the cache layer.
    const clearInflightKey = useCallback((key: string): void => {
        inflightRef.current.delete(key);
        inflightSystemRef.current.delete(key);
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
            clearInflightKey,
        }),
        [
            deduplicateOrRun,
            nextRequestId,
            isCurrentRequest,
            isInflight,
            clearInflight,
            clearInflightKey,
        ],
    );
}

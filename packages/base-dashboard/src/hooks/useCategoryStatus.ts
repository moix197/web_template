import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { DashboardDataContext } from "../providers/dashboardDataContext";
import { buildCacheKey } from "../utils/cacheKeys";
import type { CategoryStatus, StatusAction } from "../types/status.types";

export type CategoryStatusManager = {
    getStatus: (key: string) => CategoryStatus;
    dispatch: (key: string, action: StatusAction) => void;
    isAnyLoading: () => boolean;
    /** Changes whenever a key enters or leaves the `error` phase, and when a failed one has loaded. */
    failureVersion: () => number;
    // Additive — used by the scope-change effect to preserve the
    // pre-refactor "isLoading flips to false immediately on scope change"
    // semantics. Phase 5's useScopeManager will take ownership of this
    // call along with `inflightManager.clearInflight()`.
    resetAll: () => void;
};

const IDLE: CategoryStatus = { phase: "idle" };

// Called by FETCH_SUCCESS / FETCH_ERROR: only applies if the current phase is
// `loading` and the action's reqId matches the in-flight request. This is the
// silent-drop guard for stale responses and for responses arriving after an
// INVALIDATE. Returns null when the guard fails (reducer treats null as no-op).
function reduceFetchResult(
    current: CategoryStatus,
    action:
        | { type: "FETCH_SUCCESS"; reqId: string }
        | { type: "FETCH_ERROR"; reqId: string; error: string },
): CategoryStatus | null {
    if (current.phase !== "loading" || current.reqId !== action.reqId) {
        return null;
    }
    if (action.type === "FETCH_SUCCESS") {
        return { phase: "success", updatedAt: Date.now() };
    }
    return { phase: "error", error: action.error, failedAt: Date.now() };
}

// Pure reducer for the per-category fetch lifecycle. Returns null when the
// transition is invalid (stale reqId, wrong-phase action, etc.) — callers
// treat null as a no-op. Invalid transitions are silently dropped because
// concurrent requests are the expected normal case (e.g. R1 starts, INVALIDATE
// fires, R1 resolves — R1's FETCH_SUCCESS must be dropped).
export function getNextState(
    current: CategoryStatus,
    action: StatusAction,
): CategoryStatus | null {
    if (action.type === "SCOPE_RESET") return IDLE;
    if (action.type === "INVALIDATE") {
        return current.phase === "invalidated"
            ? null
            : { phase: "invalidated" };
    }
    if (action.type === "FETCH_START") {
        return { phase: "loading", startedAt: Date.now(), reqId: action.reqId };
    }
    return reduceFetchResult(current, action);
}

// Tracks per-category fetch lifecycle. Backs the context's `isLoading`
// (derived via `isAnyLoading`) and exposes per-category status via
// `getStatus` for Phase 8's double-guard (reqId match + phase check) and
// future consumer-facing selectors.
//
// Internal provider-side hook — NOT exported from the package barrel.
// Consumers who need per-category status should use the public
// `useCategoryStatus` hook below.
export function useCategoryStatusManager(
    /** Cache keys whose data is already there at mount. */
    loadedKeys: readonly string[] = [],
): CategoryStatusManager {
    const [initialStatuses] = useState(
        () =>
            new Map<string, CategoryStatus>(
                loadedKeys.map((key) => [key, { phase: "success", updatedAt: Date.now() }]),
            ),
    );
    const statusRef = useRef(initialStatuses);
    // Counter bumped on every state change. Kept in React state so
    // `isAnyLoading` in the context value recomputes and consumers
    // re-render when loading flips.
    const [, setVersion] = useState(0);
    const failureVersionRef = useRef(0);
    const failedKeysRef = useRef(new Set<string>());

    const getStatus = useCallback(
        (key: string): CategoryStatus =>
            statusRef.current.get(key) ?? IDLE,
        [],
    );

    const dispatch = useCallback(
        (key: string, action: StatusAction): void => {
            const current = statusRef.current.get(key) ?? IDLE;
            const next = getNextState(current, action);
            if (next === null) return;
            statusRef.current.set(key, next);
            if (next.phase === "error") failedKeysRef.current.add(key);
            const recovered = next.phase === "success" && failedKeysRef.current.delete(key);
            if (recovered || (current.phase === "error") !== (next.phase === "error")) failureVersionRef.current++;
            setVersion((v) => v + 1);
        },
        [],
    );

    const isAnyLoading = useCallback((): boolean => {
        const statuses = Array.from(statusRef.current.values());
        for (const status of statuses) {
            if (status.phase === "loading") return true;
        }
        return false;
    }, []);

    const failureVersion = useCallback(() => failureVersionRef.current, []);

    const resetAll = useCallback((): void => {
        if (statusRef.current.size === 0) return;
        statusRef.current.clear();
        failedKeysRef.current.clear();
        failureVersionRef.current++;
        setVersion((v) => v + 1);
    }, []);

    // Stable identity across renders so the provider's ctxValue memo and
    // scope-change effect don't churn on state-version bumps alone.
    return useMemo<CategoryStatusManager>(
        () => ({ getStatus, dispatch, isAnyLoading, failureVersion, resetAll }),
        [getStatus, dispatch, isAnyLoading, failureVersion, resetAll],
    );
}

// Consumer-facing hook. Returns the current fetch lifecycle phase for a
// category without requiring callers to construct cache keys or know tenantId.
//
// For internal call sites where the full cache key is already known, call
// ctx.getCategoryStatus(key) directly. This hook is for consumers who know
// (category, filters) but not the internal key format.
//
// `filters` must be the exact same filter object passed to useDashboardData
// for the same category — key equality depends on matching field names,
// values, and the same optional `variant` segment.
//
// The tenant segment is read from `ctx.activeTenantId` — the provider's
// scope prop — to match the key the fetcher builds in `useCacheManager`.
// Using `activeUserTenant.tenantId._id` would be wrong: that value is a
// fetch result (populated by `useScopeManager` after the userTenants fetch
// resolves) and would leave this hook's key at `tenantId=null` for any
// consumer watching the `userTenants` fetch itself, making it report
// `idle` forever (the chicken-and-egg Decision 1 guards against).
export function useCategoryStatus(
    category: string,
    filters?: Record<string, unknown> | null,
    variant?: string,
): CategoryStatus {
    const ctx = useContext(DashboardDataContext);
    if (!ctx) {
        throw new Error(
            "useCategoryStatus must be used within DashboardDataContainer",
        );
    }
    const key = buildCacheKey(
        category,
        ctx.activeTenantId,
        filters ?? null,
        variant,
    );
    return ctx.getCategoryStatus(key);
}

/**
 * Counts how often the failed read `key` recovered, by whoever read it again:
 * a reader that depends on it then takes the rows from the cache. Counting the
 * new attempt instead would make a reader ask again whenever it fails quickly.
 */
export function useReadRecoveries(key: string): number {
    const { getCategoryStatus } = useContext(DashboardDataContext);
    const { phase } = getCategoryStatus(key);
    const [recoveries, setRecoveries] = useState(0);
    const failedKeyRef = useRef<string | null>(null);
    useEffect(() => {
        if (phase === "error") failedKeyRef.current = key;
        if (phase !== "success") return;
        if (failedKeyRef.current === key) setRecoveries((n) => n + 1);
        failedKeyRef.current = null;
    }, [key, phase]);
    return recoveries;
}

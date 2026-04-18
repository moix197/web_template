import { useEffect, useMemo, useRef, useState } from "react";
import { getCall } from "@moix197/base-ui";
import type { CacheManager } from "./useCacheManager";
import type { InflightManager } from "./useInflightManager";
import type { CategoryStatusManager } from "./useCategoryStatus";

export type UseScopeManagerParams = {
    scopeKey: string | undefined;
    activeTenantId: string | undefined;
    userId: string | undefined;
    categoryNames: string[];
    preserveCategories: readonly string[];
    cacheManager: CacheManager;
    statusManager: CategoryStatusManager;
    inflightManager: InflightManager;
    onTenantsReady?: (tenants: any, scopeKey?: string) => void;
};

// Owns scope-change cleanup and the `activeUserTenant` side-effect.
//
// Security invariant: a scope change MUST (1) abandon all in-flight requests
// for the prior scope, (2) drop non-preserved category data, (3) reset the
// per-category status map. Without step (1) a response for the old tenant
// can arrive after the switch and write data into the new tenant's cache —
// that is a cross-tenant leak, not a correctness issue. All three run in a
// single effect so the pre-refactor "immediately non-loading on switch"
// semantics are preserved.
//
// Phase 4 accepted deviation carried forward: `statusManager.resetAll()` is
// used in place of per-category `SCOPE_RESET` dispatches. It wipes the
// internal status map in one pass, covering filtered/variant keys that
// cannot be enumerated from `categoryNames` alone.
export function useScopeManager(params: UseScopeManagerParams): {
    activeUserTenant: any;
} {
    const {
        scopeKey,
        activeTenantId,
        userId,
        categoryNames,
        preserveCategories,
        cacheManager,
        statusManager,
        inflightManager,
        onTenantsReady,
    } = params;

    const [activeUserTenant, setActiveUserTenant] = useState<any>(null);
    const activeUserTenantFetchedRef = useRef<string | null>(null);
    const emittedTenantsForKeyRef = useRef<string | null>(null);

    const preserveKey = useMemo(
        () => [...preserveCategories].sort().join("|"),
        [preserveCategories],
    );
    const catKey = useMemo(
        () => categoryNames.join("|"),
        [categoryNames],
    );

    const { resetOnScopeChange, dataByCategory } = cacheManager;
    const { clearInflight } = inflightManager;
    const { resetAll: resetStatus } = statusManager;

    // Scope-change cleanup: abandon in-flight -> drop non-preserved data ->
    // reset statuses. `preserveCategories` is read directly but tracked via
    // `preserveKey` in the dep array to avoid churn on identity-changing
    // but content-equal arrays (ESLint ignored accordingly).
    useEffect(() => {
        if (!scopeKey) return;
        clearInflight();
        resetOnScopeChange(preserveCategories);
        setActiveUserTenant(null);
        activeUserTenantFetchedRef.current = null;
        resetStatus();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        scopeKey,
        catKey,
        preserveKey,
        clearInflight,
        resetOnScopeChange,
        resetStatus,
    ]);

    const tenantsData = dataByCategory?.tenants;
    useEffect(() => {
        if (!onTenantsReady || !scopeKey) return;
        if (tenantsData == null) return;
        if (emittedTenantsForKeyRef.current === scopeKey) return;
        onTenantsReady(tenantsData, scopeKey);
        emittedTenantsForKeyRef.current = scopeKey;
    }, [onTenantsReady, scopeKey, tenantsData]);

    useEffect(() => {
        if (!userId || !activeTenantId) {
            setActiveUserTenant(null);
            activeUserTenantFetchedRef.current = null;
            return;
        }
        const fetchKey = `${userId}::${activeTenantId}`;
        if (activeUserTenantFetchedRef.current === fetchKey) return;

        fetchActiveUserTenant(userId, activeTenantId).then((tenant) => {
            if (tenant) {
                setActiveUserTenant(tenant);
                activeUserTenantFetchedRef.current = fetchKey;
            } else {
                setActiveUserTenant(null);
            }
        });
        // setState setters and the module-scope helper are stable; deps
        // intentionally limited to the fetch inputs.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [userId, activeTenantId]);

    return { activeUserTenant };
}

async function fetchActiveUserTenant(
    userId: string,
    activeTenantId: string,
): Promise<any | null> {
    try {
        const response = await getCall("/api/getData", {
            category: "userTenants",
            activeTenantId,
            filters: JSON.stringify({ userId, tenantId: activeTenantId }),
        });
        if (response?.err) {
            console.error(
                "Error fetching activeUserTenant:",
                response.err,
            );
            return null;
        }
        const result = response?.result?.value;
        return Array.isArray(result) && result.length > 0 ? result[0] : null;
    } catch (error) {
        console.error("Failed to fetch activeUserTenant:", error);
        return null;
    }
}

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getCall } from "@moix197/base-ui";
import type { CacheManager } from "./useCacheManager";
import type { InflightManager } from "./useInflightManager";
import type { CategoryStatusManager } from "./useCategoryStatus";
import { readListValue } from "../utils/apiResponse";
import { readProperty } from "@moix197/helpers";
import type { UserTenantRow } from "../types/dashboard.types";

export type UseScopeManagerParams = {
    scopeKey: string | undefined;
    activeTenantId: string | undefined;
    /** Slug of the workspace `activeTenantId` belongs to. */
    activeTenantSlug?: string;
    userId: string | undefined;
    categoryNames: string[];
    preserveCategories: readonly string[];
    cacheManager: CacheManager;
    statusManager: CategoryStatusManager;
    inflightManager: InflightManager;
    onTenantsReady?: (tenants: unknown, scopeKey?: string) => void;
    /** The membership of `userId` in `activeTenantId`, when already read at mount. */
    initialUserTenant?: UserTenantRow | null;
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
// First-mount semantics: this effect is a no-op on first mount. The inflight
// map, filtered cache, status map, and `activeUserTenant` are all already at
// their initial values on mount, so there is nothing to clean up — and
// firing `clearInflight()` on mount would wipe entries that sibling child
// effects (notably consumer `useEffect([ctx.bulkFetch])` pre-warms)
// legitimately registered earlier in the same commit (child effects fire
// before parent effects). Cleanup only runs when `scopeKey` or
// `activeTenantId` transitions from one defined value to another. Both count:
// the app changes the slug first and resolves its tenant id a render later, and
// what mounted lists request in between still belongs to the old tenant.
//
// It is a layout effect so that it precedes every child's passive effects:
// the requests they make for the new scope must not be abandoned with the old.
//
// A slug can also come back to the workspace whose id never left: a link to an
// unknown workspace is redirected to the last one. No id change follows then to
// make the lists on screen and the membership read again, so the cleanup does.
//
// Phase 4 accepted deviation carried forward: `statusManager.resetAll()` is
// used in place of per-category `SCOPE_RESET` dispatches. It wipes the
// internal status map in one pass, covering filtered/variant keys that
// cannot be enumerated from `categoryNames` alone.
export function useScopeManager(params: UseScopeManagerParams): {
    activeUserTenant: UserTenantRow | null;
} {
    const {
        scopeKey,
        activeTenantId,
        activeTenantSlug,
        userId,
        categoryNames,
        preserveCategories,
        cacheManager,
        statusManager,
        inflightManager,
        onTenantsReady,
        initialUserTenant = null,
    } = params;

    const [activeUserTenant, setActiveUserTenant] =
        useState<UserTenantRow | null>(initialUserTenant);
    const activeUserTenantFetchedRef = useRef<string | null>(
        initialUserTenant ? `${userId}::${activeTenantId}` : null,
    );
    const [membershipReads, setMembershipReads] = useState(0);
    const emittedTenantsForKeyRef = useRef<string | null>(null);
    const prevScopeKeyRef = useRef<string | undefined>(undefined);
    const prevTenantIdRef = useRef<string | undefined>(undefined);

    const preserveKey = useMemo(
        () => [...preserveCategories].sort().join("|"),
        [preserveCategories],
    );
    const catKey = useMemo(
        () => categoryNames.join("|"),
        [categoryNames],
    );

    const { resetOnScopeChange, dataByCategory, incrementCacheVersion } = cacheManager;
    const { clearInflight } = inflightManager;
    const { resetAll: resetStatus } = statusManager;

    // Scope-change cleanup: abandon in-flight -> drop non-preserved data ->
    // reset statuses. `preserveCategories` is read directly but tracked via
    // `preserveKey` in the dep array to avoid churn on identity-changing
    // but content-equal arrays (ESLint ignored accordingly).
    //
    // First-mount + same-scope guard: only run cleanup on a real transition
    // between two defined scopes. On first mount, and once the first tenant id
    // is known, there is nothing of another scope to abandon.
    useLayoutEffect(() => {
        if (!scopeKey) return;
        const prevScopeKey = prevScopeKeyRef.current;
        const prevTenantId = prevTenantIdRef.current;
        prevScopeKeyRef.current = scopeKey;
        prevTenantIdRef.current = activeTenantId || prevTenantId;
        const scopeChanged = prevScopeKey !== undefined && prevScopeKey !== scopeKey;
        const tenantChanged = prevTenantId !== undefined && prevTenantId !== prevTenantIdRef.current;
        if (!scopeChanged && !tenantChanged) return;
        clearInflight();
        resetOnScopeChange(preserveCategories);
        setActiveUserTenant(null);
        activeUserTenantFetchedRef.current = null;
        resetStatus();
        if (!tenantChanged && activeTenantId && activeTenantSlug === scopeKey) {
            incrementCacheVersion();
            setMembershipReads((count) => count + 1);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        scopeKey,
        activeTenantId,
        catKey,
        preserveKey,
        clearInflight,
        resetOnScopeChange,
        resetStatus,
        incrementCacheVersion,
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

        let cancelled = false;
        fetchActiveUserTenant(userId, activeTenantId).then((tenant) => {
            if (cancelled) return;
            if (tenant) {
                setActiveUserTenant(tenant);
                activeUserTenantFetchedRef.current = fetchKey;
            } else {
                setActiveUserTenant(null);
            }
        });
        return () => {
            cancelled = true;
        };
        // setState setters and the module-scope helper are stable; deps
        // intentionally limited to the fetch inputs.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [userId, activeTenantId, membershipReads]);

    return { activeUserTenant };
}

async function fetchActiveUserTenant(
    userId: string,
    activeTenantId: string,
): Promise<UserTenantRow | null> {
    try {
        const response: unknown = await getCall("/api/getData", {
            category: "userTenants",
            activeTenantId,
            filters: JSON.stringify({ userId, tenantId: activeTenantId }),
        });
        const err = readProperty(response, "err");
        if (err) {
            console.error("Error fetching activeUserTenant:", err);
            return null;
        }
        const result = readListValue<UserTenantRow>(response);
        return Array.isArray(result) && result.length > 0 ? (result[0] ?? null) : null;
    } catch (error) {
        console.error("Failed to fetch activeUserTenant:", error);
        return null;
    }
}

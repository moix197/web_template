import {
    ReactNode,
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { createContext } from "react";
import { getCall, mergeObjects } from "@moix197/base-ui";

const DashboardDataContext = createContext<any>(null);

export type DashboardConfig = {
    categories: { name: string; config: any }[];
    apiEndpoints?: { getData?: string };
};

// STABLE default to avoid new array identity each render
const DEFAULT_PRESERVE = Object.freeze(["users", "tenants"]);

// NEW: default system categories to preload on app start
const DEFAULT_SYSTEM_PRELOAD = Object.freeze(["plans"]);

function arraysHaveSameMembers(a: string[], b: string[]) {
    if (a.length !== b.length) return false;
    const sa = new Set(a);
    for (const x of b) if (!sa.has(x)) return false;
    return true;
}

type DashboardProps = {
    children: ReactNode;
    config: DashboardConfig;
    scopeKey?: string;
    preserveCategories?: string[];
    activeTenantId?: string;
    /** Emits tenants list once per scopeKey when available */
    onTenantsReady?: (tenants: any, scopeKey?: string) => void;

    /** NEW: which system categories to prefetch from /api/global/data on mount */
    preloadSystemCategories?: string[]; // e.g. ["plans", "paymentMethods"]
};

function DashboardDataContainer({
    children,
    config,
    scopeKey,
    activeTenantId,
    preserveCategories = DEFAULT_PRESERVE,
    onTenantsReady,
    preloadSystemCategories = DEFAULT_SYSTEM_PRELOAD, // default to ["plans"]
}: DashboardProps) {
    const [isLoading, setIsLoading] = useState(false);

    // Tenant-scoped bucket (existing)
    const [dataByCategory, setDataByCategory] = useState<Record<string, any>>(
        {}
    );

    // NEW: System-scoped bucket (global, not tied to tenant)
    const [systemDataByCategory, setSystemDataByCategory] = useState<
        Record<string, any>
    >({});

    const inflightRef = useRef<Set<string>>(new Set());
    // NEW: separate in-flight tracker for system requests
    const inflightSystemRef = useRef<Set<string>>(new Set());

    // Derive category names from config
    const categoryNames = useMemo(
        () => config.categories.map((c) => c.name),
        [config]
    );

    // Content-based keys (avoid identity churn)
    const catKey = useMemo(() => categoryNames.join("|"), [categoryNames]);
    const preserveKey = useMemo(
        () => [...preserveCategories].sort().join("|"),
        [preserveCategories]
    );

    // Ensure shape matches config (add/remove keys), but only when needed
    useEffect(() => {
        setDataByCategory((prev) => {
            const prevKeys = Object.keys(prev);
            if (arraysHaveSameMembers(prevKeys, categoryNames)) {
                return prev; // no change → avoid update loop
            }
            const next: Record<string, any> = {};
            for (const name of categoryNames) next[name] = prev[name] ?? null;
            return next;
        });
    }, [catKey]);

    // Selectively reset on tenant switch (preserve users/tenants)
    useEffect(() => {
        if (!scopeKey) return;
        const preserveSet = new Set(preserveCategories);

        setDataByCategory((prev) => {
            let changed = false;
            const next: Record<string, any> = {};
            for (const name of categoryNames) {
                const keep = preserveSet.has(name);
                const desired = keep ? prev[name] ?? null : null;
                if (prev[name] !== desired) changed = true;
                next[name] = desired;
            }
            return changed ? next : prev;
        });
        setIsLoading(false);
    }, [scopeKey, catKey, preserveKey]);

    const setCategoryData = useCallback((category: string, valueOrFn: any) => {
        setDataByCategory((prev) => {
            const currentValue = prev[category];
            const nextValue =
                typeof valueOrFn === "function"
                    ? valueOrFn(currentValue)
                    : valueOrFn;
            if (currentValue === nextValue) return prev;
            return { ...prev, [category]: nextValue };
        });
    }, []);

    // NEW: setter for system bucket
    const setSystemCategoryData = useCallback(
        (category: string, valueOrFn: any) => {
            setSystemDataByCategory((prev) => {
                const currentValue = prev[category];
                const nextValue =
                    typeof valueOrFn === "function"
                        ? valueOrFn(currentValue)
                        : valueOrFn;
                if (currentValue === nextValue) return prev;
                return { ...prev, [category]: nextValue };
            });
        },
        []
    );

    // Protect against stale responses across tenant switches
    const lastReqIdRef = useRef(0);
    // NEW: separate stale guard for system fetches
    const lastSystemReqIdRef = useRef(0);

    async function getAllItems(category: string, data: any = null) {
        if (
            !category ||
            (!preserveCategories.includes(category) && !activeTenantId)
        )
            return;

        // avoid overlapping calls for the same category/tenant
        const key = `${category}::${activeTenantId || "none"}`;
        if (inflightRef.current.has(key)) return;
        // if we already have data for this category, don't fetch again
        if (Array.isArray((dataByCategory as any)[category])) return;

        inflightRef.current.add(key);
        const reqId = ++lastReqIdRef.current;
        setIsLoading(true);

        const response = await getCall("/api/getData", {
            category,
            activeTenantId: activeTenantId ? activeTenantId : null,
        });

        if (reqId !== lastReqIdRef.current) {
            inflightRef.current.delete(key);
            return; // ignore stale response
        }
        if (response?.err) {
            console.error(
                "Error fetching data:",
                response.err?.message || response.err
            );
            setIsLoading(false);
        }
        setCategoryData(category, response?.result?.value ?? []);

        setIsLoading(false);
        inflightRef.current.delete(key);

        return response?.result?.value;
    }

    // NEW: Fetch a system/global category (e.g., "plans", "paymentMethods")
    async function getSystemItems(category: string) {
        if (!category) return;

        const key = `system::${category}`;
        if (inflightSystemRef.current.has(key)) return;

        // if we already have system data for this category, don't fetch again
        if (Array.isArray(systemDataByCategory[category])) return;

        inflightSystemRef.current.add(key);
        const requestId = ++lastSystemReqIdRef.current;

        // Note: No tenant info; server uses fixed SYSTEM_TENANT_ID internally
        const response = await getCall("/api/global/data", { category });

        if (requestId !== lastSystemReqIdRef.current) {
            inflightSystemRef.current.delete(key);
            return; // ignore stale response
        }
        if (response?.err) {
            console.error(
                "Error fetching system data:",
                response.err?.message || response.err
            );
            inflightSystemRef.current.delete(key);
            return;
        }

        setSystemCategoryData(category, response?.result?.value ?? []);
        inflightSystemRef.current.delete(key);

        return response?.result?.value;
    }

    function updateFrontData(
        category: string,
        id: string,
        data: any,
        isError: boolean
    ) {
        if (isError) return;
        setCategoryData(category, (curr: any[] = []) => {
            const list = curr || [];
            const idx = list.findIndex((it: any) => it._id == id);
            if (idx === -1) return list;
            const next = list.slice();
            next[idx] = mergeObjects(next[idx], data);
            return next;
        });
    }

    function attachItemToFrontData(
        category: string,
        id: string,
        data: any,
        isError: boolean
    ) {
        if (isError) return;
        setCategoryData(category, (curr: any[] = []) => [
            { ...data, _id: id },
            ...(curr || []),
        ]);
    }

    // ---- Emit tenants once per scopeKey when available (existing) ----
    const emittedTenantsForKeyRef = useRef<string | null>(null);
    const tenantsData = (dataByCategory as any)?.tenants;

    useEffect(() => {
        if (!onTenantsReady || !scopeKey) return;
        if (tenantsData == null) return;
        if (emittedTenantsForKeyRef.current === scopeKey) return;
        onTenantsReady(tenantsData, scopeKey);
        emittedTenantsForKeyRef.current = scopeKey;
    }, [onTenantsReady, scopeKey, tenantsData]);
    // ------------------------------------------------------------

    // NEW: Preload system/global categories (e.g., "plans") once on mount
    useEffect(() => {
        if (!Array.isArray(preloadSystemCategories)) return;
        // Fire and forget—each call guards against duplicates
        preloadSystemCategories.forEach((categoryName) => {
            getSystemItems(categoryName);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []); // only on initial mount

    const ctxValue = useMemo(
        () => ({
            // tenant-scoped data (existing keys)
            ...dataByCategory,

            // expose system/global data under a clear namespace
            system: {
                ...systemDataByCategory, // e.g., system.plans, system.paymentMethods
            },

            // expose config keyed by category name
            config: config.categories.reduce(
                (acc: Record<string, any>, cat) => {
                    acc[cat.name] = cat.config;
                    return acc;
                },
                {}
            ),

            isLoading,

            // public methods
            getAllItems, // tenant-scoped fetch
            getSystemItems, // system/global fetch
            updateFrontData,
            attachItemToFrontData,
        }),
        [dataByCategory, systemDataByCategory, config, isLoading]
    );

    return (
        <DashboardDataContext.Provider value={ctxValue}>
            {children}
        </DashboardDataContext.Provider>
    );
}

export { DashboardDataContext, DashboardDataContainer };

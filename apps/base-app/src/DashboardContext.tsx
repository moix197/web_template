import { NotificationContainer } from "@moix197/notifications";
import { DashboardDataContainer } from "@moix197/dashboard";
import { TenantDataContainer } from "@moix197/workspaces";
import { useParams, useRouter, usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { getCall } from "@moix197/base-ui";
import { useUserSessionData } from "@moix197/auth";
import {
    getCachedConfigs,
    setCachedConfigs,
    ConfigState,
    TenantState,
    getUserLastTenantSlug,
    setUserLastTenantSlug,
    readProperty,
} from "@moix197/helpers";
import type { ClientCategoryConfig } from "@moix197/helpers";
import type { AvailableTenant, DashboardPageSeed, FilteredConfigsValue } from "@/lib/dashboardSeed";
import { resolveConfigLocales, useLocale } from "@moix197/i18n";
import { DEFAULT_BRANDING, type ResolvedBranding } from "@/industries/_core/branding";

export type { AvailableTenant };

// Context for user-level dashboard data (not tenant-specific)
// This exposes the list of tenants the user has access to
export const DashboardRootContext = createContext<{
    availableTenants: AvailableTenant[];
    /** Active workspace industry branding; `DEFAULT_BRANDING` until its configs load. */
    branding: ResolvedBranding;
} | null>(null);

// Hook to consume DashboardRootContext
export function useDashboardRoot() {
    const ctx = useContext(DashboardRootContext);
    if (!ctx) {
        throw new Error(
            "useDashboardRoot must be used within DashboardContext",
        );
    }
    return ctx;
}

// Import configs for metadata only (icons, etc.) - not for filtering
import tenantsConfig from "./data/config/tenants";
import { getConfigByCategory } from "@/data/config/configs";
import { isGlobalRoute } from "@/lib/dashboardRoutes";
import { industryRegistry } from "@/industries/registry";
import {
    buildConfigByTenant,
    buildConfigMetadata,
    emptyConfigByTenant,
} from "@/industries/_core/dashboardNav";

/** The filtered configs merged with local metadata (icons, customActions, navParentDef), as `TenantDataContainer` takes them. */
function buildTenantConfigs(filtered: FilteredConfigsValue | undefined) {
    const configMetadata = buildConfigMetadata(getConfigByCategory(filtered?.industry));
    const enrichedConfigs: Record<string, ClientCategoryConfig> = {};
    for (const [name, config] of Object.entries(filtered?.configs || {})) {
        const metadata = configMetadata[name];
        enrichedConfigs[name] = {
            ...config,
            data: {
                ...config.data,
                icon: metadata?.icon,
                ...(metadata?.navParentDef && { navParentDef: metadata.navParentDef }),
            },
            itemsTable: config.itemsTable
                ? {
                      ...config.itemsTable,
                      customActions: metadata?.customActions || config.itemsTable.customActions,
                  }
                : config.itemsTable,
        };
    }
    return buildConfigByTenant(enrichedConfigs, industryRegistry);
}

type InitialState = {
    resolveKey: string | null;
    userId: string | undefined;
    tenantState: TenantState;
    configState: ConfigState;
    branding: { slug: string; value: ResolvedBranding } | null;
};

/** The state after the seeded workspace has resolved, or the empty start when there is none for this user and URL. */
function initialState(
    seed: DashboardPageSeed | null,
    userId: string | undefined,
    tenantSlug: unknown,
    resolveKey: string | null,
): InitialState {
    const workspace = seed?.workspace;
    if (!workspace || seed.userId !== userId || workspace.slug !== tenantSlug) {
        return {
            resolveKey: null,
            userId: undefined,
            tenantState: { status: "idle" },
            configState: { status: "idle" },
            branding: null,
        };
    }
    return {
        resolveKey,
        userId,
        tenantState: { status: "resolved", tenantSlug: workspace.slug },
        configState: { status: "success", data: buildTenantConfigs(workspace.configs) },
        branding: { slug: workspace.slug, value: workspace.configs.branding ?? DEFAULT_BRANDING },
    };
}

/** `seed`: what the server read for this page load; used for the first render only. */
function DashboardContext({
    children,
    seed = null,
}: {
    children: React.ReactNode;
    seed?: DashboardPageSeed | null;
}) {
    const { tenantSlug } = useParams();
    const { session } = useUserSessionData();
    const router = useRouter();
    const pathname = usePathname();
    const { locale } = useLocale();

    const userId = session?.user?.id;
    const resolveKey = userId ? `${userId}|${tenantSlug}|${pathname}` : null;
    const [initial] = useState(() => initialState(seed, userId, tenantSlug, resolveKey));

    // Tenant resolution state (discriminated union)
    const [tenantState, setTenantState] = useState<TenantState>(initial.tenantState);

    // Config loading state
    const [configState, setConfigState] = useState<ConfigState>(initial.configState);

    // Available tenants - list of tenants the user has access to (single source of truth)
    // Note: This is different from "userTenants" collection which stores membership records
    const [availableTenants, setAvailableTenants] = useState<AvailableTenant[]>(
        () => (initial.resolveKey && seed?.tenants) || [],
    );
    // Tenants the server read when it could not pick the workspace: spares step 2 its first request.
    const seededTenantsRef = useRef(
        !initial.resolveKey && seed?.tenants ? { userId: seed.userId, rows: seed.tenants } : null,
    );

    // Branding comes with the filtered configs; keyed by slug so a workspace switch never shows the previous one.
    const [brandingState, setBrandingState] = useState(initial.branding);

    // Tenant Resolution, step 1 (synchronous transitions, adjusted during render
    // when the inputs change instead of in an effect).
    // Priority: Global routes > skip when already resolved > resolving (fetch in Effect 1)
    // lastResolve.userId survives a logout (null key) so the next sign-in can tell
    // whether the user changed.
    const [lastResolve, setLastResolve] = useState<{
        key: string | null;
        userId: string | undefined;
    }>({ key: initial.resolveKey, userId: initial.userId });
    if (resolveKey !== lastResolve.key) {
        const userChanged = !!userId && userId !== lastResolve.userId;
        setLastResolve({ key: resolveKey, userId: userId ?? lastResolve.userId });
        if (userChanged) {
            // Never show the previous user's tenant list to the new user
            setAvailableTenants([]);
        }
        if (resolveKey) {
            if (isGlobalRoute(pathname)) {
                // Global routes (workspaces/new, acceptinvite, etc.)
                setTenantState({ status: "global" });
            } else if (
                userChanged ||
                !(
                    tenantSlug &&
                    tenantState.status === "resolved" &&
                    tenantState.tenantSlug === tenantSlug
                )
            ) {
                // Skipped when the same user is already resolved with the correct
                // tenant slug: prevents skeleton flash when navigating within the
                // same tenant. A different user always re-validates access.
                setTenantState({ status: "resolving" });
            }
        }
    }

    // Effect 1: Tenant Resolution (step 2: fetch and validate workspaces)
    // Priority: URL > localStorage > first workspace > new user
    useEffect(() => {
        // Only fetch when the render-time transition above marked us as resolving
        const sessionUserId = session?.user?.id;
        if (!sessionUserId || tenantState.status !== "resolving") {
            return;
        }

        // Latest-wins: once the slug, user or path changes (or on unmount) this
        // run is stale, so its response must not touch state or navigation.
        let cancelled = false;

        async function resolveAndValidateTenant() {
            try {
                const seeded = seededTenantsRef.current;
                seededTenantsRef.current = null;
                const response: unknown =
                    seeded && seeded.userId === sessionUserId
                        ? { result: { value: seeded.rows } }
                        : await getCall("/api/getData", { category: "tenants" });
                if (cancelled) return;

                // Detect a genuine error response BEFORE coercing tenants.
                // A 500 / transient backend error returns { err: true, message }
                // (or lacks the expected result.value array). Treating that as
                // an empty tenant list would wrongly redirect the user off their
                // tenant URL as a "new user". Do NOT redirect on error.
                const tenantRows = readProperty(
                    readProperty(response, "result"),
                    "value",
                );
                if (readProperty(response, "err") || !Array.isArray(tenantRows)) {
                    console.error("Failed to fetch workspaces:", response);
                    setTenantState({
                        status: "error",
                        message: String(
                            readProperty(response, "message") ||
                                readProperty(response, "error") ||
                                "Failed to load workspaces",
                        ),
                    });
                    return;
                }

                // Server JSON: the rows are not validated here, only that they are a list.
                const tenants: AvailableTenant[] = tenantRows;

                // Store tenants as single source of truth
                setAvailableTenants(tenants);

                if (tenants.length === 0) {
                    // No tenants - new user
                    // If on a tenant URL, redirect to base dashboard
                    if (tenantSlug) {
                        router.replace("/dashboard");
                    }
                    setTenantState({ status: "new_user" });
                    return;
                }

                // 1. Check if URL slug is valid
                if (tenantSlug) {
                    const validTenant = tenants.find(
                        (t) => t.slug === tenantSlug,
                    );
                    if (validTenant) {
                        // URL slug is valid - use it
                        setTenantState({
                            status: "resolved",
                            tenantSlug: validTenant.slug,
                        });
                        setUserLastTenantSlug(
                            sessionUserId,
                            validTenant.slug,
                        );
                        return;
                    }
                    // URL slug invalid - fall through to check localStorage or use first tenant
                }

                // 2. Check localStorage slug
                const lastSlug = getUserLastTenantSlug(sessionUserId);
                if (lastSlug) {
                    const validTenant = tenants.find(
                        (t) => t.slug === lastSlug,
                    );
                    if (validTenant) {
                        // localStorage slug is valid - redirect to it
                        router.replace(`/dashboard/${validTenant.slug}`);
                        setTenantState({
                            status: "resolved",
                            tenantSlug: validTenant.slug,
                        });
                        return;
                    }
                    // localStorage slug invalid - fall through to use first tenant
                }

                // 3. Use first available tenant
                const [firstTenant] = tenants;
                if (!firstTenant) throw new TypeError("tenants is empty"); // unreachable: length checked above
                router.replace(`/dashboard/${firstTenant.slug}`);
                setTenantState({
                    status: "resolved",
                    tenantSlug: firstTenant.slug,
                });
                setUserLastTenantSlug(sessionUserId, firstTenant.slug);
            } catch (error) {
                if (cancelled) return;
                console.error("Failed to fetch workspaces:", error);
                setTenantState({
                    status: "error",
                    message: "Failed to load workspaces",
                });
            }
        }

        resolveAndValidateTenant();
        return () => {
            cancelled = true;
        };
    // tenantState is intentionally omitted: the effect sets it, so depending on it would re-run/loop
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tenantSlug, session?.user?.id, router, pathname]);

    // Config state seed: when the resolved tenant or user changes, show cached
    // configs instantly (no delay) or the loading state. Adjusted during render.
    const [seededFor, setSeededFor] = useState<{
        tenantState: TenantState;
        userId: string | undefined;
    } | null>(initial.resolveKey ? { tenantState: initial.tenantState, userId } : null);
    if (
        seededFor?.tenantState !== tenantState ||
        seededFor?.userId !== userId
    ) {
        setSeededFor({ tenantState, userId });
        if (tenantState.status === "resolved" && userId) {
            const cached = getCachedConfigs(tenantState.tenantSlug, userId);
            setConfigState(
                cached
                    ? { status: "success", data: cached }
                    : { status: "loading" },
            );
        }
    }

    // Effect 2: Config Fetch - only runs when tenant is resolved
    useEffect(() => {
        // Only fetch configs when we have a resolved tenant
        if (tenantState.status !== "resolved") {
            return;
        }

        // TypeScript now knows tenantState has tenantSlug
        const { tenantSlug: resolvedSlug } = tenantState;

        // Wait for session to be ready
        if (!session?.user?.id) {
            return;
        }

        // The server already resolved this workspace: only remember it, as the paths below do.
        // After a sign-out the configs are the stored copy (no icons or actions), so fetch then.
        if (
            tenantState === initial.tenantState &&
            configState === initial.configState &&
            session.user.id === initial.userId
        ) {
            setUserLastTenantSlug(initial.userId, resolvedSlug);
            if (initial.configState.status === "success" && initial.configState.data) {
                setCachedConfigs(resolvedSlug, initial.userId, initial.configState.data);
            }
            return;
        }

        // Latest-wins: a newer tenant/user (or unmount) makes this run stale
        let cancelled = false;

        // Fetch fresh configs in background
        async function fetchFilteredConfigs() {
            try {
                const response: unknown = await getCall(
                    "/api/getFilteredConfigs",
                    { tenantSlug: resolvedSlug },
                );

                if (cancelled) return;

                const responseErr = readProperty(response, "err");
                if (responseErr) {
                    console.error(
                        "Error fetching filtered configs:",
                        responseErr,
                    );
                    setConfigState({
                        status: "error",
                        // `err` is `true` on apiHandler errors; its text is
                        // `response.message`.
                        message: String(
                            (responseErr === true
                                ? readProperty(response, "message")
                                : readProperty(responseErr, "message")) ||
                                "Failed to load configs",
                        ),
                    });
                    return;
                }

                // Unchecked: server JSON, role-filtered configs the server built; not validated here.
                const filtered = readProperty(response, "value") as FilteredConfigsValue | undefined;
                const configByTenant = buildTenantConfigs(filtered);

                setBrandingState({
                    slug: resolvedSlug,
                    value: filtered?.branding ?? DEFAULT_BRANDING,
                });
                setConfigState({ status: "success", data: configByTenant });

                // Cache the configs for next visit
                if (session?.user?.id) {
                    setCachedConfigs(
                        resolvedSlug,
                        session.user.id,
                        configByTenant,
                    );
                }
            } catch (error) {
                if (cancelled) return;

                console.error("Failed to fetch configs:", error);
                setConfigState({
                    status: "error",
                    message:
                        error instanceof Error
                            ? error.message
                            : "Failed to load configs",
                });
            }
        }

        fetchFilteredConfigs();
        return () => {
            cancelled = true;
        };
    // configState is intentionally omitted: the effect sets it, so depending on it would refetch in a loop
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tenantState, session?.user?.id, initial]);

    const resolvedConfigData = useMemo(() => {
        if (configState.status !== "success" || !configState.data) return null;
        return resolveConfigLocales(configState.data, locale);
    }, [configState, locale]);

    // Empty config structure for loading/new user state.
    // The embedded tenantsConfig contains raw { en, es } locale objects, so it
    // must go through the SAME resolveConfigLocales pass as the API-fetched
    // configs (see resolvedConfigData above) — otherwise fallback branches
    // (new_user / global / error) would hand components raw locale objects,
    // crashing React with "Objects are not valid as a React child".
    const emptyConfig = useMemo(
        () =>
            resolveConfigLocales(
                {
                    ...emptyConfigByTenant(industryRegistry),
                    common: {
                        categories: [
                            { name: "tenants", config: tenantsConfig },
                        ],
                    },
                },
                locale
            ),
        [locale]
    );

    const loadingConfig = emptyConfigByTenant(industryRegistry);

    const branding =
        tenantState.status === "resolved" && brandingState?.slug === tenantState.tenantSlug
            ? brandingState.value
            : DEFAULT_BRANDING;
    const rootValue = { availableTenants, branding };

    // Render based on tenant state

    // 0. Global routes - no tenant required, render immediately
    if (tenantState.status === "global") {
        return (
            <DashboardRootContext.Provider value={rootValue}>
                <NotificationContainer>
                    <TenantDataContainer
                        DataHandlerContainer={DashboardDataContainer}
                        activeTenantSlug=""
                        configByTenant={emptyConfig}
                        userId={session?.user?.id}
                        configState={{ status: "success", data: null }}
                        userTenants={availableTenants}
                    >
                        {children}
                    </TenantDataContainer>
                </NotificationContainer>
            </DashboardRootContext.Provider>
        );
    }

    // 1. Still resolving tenant (idle or resolving) - render with loading state
    // Pass URL slug during resolving so TenantDataContextProvider can set
    // activeTenant as soon as userTenants arrives (fixes first tenant creation issue)
    if (tenantState.status === "idle" || tenantState.status === "resolving") {
        const urlTenantSlug = typeof tenantSlug === "string" ? tenantSlug : "";

        return (
            <DashboardRootContext.Provider value={rootValue}>
                <NotificationContainer>
                    <TenantDataContainer
                        DataHandlerContainer={DashboardDataContainer}
                        activeTenantSlug={urlTenantSlug}
                        configByTenant={loadingConfig}
                        userId={session?.user?.id}
                        configState={{ status: "loading" }}
                        userTenants={availableTenants}
                    >
                        {children}
                    </TenantDataContainer>
                </NotificationContainer>
            </DashboardRootContext.Provider>
        );
    }

    // 2. New user - no tenants exist
    if (tenantState.status === "new_user") {
        return (
            <DashboardRootContext.Provider value={rootValue}>
                <NotificationContainer>
                    <TenantDataContainer
                        DataHandlerContainer={DashboardDataContainer}
                        activeTenantSlug=""
                        configByTenant={emptyConfig}
                        userId={session?.user?.id}
                        configState={{
                            status: "success",
                            data: null,
                            isNewUser: true,
                        }}
                        userTenants={availableTenants}
                    >
                        {children}
                    </TenantDataContainer>
                </NotificationContainer>
            </DashboardRootContext.Provider>
        );
    }

    // 3. Error loading tenants
    if (tenantState.status === "error") {
        return (
            <DashboardRootContext.Provider value={rootValue}>
                <NotificationContainer>
                    <TenantDataContainer
                        DataHandlerContainer={DashboardDataContainer}
                        activeTenantSlug=""
                        configByTenant={emptyConfig}
                        userId={session?.user?.id}
                        configState={{
                            status: "error",
                            message: tenantState.message,
                        }}
                        userTenants={availableTenants}
                    >
                        {children}
                    </TenantDataContainer>
                </NotificationContainer>
            </DashboardRootContext.Provider>
        );
    }

    // 4. Tenant resolved - render with configs
    // TypeScript knows tenantState.status === "resolved" here due to exhaustive checks above
    const configByTenant = resolvedConfigData ?? loadingConfig;

    return (
        <DashboardRootContext.Provider value={rootValue}>
            <NotificationContainer>
                <TenantDataContainer
                    DataHandlerContainer={DashboardDataContainer}
                    activeTenantSlug={
                        tenantState.status === "resolved"
                            ? tenantState.tenantSlug
                            : ""
                    }
                    configByTenant={configByTenant}
                    userId={session?.user?.id}
                    configState={configState}
                    userTenants={availableTenants}
                >
                    {children}
                </TenantDataContainer>
            </NotificationContainer>
        </DashboardRootContext.Provider>
    );
}

export { DashboardContext };

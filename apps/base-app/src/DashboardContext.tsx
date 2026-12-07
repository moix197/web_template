import { NotificationContainer } from "@moix197/notifications";
import { DashboardDataContainer } from "@moix197/dashboard";
import { TenantDataContainer } from "@moix197/workspaces";
import { useParams, useRouter, usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { getCall } from "@moix197/base-ui";
import { useUserSessionData } from "@moix197/auth";
import {
    getCachedConfigs,
    setCachedConfigs,
    ConfigState,
    TenantState,
    getUserLastTenantSlug,
    setUserLastTenantSlug,
} from "@moix197/helpers";
import type {
    CategoryConfig,
    ClientCategoryConfig,
    ConfigIcon,
    CustomActionDef,
    NavParentDef,
} from "@moix197/helpers";
import { resolveConfigLocales, useLocale } from "@moix197/i18n";

/**
 * A `tenants` row from `/api/getData` (server JSON, not validated here): the
 * fields the dashboard reads.
 */
export type AvailableTenant = {
    _id: string;
    slug: string;
    name?: string;
    status?: string;
    industry?: string;
};

/** `/api/getData` response for the tenants list (server JSON). */
type TenantsListResponse = {
    err?: unknown;
    message?: string;
    error?: string;
    result?: { value?: AvailableTenant[] };
};

/** `/api/getFilteredConfigs` response (server JSON): role-filtered configs by category. */
type FilteredConfigsResponse = {
    err?: { message?: string } | true;
    value?: { configs?: Readonly<Record<string, ClientCategoryConfig>> };
};

// Context for user-level dashboard data (not tenant-specific)
// This exposes the list of tenants the user has access to
export const DashboardRootContext = createContext<{
    availableTenants: AvailableTenant[];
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
import videography_projects from "@/data/config/videography_projects";
import wedding_videography_tasks from "@/data/config/wedding_videography_tasks";
import weddings from "@/data/config/weddings";
import usersConfig from "@/data/config/users";
import plansConfig from "@/data/config/plans";
import paymentsConfig from "@/data/config/payments";
import merchantAccountConfig from "@/data/config/merchantAccount";
import tenantsConfig from "./data/config/tenants";
import userTenantsConfig from "./data/config/userTenants";
import invitesConfig from "./data/config/invites";
import subscriptionsConfig from "./data/config/subscriptions";
import contactsConfig from "./data/config/contacts";
import expensesConfig from "./data/config/expenses";
import membershipsConfig from "./data/config/memberships";
import interestsConfig from "./data/config/interests";
import transactionsConfig from "@/data/config/transactions";
import addonsConfig from "@/data/config/addons";
import deliverablesConfig from "@/data/config/deliverables";
import notificationsConfig from "@/data/config/notifications";
import filterPresetsConfig from "@/data/config/filterPresets";
import invoicesConfig from "@/data/config/invoices";
import fileSystemConfig from "@/data/config/fileSystem";
import commentsConfig from "@/data/config/comments";
import emailIntegrationsConfig from "@/data/config/emailIntegrations";
import incomingEmailsConfig from "@/data/config/incomingEmails";
import aiEmailDraftsConfig from "@/data/config/aiEmailDrafts";
import discardedEmailsConfig from "@/data/config/discardedEmails";
import shootSessionsConfig from "@/data/config/shoot_sessions";
import queueJobHistoryConfig from "@/data/config/queueJobHistory";
import userActivityConfig from "@/data/config/userActivity";
import userPreferencesConfig from "@/data/config/userPreferences";

/** Non-serializable config parts the API cannot send, merged back in by category. */
type ConfigMetadataEntry = {
    icon?: ConfigIcon;
    customActions?: readonly CustomActionDef[];
    navParentDef?: NavParentDef;
};

/** A config's `data.icon` (configs not declared via `defineCategoryConfig` type `data` loosely). */
function iconOf(cfg: {
    readonly data: { readonly name: string; readonly icon?: ConfigIcon };
}): ConfigIcon | undefined {
    return cfg.data?.icon;
}

/** The `data` keys the nav-parent discovery reads. */
type NavParentSource = {
    readonly data: Pick<CategoryConfig["data"], "name" | "configName" | "navParentDef">;
};

// Metadata map for non-serializable properties (icons, customActions, etc.)
const configMetadata: Record<string, ConfigMetadataEntry> = {
    users: { icon: iconOf(usersConfig) },
    tenants: { icon: iconOf(tenantsConfig) },
    userTenants: { icon: iconOf(userTenantsConfig) },
    invites: { icon: iconOf(invitesConfig) },
    payments: { icon: iconOf(paymentsConfig) },
    transactions: { icon: iconOf(transactionsConfig) },
    contacts: { icon: iconOf(contactsConfig) },
    plans: { icon: iconOf(plansConfig) },
    expenses: { icon: iconOf(expensesConfig) },
    merchantAccounts: { icon: iconOf(merchantAccountConfig) },
    subscriptions: { icon: iconOf(subscriptionsConfig) },
    memberships: { icon: iconOf(membershipsConfig) },
    projects: { icon: iconOf(videography_projects) },
    tasks: {
        icon: iconOf(wedding_videography_tasks),
        customActions: wedding_videography_tasks.itemsTable?.customActions,
    },
    weddings: { icon: iconOf(weddings) },
    interests: { icon: iconOf(interestsConfig) },
    addons: { icon: iconOf(addonsConfig) },
    deliverables: { icon: iconOf(deliverablesConfig) },
    notifications: { icon: iconOf(notificationsConfig) },
    filterPresets: { icon: iconOf(filterPresetsConfig) },
    invoices: { icon: iconOf(invoicesConfig) },
    fileSystem: { icon: iconOf(fileSystemConfig) },
    comments: { icon: iconOf(commentsConfig) },
    emailIntegrations: { icon: iconOf(emailIntegrationsConfig) },
    incomingEmails: { icon: iconOf(incomingEmailsConfig) },
    aiEmailDrafts: { icon: iconOf(aiEmailDraftsConfig) },
    discardedEmails: { icon: iconOf(discardedEmailsConfig) },
    shoot_sessions: { icon: iconOf(shootSessionsConfig) },
    queueJobHistory: { icon: iconOf(queueJobHistoryConfig) },
    userActivity: { icon: iconOf(userActivityConfig) },
    userPreferences: { icon: iconOf(userPreferencesConfig) },
};

// Auto-discover navParentDef from all imported configs and merge into configMetadata.
// This allows any config to define a nav parent group (with icon) without manually
// registering it here — just set navParentDef in the config's data field.
const _allImportedConfigs: readonly NavParentSource[] = [
    videography_projects, wedding_videography_tasks, weddings, usersConfig, plansConfig,
    paymentsConfig, merchantAccountConfig, tenantsConfig, userTenantsConfig, invitesConfig,
    subscriptionsConfig, contactsConfig, expensesConfig, membershipsConfig, interestsConfig,
    transactionsConfig, addonsConfig, deliverablesConfig, notificationsConfig, filterPresetsConfig,
    invoicesConfig, fileSystemConfig, commentsConfig, emailIntegrationsConfig, incomingEmailsConfig,
    aiEmailDraftsConfig, discardedEmailsConfig, shootSessionsConfig, queueJobHistoryConfig,
    userActivityConfig,
    userPreferencesConfig,
];
_allImportedConfigs.forEach((cfg) => {
    const parentDef = cfg.data?.navParentDef;
    const cfgKey = cfg.data?.configName || cfg.data?.name;
    if (parentDef && cfgKey) {
        if (!configMetadata[cfgKey]) configMetadata[cfgKey] = {};
        configMetadata[cfgKey].navParentDef = parentDef;
    }
});

// Reserved paths that don't belong to a tenant (global routes)
const GLOBAL_ROUTE_PREFIXES = [
    "/dashboard/workspaces", // Create new workspace
    "/dashboard/acceptinvite", // Accept invite
    "/dashboard/settings", // User settings (future)
    "/dashboard/profile", // User profile (future)
];

function isGlobalRoute(pathname: string | null): boolean {
    if (!pathname) return false;
    return GLOBAL_ROUTE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function DashboardContext({ children }: { children: React.ReactNode }) {
    const { tenantSlug } = useParams();
    const { session } = useUserSessionData();
    const router = useRouter();
    const pathname = usePathname();
    const { locale } = useLocale();

    // Tenant resolution state (discriminated union)
    const [tenantState, setTenantState] = useState<TenantState>({
        status: "idle",
    });

    // Config loading state
    const [configState, setConfigState] = useState<ConfigState>({
        status: "idle",
    });

    // Available tenants - list of tenants the user has access to (single source of truth)
    // Note: This is different from "userTenants" collection which stores membership records
    const [availableTenants, setAvailableTenants] = useState<AvailableTenant[]>([]);

    // Tenant Resolution, step 1 (synchronous transitions, adjusted during render
    // when the inputs change instead of in an effect).
    // Priority: Global routes > skip when already resolved > resolving (fetch in Effect 1)
    const userId = session?.user?.id;
    const resolveKey = userId ? `${userId}|${tenantSlug}|${pathname}` : null;
    // lastResolve.userId survives a logout (null key) so the next sign-in can tell
    // whether the user changed.
    const [lastResolve, setLastResolve] = useState<{
        key: string | null;
        userId: string | undefined;
    }>({ key: null, userId: undefined });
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
                const response: TenantsListResponse | undefined = await getCall(
                    "/api/getData",
                    { category: "tenants" },
                );
                if (cancelled) return;

                // Detect a genuine error response BEFORE coercing tenants.
                // A 500 / transient backend error returns { err: true, message }
                // (or lacks the expected result.value array). Treating that as
                // an empty tenant list would wrongly redirect the user off their
                // tenant URL as a "new user". Do NOT redirect on error.
                if (response?.err || !Array.isArray(response?.result?.value)) {
                    console.error("Failed to fetch workspaces:", response);
                    setTenantState({
                        status: "error",
                        message:
                            response?.message ||
                            response?.error ||
                            "Failed to load workspaces",
                    });
                    return;
                }

                const tenants = response.result.value;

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
                const firstTenant = tenants[0];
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
    } | null>(null);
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

        // Latest-wins: a newer tenant/user (or unmount) makes this run stale
        let cancelled = false;

        // Fetch fresh configs in background
        async function fetchFilteredConfigs() {
            try {
                const response: FilteredConfigsResponse | undefined =
                    await getCall("/api/getFilteredConfigs", {
                        tenantSlug: resolvedSlug,
                    });

                if (cancelled) return;

                if (response?.err) {
                    console.error(
                        "Error fetching filtered configs:",
                        response.err,
                    );
                    setConfigState({
                        status: "error",
                        // `err` is `true` on apiHandler errors (its text is
                        // `response.message`), so this falls back to the default.
                        message:
                            (response.err === true
                                ? undefined
                                : response.err.message) ||
                            "Failed to load configs",
                    });
                    return;
                }

                const configs = response?.value?.configs || {};

                // Merge filtered configs with local metadata (icons, customActions, navParentDef)
                const enrichedConfigs = Object.entries(configs).reduce<
                    Record<string, ClientCategoryConfig>
                >(
                    (acc, [name, config]) => {
                        acc[name] = {
                            ...config,
                            data: {
                                ...config.data,
                                icon: configMetadata[name]?.icon,
                                ...(configMetadata[name]?.navParentDef && {
                                    navParentDef: configMetadata[name].navParentDef,
                                }),
                            },
                            itemsTable: config.itemsTable
                                ? {
                                      ...config.itemsTable,
                                      customActions:
                                          configMetadata[name]?.customActions ||
                                          config.itemsTable.customActions,
                                  }
                                : config.itemsTable,
                        };
                        return acc;
                    },
                    {},
                );

                // Transform enriched configs into the format expected by TenantDataContainer
                const configByTenant = {
                    common: {
                        categories: Object.entries(enrichedConfigs)
                            .filter(([name]) =>
                                [
                                    "users",
                                    "tenants",
                                    "userTenants",
                                    "invites",
                                    "payments",
                                    "transactions",
                                    "contacts",
                                    "plans",
                                    "applied_plans",
                                    "applied_expenses",
                                    "expenses",
                                    "merchantAccounts",
                                    "subscriptions",
                                    "memberships",
                                    "notifications",
                                    "filterPresets",
                                    "invoices",
                                    "fileSystem",
                                    "comments",
                                    "emailIntegrations",
                                    "incomingEmails",
                                    "aiEmailDrafts",
                                    "aiContexts",
                                    "discardedEmails",
                                    "queueJobHistory",
                                    "userActivity",
                                    "userPreferences",
                                ].includes(name),
                            )
                            .map(([name, config]) => ({ name, config })),
                    },
                    system: {
                        categories: Object.entries(enrichedConfigs)
                            .filter(([name]) =>
                                ["addons", "invoices"].includes(name),
                            )
                            .map(([name, config]) => ({ name, config })),
                    },
                    weddings: {
                        categories: Object.entries(enrichedConfigs)
                            .filter(([name]) =>
                                [
                                    "projects",
                                    "weddings",
                                    "addons",
                                    "applied_addons",
                                    "tasks",
                                    "interests",
                                    "deliverables",
                                    "applied_deliverables",
                                    "shoot_sessions",
                                ].includes(name),
                            )
                            .map(([name, config]) => ({ name, config })),
                    },
                    gyms: {
                        categories: [],
                    },
                };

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
    }, [tenantState, session?.user?.id]);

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
                    common: {
                        categories: [
                            { name: "tenants", config: tenantsConfig },
                        ],
                    },
                    weddings: { categories: [] },
                    gyms: { categories: [] },
                    system: { categories: [] },
                },
                locale
            ),
        [locale]
    );

    const loadingConfig = {
        common: { categories: [] },
        weddings: { categories: [] },
        gyms: { categories: [] },
        system: { categories: [] },
    };

    // Render based on tenant state

    // 0. Global routes - no tenant required, render immediately
    if (tenantState.status === "global") {
        return (
            <DashboardRootContext.Provider value={{ availableTenants }}>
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
            <DashboardRootContext.Provider value={{ availableTenants }}>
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
            <DashboardRootContext.Provider value={{ availableTenants }}>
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
            <DashboardRootContext.Provider value={{ availableTenants }}>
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
        <DashboardRootContext.Provider value={{ availableTenants }}>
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

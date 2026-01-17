import { NotificationContainer } from "@moix197/notifications";
import { DashboardDataContainer } from "@moix197/dashboard";
import { TenantDataContainer } from "@moix197/workspaces";
import { useParams } from "next/navigation";
import { useContext, useEffect, useState } from "react";
import { getCall } from "@moix197/base-ui";
import { UserSessionDataContext } from "@moix197/auth";
import { getCachedConfigs, setCachedConfigs } from "@moix197/helpers";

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
import notificationsConfig from "@/data/config/notifications";
import filterPresetsConfig from "@/data/config/filterPresets";
import invoicesConfig from "@/data/config/invoices";
import fileSystemConfig from "@/data/config/fileSystem";
import commentsConfig from "@/data/config/comments";

// Metadata map for non-serializable properties (icons, customActions, etc.)
const configMetadata: Record<string, any> = {
    users: { icon: (usersConfig.data as any)?.icon },
    tenants: { icon: (tenantsConfig.data as any)?.icon },
    userTenants: { icon: (userTenantsConfig.data as any)?.icon },
    invites: { icon: (invitesConfig.data as any)?.icon },
    payments: { icon: (paymentsConfig.data as any)?.icon },
    transactions: { icon: (transactionsConfig.data as any)?.icon },
    contacts: { icon: (contactsConfig.data as any)?.icon },
    plans: { icon: (plansConfig.data as any)?.icon },
    expenses: { icon: (expensesConfig.data as any)?.icon },
    merchantAccounts: { icon: (merchantAccountConfig.data as any)?.icon },
    subscriptions: { icon: (subscriptionsConfig.data as any)?.icon },
    memberships: { icon: (membershipsConfig.data as any)?.icon },
    projects: { icon: (videography_projects.data as any)?.icon },
    tasks: {
        icon: (wedding_videography_tasks.data as any)?.icon,
        customActions: wedding_videography_tasks.itemsTable?.customActions, // Preserve customActions with icons
    },
    weddings: { icon: (weddings.data as any)?.icon },
    interests: { icon: (interestsConfig.data as any)?.icon },
    addons: { icon: (addonsConfig.data as any)?.icon },
    notifications: { icon: (notificationsConfig.data as any)?.icon },
    filterPresets: { icon: (filterPresetsConfig.data as any)?.icon },
    invoices: { icon: (invoicesConfig.data as any)?.icon },
    fileSystem: { icon: (fileSystemConfig.data as any)?.icon },
    comments: { icon: (commentsConfig.data as any)?.icon },
};

function DashboardContext({ children }: { children: React.ReactNode }) {
    const { tenantSlug } = useParams();
    const { session } = useContext(UserSessionDataContext);

    const [filteredConfigs, setFilteredConfigs] = useState<any>(null);
    const [configsLoading, setConfigsLoading] = useState(true);
    const [initialCheckDone, setInitialCheckDone] = useState(false);

    // Check cache once, then fetch fresh configs
    useEffect(() => {
        // Handle case where no tenant selected
        if (!tenantSlug) {
            setConfigsLoading(false);
            setInitialCheckDone(true);
            return;
        }

        // Wait for session to be ready
        if (!session?.user?.id) {
            return;
        }

        // Check cache synchronously (instant, no delay)
        const cached = getCachedConfigs(tenantSlug as string, session.user.id);

        if (cached) {
            setFilteredConfigs(cached);
            setConfigsLoading(false);
        }

        // Mark that we've checked cache (allows rendering to proceed)
        setInitialCheckDone(true);

        // Fetch fresh configs in background
        async function fetchFilteredConfigs() {
            try {
                const response = await getCall("/api/getFilteredConfigs", {
                    tenantSlug: tenantSlug as string,
                });

                if (response?.err) {
                    console.error(
                        "Error fetching filtered configs:",
                        response.err
                    );
                    setConfigsLoading(false);
                    return;
                }

                const configs = response?.value?.configs || {};

                // Merge filtered configs with local metadata (icons, customActions)
                const enrichedConfigs = Object.entries(configs).reduce(
                    (acc: any, [name, config]: [string, any]) => {
                        acc[name] = {
                            ...config,
                            data: {
                                ...config.data,
                                icon: configMetadata[name]?.icon, // Add icon from local
                            },
                            // Preserve customActions with their icons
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
                    {}
                );

                // Transform enriched configs into the format expected by TenantDataContainer
                const configByTenant = {
                    common: {
                        categories: Object.entries(enrichedConfigs)
                            .filter(([name]) =>
                                // Common categories that belong to all industries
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
                                    "expenses",
                                    "merchantAccounts",
                                    "subscriptions",
                                    "memberships",
                                    "notifications",
                                    "filterPresets",
                                    "invoices",
                                    "fileSystem",
                                    "comments",
                                ].includes(name)
                            )
                            .map(([name, config]) => ({ name, config })),
                    },
                    system: {
                        categories: Object.entries(enrichedConfigs)
                            .filter(([name]) =>
                                // Wedding-specific categories
                                ["addons", "invoices"].includes(name)
                            )
                            .map(([name, config]) => ({ name, config })),
                    },
                    weddings: {
                        categories: Object.entries(enrichedConfigs)
                            .filter(([name]) =>
                                // Wedding-specific categories
                                [
                                    "projects",
                                    "weddings",
                                    "addons",
                                    "applied_addons",
                                    "tasks",
                                    "interests",
                                ].includes(name)
                            )
                            .map(([name, config]) => ({ name, config })),
                        apiEndpoints: {
                            getData: "/api/getData",
                        },
                    },
                    gyms: {
                        categories: [],
                    },
                };

                setFilteredConfigs(configByTenant);
                setConfigsLoading(false);

                // Cache the configs for next visit
                if (session?.user?.id) {
                    setCachedConfigs(
                        tenantSlug as string,
                        session.user.id,
                        configByTenant
                    );
                }
            } catch (error) {
                console.error("Failed to fetch configs:", error);
                setConfigsLoading(false);
            }
        }

        fetchFilteredConfigs();
    }, [tenantSlug, session?.user?.id]); // Re-fetch when tenant or user changes

    // If no tenant selected (e.g., at /dashboard root), render without data container

    if (!tenantSlug) {
        // Provide empty context so layout doesn't crash
        return (
            <NotificationContainer>
                <TenantDataContainer
                    DataHandlerContainer={DashboardDataContainer}
                    activeTenantSlug=""
                    configByTenant={{
                        common: {
                            categories: [
                                { name: "tenants", config: tenantsConfig },
                            ],
                        },
                        weddings: { categories: [] },
                        gyms: { categories: [] },
                    }}
                    userId={session?.user?.id}
                >
                    {children}
                </TenantDataContainer>
            </NotificationContainer>
        );
    }

    // Block rendering until we've checked cache (show invisible placeholder matching dashboard background)
    if (!initialCheckDone) {
        return <div className="min-h-screen bg-primary" />;
    }

    // Empty config structure for loading state
    const loadingConfig = {
        common: { categories: [] },
        weddings: { categories: [] },
        gyms: { categories: [] },
        system: { categories: [] },
    };

    // Always render layout with loading state passed through context
    return (
        <NotificationContainer>
            <TenantDataContainer
                DataHandlerContainer={DashboardDataContainer}
                activeTenantSlug={tenantSlug as string}
                configByTenant={filteredConfigs || loadingConfig}
                userId={session?.user?.id}
                configsLoading={configsLoading || !filteredConfigs}
            >
                {children}
            </TenantDataContainer>
        </NotificationContainer>
    );
}

export { DashboardContext };

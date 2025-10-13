import { NotificationContainer } from "@moix197/notifications";
import { DashboardDataContainer, useDashboardData } from "@moix197/dashboard";
import { TenantDataContainer, useTenantData } from "@moix197/workspaces";
import { useParams } from "next/navigation";
import { useContext, useEffect, useState } from "react";
import { getCall } from "@moix197/base-ui";
import { UserSessionDataContext } from "@moix197/auth";

// Import configs for metadata only (icons, etc.) - not for filtering
import videography_projects from "@/data/config/videography_projects";
import videography_tasks from "@/data/config/videography_tasks";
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
        icon: (videography_tasks.data as any)?.icon,
        customActions: videography_tasks.itemsTable?.customActions, // Preserve customActions with icons
    },
    weddings: { icon: (weddings.data as any)?.icon },
    interests: { icon: (interestsConfig.data as any)?.icon },
    addons: { icon: (addonsConfig.data as any)?.icon },
    notifications: { icon: (notificationsConfig.data as any)?.icon },
};

function DashboardContextInner({ children }: { children: React.ReactNode }) {
    const { tenantSlug } = useParams();
    const { session } = useContext(UserSessionDataContext);
    const { activeTenant } = useTenantData();
    const [filteredConfigs, setFilteredConfigs] = useState<any>(null);
    const [configsLoading, setConfigsLoading] = useState(true);
    const [currentUserTenant, setCurrentUserTenant] = useState<any>(null);

    // Fetch the userTenant record for current user + active tenant
    useDashboardData(
        "userTenants",
        setCurrentUserTenant,
        false,
        session?.user?.id && activeTenant?._id
            ? { userId: session.user.id, tenantId: activeTenant._id }
            : null
    );

    const userTenantId = currentUserTenant?.[0]?._id;

    // Fetch filtered configs from server on mount
    useEffect(() => {
        // Don't fetch if no tenant selected yet
        if (!tenantSlug) {
            setConfigsLoading(false);
            return;
        }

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
                                ].includes(name)
                            )
                            .map(([name, config]) => ({ name, config })),
                    },
                    weddings: {
                        categories: Object.entries(enrichedConfigs)
                            .filter(([name]) =>
                                // Wedding-specific categories
                                [
                                    "addons",
                                    "applied_addons",
                                    "projects",
                                    "tasks",
                                    "weddings",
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
            } catch (error) {
                console.error("Failed to fetch configs:", error);
                setConfigsLoading(false);
            }
        }

        fetchFilteredConfigs();
    }, [tenantSlug]); // Re-fetch when tenant changes

    // If no tenant selected (e.g., at /dashboard root), render without data container

    if (!tenantSlug) {
        // Provide empty context so layout doesn't crash
        return (
            <NotificationContainer>
                <TenantDataContainer
                    DataHandlerContainer={DashboardDataContainer}
                    activeTenantSlug=""
                    userTenantId={userTenantId}
                    configByTenant={{
                        common: { categories: [] },
                        weddings: { categories: [] },
                        gyms: { categories: [] },
                    }}
                >
                    {children}
                </TenantDataContainer>
            </NotificationContainer>
        );
    }

    // Show loading while configs are being fetched
    if (configsLoading || !filteredConfigs) {
        return (
            <NotificationContainer>
                <div className="flex h-screen items-center justify-center bg-gray-900 text-white">
                    <div>Loading workspace...</div>
                </div>
            </NotificationContainer>
        );
    }

    // Render with filtered configs

    return (
        <NotificationContainer>
            <TenantDataContainer
                DataHandlerContainer={DashboardDataContainer}
                activeTenantSlug={tenantSlug as string}
                userTenantId={userTenantId}
                configByTenant={filteredConfigs}
            >
                {children}
            </TenantDataContainer>
        </NotificationContainer>
    );
}

// Wrapper to provide DashboardDataContainer context for useDashboardData hook
function DashboardContext({ children }: { children: React.ReactNode }) {
    return (
        <TenantDataContainer
            DataHandlerContainer={DashboardDataContainer}
            activeTenantSlug=""
            configByTenant={{
                common: { categories: [] },
                weddings: { categories: [] },
                gyms: { categories: [] },
            }}
        >
            <DashboardContextInner>{children}</DashboardContextInner>
        </TenantDataContainer>
    );
}

export { DashboardContext };

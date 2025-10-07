import { NotificationContainer } from "@moix197/notifications";
import { DashboardDataContainer } from "@moix197/dashboard";
import { TenantDataContainer } from "@moix197/workspaces";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { getCall } from "@moix197/base-ui";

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

// Metadata map for non-serializable properties (icons, customActions, etc.)
const configMetadata: Record<string, any> = {
    users: { icon: usersConfig.data.icon },
    tenants: { icon: tenantsConfig.data.icon },
    userTenants: { icon: userTenantsConfig.data.icon },
    invites: { icon: invitesConfig.data.icon },
    payments: { icon: paymentsConfig.data.icon },
    transactions: { icon: transactionsConfig.data.icon },
    contacts: { icon: contactsConfig.data.icon },
    plans: { icon: plansConfig.data.icon },
    expenses: { icon: expensesConfig.data.icon },
    merchantAccounts: { icon: merchantAccountConfig.data.icon },
    subscriptions: { icon: subscriptionsConfig.data.icon },
    memberships: { icon: membershipsConfig.data.icon },
    projects: { icon: videography_projects.data.icon },
    tasks: {
        icon: videography_tasks.data.icon,
        customActions: videography_tasks.itemsTable?.customActions // Preserve customActions with icons
    },
    weddings: { icon: weddings.data.icon },
    interests: { icon: interestsConfig.data.icon },
};

function DashboardContext({ children }: { children: React.ReactNode }) {
    const { tenantSlug } = useParams();
    const [filteredConfigs, setFilteredConfigs] = useState<any>(null);
    const [configsLoading, setConfigsLoading] = useState(true);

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
                            itemsTable: config.itemsTable ? {
                                ...config.itemsTable,
                                customActions: configMetadata[name]?.customActions || config.itemsTable.customActions
                            } : config.itemsTable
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
                                    "expenses",
                                    "merchantAccounts",
                                    "subscriptions",
                                    "memberships",
                                ].includes(name)
                            )
                            .map(([name, config]) => ({ name, config })),
                    },
                    weddings: {
                        categories: Object.entries(enrichedConfigs)
                            .filter(([name]) =>
                                // Wedding-specific categories
                                [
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
                configByTenant={filteredConfigs}
            >
                {children}
            </TenantDataContainer>
        </NotificationContainer>
    );
}
export { DashboardContext };

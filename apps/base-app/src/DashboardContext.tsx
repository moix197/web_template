import { NotificationContainer } from "@moix197/notifications";
import { DashboardDataContainer } from "@moix197/dashboard";

import paymentsMethodsConfig from "@/data/config/paymentMethods";
import booksConfig from "@/data/config/books";
import transactionsConfig from "@/data/config/transactions";
import usersConfig from "@/data/config/users";
import plansConfig from "@/data/config/plans";
import paymentsConfig from "@/data/config/payments";
import merchantAccountConfig from "@/data/config/merchantAccount";
import tenantsConfig from "./data/config/tenants";
import userTenantsConfig from "./data/config/userTenants";
import invitesConfig from "./data/config/invites";
import subscriptionsConfig from "./data/config/subscriptions";

import { TenantDataContainer } from "@moix197/workspaces";
import { useParams } from "next/navigation";

const dashboardConfig = {
    common: {
        categories: [
            {
                name: "users",
                config: usersConfig,
            },
            {
                name: "tenants",
                config: tenantsConfig,
            },
            {
                name: "userTenants",
                config: userTenantsConfig,
            },
            {
                name: "invites",
                config: invitesConfig,
            },
            {
                name: "payments",
                config: paymentsConfig,
            },
            {
                name: "transactions",
                config: transactionsConfig,
            },
            {
                name: "plans",
                config: plansConfig,
            },
            {
                name: "merchantAccounts",
                config: merchantAccountConfig,
            },
            {
                name: "subscriptions",
                config: subscriptionsConfig,
            },
        ],
    },
    weddings: {
        categories: [
            {
                name: "books",
                config: booksConfig,
            },

            // Add more categories as needed
        ],
        apiEndpoints: {
            getData: "/api/getData",
        },
    },
    gyms: {
        categories: [],
    },
};

function DashboardContext({ children }: { children: React.ReactNode }) {
    const { tenantSlug } = useParams();

    return (
        <NotificationContainer>
            <TenantDataContainer
                DataHandlerContainer={DashboardDataContainer}
                activeTenantSlug={tenantSlug}
                configByTenant={dashboardConfig}
            >
                {children}
            </TenantDataContainer>
            {/*<DashboardDataContainer config={dashboardConfig}>
					{children}
				</DashboardDataContainer>*/}
        </NotificationContainer>
    );
}
export { DashboardContext };

import { NotificationContainer } from "@moix197/notifications";
import { DashboardDataContainer } from "@moix197/dashboard";

import paymentsMethodsConfig from "@/data/config/paymentMethods";
import booksConfig from "@/data/config/books";
import videography_projects from "@/data/config/videography_projects";
import videography_tasks from "@/data/config/videography_tasks";
import weddings from "@/data/config/weddings";
import transactionsConfig from "@/data/config/transactions";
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
                name: "contacts",
                config: contactsConfig,
            },
            {
                name: "plans",
                config: plansConfig,
            },
            {
                name: "expenses",
                config: expensesConfig,
            },
            {
                name: "merchantAccounts",
                config: merchantAccountConfig,
            },
            {
                name: "subscriptions",
                config: subscriptionsConfig,
            },
            {
                name: "memberships",
                config: membershipsConfig,
            },
        ],
    },
    weddings: {
        categories: [
            {
                name: "projects",
                config: videography_projects,
            },
            {
                name: "tasks",
                config: videography_tasks,
            },
            {
                name: "weddings",
                config: weddings,
            },
            {
                name: "interests",
                config: interestsConfig,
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
                activeTenantSlug={tenantSlug as string}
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

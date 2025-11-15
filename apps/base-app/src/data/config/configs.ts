import books from "./books";
import plans from "./plans";
//import paymentMethods from "./paymentMethods";
import payments from "./payments";
import subscriptions from "./subscriptions";
import transactions from "./transactions";
import invoices from "./invoices";
import users from "./users";
import tenants from "./tenants";
import userTenants from "./userTenants";
import invites from "./invites";
import merchantAccounts from "./merchantAccount";
import checkoutSessions from "./checkoutSessions";
import contacts from "./contacts";
import expenses from "./expenses";
import expensesModels from "./expensesModels";
import videography_projects from "./videography_projects";
import videography_tasks from "./videography_tasks";
import weddings from "./weddings";
import tasks from "./tasks";
import comments from "./comments";
import interests from "./interests";
import memberships from "./memberships";
import addons from "./addons";
import applied_addons from "./applied_addons";
import applied_plans from "./applied_plans";
import notifications from "./notifications";
import filterPresets from "./filterPresets";
import fileSystem from "./fileSystem";
import relationships from "./relationships";

const basicConfigs = {
    books,
    plans,
    //paymentMethods,
    merchantAccounts,
    payments,
    transactions,
    invoices,
    users,
    tenants,
    userTenants,
    subscriptions,
    invites,
    checkoutSessions,
    contacts,
    expenses,
    expensesModels,
    videography_projects,
    videography_tasks,
    weddings,
    tasks,
    comments,
    interests,
    memberships,
    notifications,
    addons,
    applied_addons,
    applied_plans,
    filterPresets,
    fileSystem,
    relationships,
};

const dashboardConfig = {
    common: {
        users,
        tenants,
        userTenants,
        invites,
        payments,
        contacts,
        //paymentMethods,
        merchantAccounts,
        subscriptions,
        transactions,
        invoices,
        plans,
        checkoutSessions,
        expenses,
        expensesModels,
        tasks,
        comments,
        memberships,
        notifications,
        addons,
        applied_addons,
        applied_plans,
        filterPresets,
        fileSystem,
        relationships,
    },
    weddings: {
        projects: videography_projects,
        tasks: videography_tasks,
        weddings,
        interests,
    },
    system: { books },
    gyms: { transactions },
};

import type { DashboardConfigs } from "@/types/configs";

function getConfigByCategory(tenantIndustry: string): DashboardConfigs {
    return {
        ...dashboardConfig.common,
        ...(tenantIndustry
            ? dashboardConfig[tenantIndustry as keyof typeof dashboardConfig]
            : {}),
    } as DashboardConfigs;
}

export { basicConfigs, getConfigByCategory };

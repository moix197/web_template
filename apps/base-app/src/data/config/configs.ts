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
import wedding_videography_tasks from "./wedding_videography_tasks";
import weddings from "./weddings";
import tasks from "./tasks";
import comments from "./comments";
import interests from "./interests";
import memberships from "./memberships";
import addons from "./addons";
import applied_addons from "./applied_addons";
import applied_expenses from "./applied_expenses";
import applied_plans from "./applied_plans";
import deliverables from "./deliverables";
import applied_deliverables from "./applied_deliverables";
import notifications from "./notifications";
import filterPresets from "./filterPresets";
import fileSystem from "./fileSystem";
import relationships from "./relationships";
import homeWeddings from "./home_weddings";
import homeGyms from "./home_gyms";
import homeSystem from "./home_system";
import emailIntegrations from "./emailIntegrations";
import incomingEmails from "./incomingEmails";
import aiEmailDrafts from "./aiEmailDrafts";
import aiContexts from "./aiContexts";
import discardedEmails from "./discardedEmails";
import shoot_sessions from "./shoot_sessions";
import queueJobHistory from "./queueJobHistory";
import userActivity from "./userActivity";
import userPreferences from "./userPreferences";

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
    wedding_videography_tasks,
    weddings,
    tasks,
    comments,
    interests,
    memberships,
    notifications,
    addons,
    applied_addons,
    applied_expenses,
    applied_plans,
    deliverables,
    applied_deliverables,
    filterPresets,
    fileSystem,
    relationships,
    emailIntegrations,
    incomingEmails,
    aiEmailDrafts,
    aiContexts,
    discardedEmails,
    shoot_sessions,
    queueJobHistory,
    userActivity,
    userPreferences,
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
        applied_expenses,
        applied_plans,
        filterPresets,
        fileSystem,
        relationships,
        emailIntegrations,
        incomingEmails,
        aiEmailDrafts,
        aiContexts,
        discardedEmails,
        queueJobHistory,
        userActivity,
        userPreferences,
    },
    weddings: {
        projects: videography_projects,
        tasks: wedding_videography_tasks,
        weddings,
        interests,
        deliverables,
        applied_deliverables,
        shoot_sessions,
    },
    system: { books },
    gyms: { transactions },
};

import type { DashboardConfigs, HomeConfig } from "@/types/configs";

function getConfigByCategory(tenantIndustry: string | null | undefined): DashboardConfigs {
    return {
        ...dashboardConfig.common,
        ...(tenantIndustry
            ? dashboardConfig[tenantIndustry as keyof typeof dashboardConfig]
            : {}),
    } as unknown as DashboardConfigs;
}

/**
 * Home page configurations per industry
 * Each industry can define custom dashboard widgets for different roles
 */
const homePageConfigs = {
    weddings: homeWeddings,
    gyms: homeGyms,
    system: homeSystem,
};

/**
 * Get home page configuration for a specific industry
 * @param industry - The industry identifier (e.g., "weddings", "gyms")
 * @returns HomeConfig object with dashboard widgets, or null if not configured
 */
export function getHomeConfig(industry: string): HomeConfig | null {
    return homePageConfigs[industry as keyof typeof homePageConfigs] || null;
}

export { basicConfigs, getConfigByCategory };

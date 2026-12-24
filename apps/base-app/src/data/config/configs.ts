import books from "./books";
import plans from "./plans";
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
import emailIntegrations from "./emailIntegrations";
import incomingEmails from "./incomingEmails";
import aiEmailDrafts from "./aiEmailDrafts";
import aiContexts from "./aiContexts";
import discardedEmails from "./discardedEmails";
import shoot_sessions from "./shoot_sessions";
import queueJobHistory from "./queueJobHistory";
import userActivity from "./userActivity";
import userPreferences from "./userPreferences";
import { settings } from "@moix197/product";
import type { CategoryConfigMap, IndustryConfigRegistry } from "@moix197/helpers";
import type { HomeConfig } from "@/types/configs";
// Relative imports: the MCP server `require`s this file at runtime without the `@/` alias.
import { industryRegistry } from "../../industries/registry";
import { assertCategoryKeysUnique, assertInternalNamesFree, collectExtraIndustryConfigs } from "../../industries/_core/defineIndustry";
import { applyCategoryChanges, buildCategoryChanges } from "../../lib/categoryChanges";
import { filterConfigsByFeatures, isIndustryDisabled } from "../../lib/industryFeatures";

/**
 * Hand-listed configs. Keep this an object literal of identifiers imported via
 * `./<module>`: the MCP meta-schema guard parses it. Industry configs it does
 * not list are added in `allBasicConfigs` below.
 */
const basicConfigs: CategoryConfigMap = {
    books,
    plans,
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
    // Industry category maps come from the registry (src/industries/registry.ts).
    ...industryRegistry.categoriesByIndustry,
};

// Category keys are global: fail at startup on a colliding industry key.
assertCategoryKeysUnique({ common: dashboardConfig.common, basicConfigs, registry: industryRegistry });

/** Core configs the product changes (`packages/product/settings.ts`), old object -> new one. */
const categoryChanges = buildCategoryChanges(basicConfigs, settings.categoryChanges);

/** `basicConfigs` plus registry category configs it does not list yet (none for today's industries). */
const allBasicConfigs = applyCategoryChanges(
    { ...basicConfigs, ...collectExtraIndustryConfigs(basicConfigs, industryRegistry) },
    categoryChanges,
);

assertInternalNamesFree(allBasicConfigs, industryRegistry);

const industryConfigs: IndustryConfigRegistry = {
    common: applyCategoryChanges(dashboardConfig.common, categoryChanges),
    ...Object.fromEntries(
        Object.entries(industryRegistry.categoriesByIndustry).map(([key, map]) => [key, applyCategoryChanges(map, categoryChanges)]),
    ),
};

/**
 * `common` configs overlaid with the industry's, minus the categories of
 * features the industry lacks (`filterConfigsByFeatures`; legacy and unknown
 * industries have none). An industry outside `ENABLED_INDUSTRIES` gets
 * `common` only (and no features). A missing industry (bootstrap or system
 * callers with no workspace) stays unfiltered. Typed as the generic map: a
 * category is usually a runtime string, and a lookup may miss.
 */
function getConfigByCategory(tenantIndustry: string | null | undefined): CategoryConfigMap {
    if (!tenantIndustry) return { ...industryConfigs.common };
    const industryOwn = isIndustryDisabled(tenantIndustry) ? {} : industryConfigs[tenantIndustry];
    return filterConfigsByFeatures({ ...industryConfigs.common, ...industryOwn }, tenantIndustry);
}

/**
 * Home page configurations per industry (registry entries' `home`).
 * Each industry can define custom dashboard widgets for different roles
 */
const homePageConfigs: Readonly<Partial<Record<string, HomeConfig>>> = industryRegistry.homeByIndustry;

/**
 * Get home page configuration for a specific industry
 * @param industry - The industry identifier (e.g., "weddings", "gyms")
 * @returns HomeConfig object with dashboard widgets, or null if not configured
 */
export function getHomeConfig(industry: string | undefined): HomeConfig | null {
    return (industry && homePageConfigs[industry]) || null;
}

export { allBasicConfigs as basicConfigs, getConfigByCategory };

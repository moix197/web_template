/**
 * Dashboard nav derivation. The characterization rebuilds the pre-registry
 * `configMetadata` / nav filters from the same config imports and asserts the
 * derived output matches, except the pinned icon gains (plan Decision 4).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { CategoryConfig, ClientCategoryConfig } from "@moix197/helpers";
import { getConfigByCategory } from "@/data/config/configs";
import { industryRegistry } from "@/industries/registry";
import {
    buildConfigByTenant,
    buildConfigMetadata,
    COMMON_NAV_CATEGORIES,
    emptyConfigByTenant,
} from "@/industries/_core/dashboardNav";
import videography_projects from "@/data/config/videography_projects";
import wedding_videography_tasks from "@/data/config/wedding_videography_tasks";
import weddings from "@/data/config/weddings";
import usersConfig from "@/data/config/users";
import plansConfig from "@/data/config/plans";
import paymentsConfig from "@/data/config/payments";
import merchantAccountConfig from "@/data/config/merchantAccount";
import tenantsConfig from "@/data/config/tenants";
import userTenantsConfig from "@/data/config/userTenants";
import invitesConfig from "@/data/config/invites";
import subscriptionsConfig from "@/data/config/subscriptions";
import contactsConfig from "@/data/config/contacts";
import expensesConfig from "@/data/config/expenses";
import membershipsConfig from "@/data/config/memberships";
import interestsConfig from "@/data/config/interests";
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
import applied_plans from "@/data/config/applied_plans";
import applied_expenses from "@/data/config/applied_expenses";
import applied_addons from "@/data/config/applied_addons";
import applied_deliverables from "@/data/config/applied_deliverables";
import { defineIndustry } from "@/industries/_core/defineIndustry";

// --- Old DashboardContext.configMetadata, copied (icon + tasks customActions) ---
const OLD_ICON_CONFIGS: Record<string, { readonly data: object }> = {
    users: usersConfig,
    tenants: tenantsConfig,
    userTenants: userTenantsConfig,
    invites: invitesConfig,
    payments: paymentsConfig,
    transactions: transactionsConfig,
    contacts: contactsConfig,
    plans: plansConfig,
    expenses: expensesConfig,
    merchantAccounts: merchantAccountConfig,
    subscriptions: subscriptionsConfig,
    memberships: membershipsConfig,
    projects: videography_projects,
    tasks: wedding_videography_tasks,
    weddings,
    interests: interestsConfig,
    addons: addonsConfig,
    deliverables: deliverablesConfig,
    notifications: notificationsConfig,
    filterPresets: filterPresetsConfig,
    invoices: invoicesConfig,
    fileSystem: fileSystemConfig,
    comments: commentsConfig,
    emailIntegrations: emailIntegrationsConfig,
    incomingEmails: incomingEmailsConfig,
    aiEmailDrafts: aiEmailDraftsConfig,
    discardedEmails: discardedEmailsConfig,
    shoot_sessions: shootSessionsConfig,
    queueJobHistory: queueJobHistoryConfig,
    userActivity: userActivityConfig,
    userPreferences: userPreferencesConfig,
};

const OLD_NAV_CONFIGS: Array<{ data: Pick<CategoryConfig["data"], "name" | "configName" | "navParentDef"> }> = [
    ...Object.values(OLD_ICON_CONFIGS),
] as never;

// --- Old nav lists, copied ---
const OLD_COMMON = [
    "users", "tenants", "userTenants", "invites", "payments", "transactions", "contacts", "plans",
    "applied_plans", "applied_expenses", "expenses", "merchantAccounts", "subscriptions", "memberships",
    "notifications", "filterPresets", "invoices", "fileSystem", "comments", "emailIntegrations",
    "incomingEmails", "aiEmailDrafts", "aiContexts", "discardedEmails", "queueJobHistory", "userActivity",
    "userPreferences",
];
const OLD_SYSTEM = ["addons", "invoices"];
const OLD_WEDDINGS = [
    "projects", "weddings", "addons", "applied_addons", "tasks", "interests", "deliverables",
    "applied_deliverables", "shoot_sessions",
];

/** Stand-in for the server-filtered configs: every local config of the industry, keyed by category. */
function enriched(industry: string): Record<string, ClientCategoryConfig> {
    return getConfigByCategory(industry) as unknown as Record<string, ClientCategoryConfig>;
}
const names = (bucket: { categories: Array<{ name: string }> }) => bucket.categories.map((c) => c.name);

describe("buildConfigMetadata: characterization against the old configMetadata", () => {
    const metadata = buildConfigMetadata(getConfigByCategory("weddings"));
    const gained = ["applied_plans", "applied_expenses", "applied_addons", "applied_deliverables"];

    it.each(Object.entries(OLD_ICON_CONFIGS))("icon of %s is the old one (same reference)", (key, cfg) => {
        expect(metadata[key]?.icon).toBe((cfg.data as { icon?: unknown }).icon);
    });

    it("tasks keeps its local customActions by reference", () => {
        expect(metadata.tasks?.icon).toBe(wedding_videography_tasks.data.icon);
        expect(metadata.tasks?.customActions).toBe(wedding_videography_tasks.itemsTable?.customActions);
        expect(metadata.tasks?.customActions).toBeDefined();
    });

    it("no other old key gains customActions", () => {
        for (const key of Object.keys(OLD_ICON_CONFIGS).filter((k) => k !== "tasks")) {
            expect(metadata[key]?.customActions, key).toBeUndefined();
        }
    });

    it("emailIntegrations has no customActions override", () => {
        expect(metadata.emailIntegrations?.customActions).toBeUndefined();
    });

    it("navParentDef matches the old discovery for every old key", () => {
        const old: Record<string, unknown> = {};
        for (const cfg of OLD_NAV_CONFIGS) {
            const key = cfg.data?.configName || cfg.data?.name;
            if (cfg.data?.navParentDef && key) old[key] = cfg.data.navParentDef;
        }
        expect(Object.keys(old).length).toBeGreaterThan(0);
        for (const [key, def] of Object.entries(old)) expect(metadata[key]?.navParentDef, key).toBe(def);
    });

    it("contacts nav parent is the library group", () => {
        expect(metadata.contacts?.navParentDef?.key).toBe("library");
    });

    it("Intended gains: four nav items now show the icon their config declares", () => {
        const configs = { applied_plans, applied_expenses, applied_addons, applied_deliverables };
        for (const key of gained) {
            const declared = configs[key as keyof typeof configs].data.icon;
            expect(declared, key).toBeDefined();
            expect(metadata[key]?.icon, key).toBe(declared);
        }
    });
});

describe("buildConfigByTenant", () => {
    it("common bucket is the old list (config order)", () => {
        const all = enriched("weddings");
        const expected = Object.keys(all).filter((n) => OLD_COMMON.includes(n));
        expect(COMMON_NAV_CATEGORIES).toEqual(OLD_COMMON);
        expect(names(buildConfigByTenant(all, industryRegistry).common!)).toEqual(expected);
    });

    it("weddings bucket keeps config order and matches the old filter", () => {
        const all = enriched("weddings");
        const result = buildConfigByTenant(all, industryRegistry);
        expect(names(result.weddings!)).toEqual([
            "tasks", "addons", "applied_addons", "projects", "weddings", "interests", "deliverables",
            "applied_deliverables", "shoot_sessions",
        ]);
        expect(names(result.weddings!)).toEqual(Object.keys(all).filter((n) => OLD_WEDDINGS.includes(n)));
    });

    it("system bucket matches the old filter", () => {
        const all = enriched("system");
        expect(names(buildConfigByTenant(all, industryRegistry).system!)).toEqual(
            Object.keys(all).filter((n) => OLD_SYSTEM.includes(n)),
        );
    });

    it("gyms bucket is empty", () => {
        expect(buildConfigByTenant(enriched("gyms"), industryRegistry).gyms!.categories).toEqual([]);
    });

    it("an entry without navCategories shows all its category keys", () => {
        const demo = defineIndustry({
            key: "demo",
            label: { en: "Demo", es: "Demo" },
            visibility: "public",
            roles: "standard",
            categories: { a: applied_plans, b: applied_expenses },
        });
        const configs = { a: applied_plans, b: applied_expenses, c: applied_addons } as unknown as Record<
            string,
            ClientCategoryConfig
        >;
        const result = buildConfigByTenant(configs, { list: [demo] });
        expect(names(result.demo!)).toEqual(["a", "b"]);
        expect(Object.keys(result).sort()).toEqual(["common", "demo"]);
    });

    it("emptyConfigByTenant has common plus one empty bucket per registry key", () => {
        const empty = emptyConfigByTenant(industryRegistry);
        expect(Object.keys(empty).sort()).toEqual(["common", ...industryRegistry.keys].sort());
        for (const bucket of Object.values(empty)) expect(bucket.categories).toEqual([]);
    });
});

describe("dashboardNav.ts stays client-safe", () => {
    it("imports nothing server-only", () => {
        const src = readFileSync(resolve(__dirname, "../industries/_core/dashboardNav.ts"), "utf8");
        const specs = [...src.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]!);
        for (const spec of specs) {
            expect(spec).not.toMatch(/^(@\/data\/(roles|models|config\/(configs|tenants))|mongoose|mongodb|@moix197\/(db|server-helpers))/);
        }
    });
});

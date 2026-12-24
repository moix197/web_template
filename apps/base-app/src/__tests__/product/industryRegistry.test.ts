/** The weddings and gyms entries, category by category (split from core's `industryRegistry.test.ts`). */
import { describe, expect, it, vi } from "vitest";
import { basicConfigs, getConfigByCategory, getHomeConfig } from "@/data/config/configs";
import books from "@/data/config/books";
import videography_projects from "../../../../../packages/product/weddings/config/videography_projects";
import wedding_videography_tasks from "../../../../../packages/product/weddings/config/wedding_videography_tasks";
import weddings from "../../../../../packages/product/weddings/config/weddings";
import interests from "../../../../../packages/product/weddings/config/interests";
import deliverables from "../../../../../packages/product/weddings/config/deliverables";
import applied_deliverables from "../../../../../packages/product/weddings/config/applied_deliverables";
import shoot_sessions from "../../../../../packages/product/weddings/config/shoot_sessions";
import homeWeddings from "../../../../../packages/product/weddings/home";
import homeGyms from "@/data/config/home_gyms";
import homeSystem from "@/data/config/home_system";
import { FEATURE_CATEGORIES, INDUSTRY_FEATURES } from "@/industries/_core/features";
import { getIndustryFeatures } from "@/lib/industryFeatures";

// The app's own industries only, without the example app of core's tests
vi.unmock("@moix197/product");
vi.unmock("@moix197/product/server");

const loadRegistry = () => import("@/industries/registry");

/** `dashboardConfig.common` keys, in declaration order. */
const COMMON_KEYS = [
    "users",
    "tenants",
    "userTenants",
    "invites",
    "payments",
    "contacts",
    "merchantAccounts",
    "subscriptions",
    "transactions",
    "invoices",
    "plans",
    "checkoutSessions",
    "expenses",
    "expensesModels",
    "comments",
    "memberships",
    "notifications",
    "addons",
    "applied_addons",
    "applied_expenses",
    "applied_plans",
    "filterPresets",
    "fileSystem",
    "relationships",
    "emailIntegrations",
    "incomingEmails",
    "aiEmailDrafts",
    "aiContexts",
    "discardedEmails",
    "queueJobHistory",
    "userActivity",
    "userPreferences",
];

/** Core's own `basicConfigs` keys; the industries' categories follow under their map keys. */
const BASIC_CONFIG_KEYS = [
    "books",
    "plans",
    "merchantAccounts",
    "payments",
    "transactions",
    "invoices",
    "users",
    "tenants",
    "userTenants",
    "subscriptions",
    "invites",
    "checkoutSessions",
    "contacts",
    "expenses",
    "expensesModels",
    "comments",
    "memberships",
    "notifications",
    "addons",
    "applied_addons",
    "applied_expenses",
    "applied_plans",
    "filterPresets",
    "fileSystem",
    "relationships",
    "emailIntegrations",
    "incomingEmails",
    "aiEmailDrafts",
    "aiContexts",
    "discardedEmails",
    "queueJobHistory",
    "userActivity",
    "userPreferences",
];

const WEDDINGS_CATEGORIES = {
    projects: videography_projects,
    tasks: wedding_videography_tasks,
    weddings,
    interests,
    deliverables,
    applied_deliverables,
    shoot_sessions,
};

function expectCommonValues(map: ReturnType<typeof getConfigByCategory>, except: readonly string[] = []) {
    for (const key of COMMON_KEYS) {
        if (!except.includes(key)) expect(map[key], key).toBe(basicConfigs[key]);
    }
}

describe("derived config map (pins: identical before and after the registry)", () => {
    it("weddings: common keys in order, then its own", () => {
        const map = getConfigByCategory("weddings");
        expect(Object.keys(map)).toEqual([
            ...COMMON_KEYS,
            "projects",
            "tasks",
            "weddings",
            "interests",
            "deliverables",
            "applied_deliverables",
            "shoot_sessions",
        ]);
        expect(map.tasks).toBe(wedding_videography_tasks);
        for (const [key, config] of Object.entries(WEDDINGS_CATEGORIES)) expect(map[key], key).toBe(config);
        expectCommonValues(map);
    });

    it("gyms: exactly the common keys", () => {
        const map = getConfigByCategory("gyms");
        expect(Object.keys(map)).toEqual(COMMON_KEYS);
        expectCommonValues(map);
        expect(map).not.toHaveProperty("tasks");
    });

    it("system: the common keys plus books", () => {
        const map = getConfigByCategory("system");
        expect(Object.keys(map)).toEqual([...COMMON_KEYS, "books"]);
        expect(map.books).toBe(books);
        expectCommonValues(map);
    });

    it.each(["", undefined, null])("missing industry %j: exactly the common keys, never throws", (industry) => {
        const map = getConfigByCategory(industry);
        expect(Object.keys(map)).toEqual(COMMON_KEYS);
        expectCommonValues(map);
    });

    // Legacy and unknown industries have no features (industry-features C01):
    // the common keys minus every feature category, never throws.
    it.each(["lovebooks", "custom", "wedding"])("legacy / unknown industry %j: common keys without feature categories", (industry) => {
        const featureCategories = INDUSTRY_FEATURES.flatMap((feature) => FEATURE_CATEGORIES[feature]);
        const map = getConfigByCategory(industry);
        expect(Object.keys(map)).toEqual(COMMON_KEYS.filter((key) => !featureCategories.includes(key)));
        // tenants is a copy without the feature-owned related sections.
        expectCommonValues(map, [...featureCategories, "tenants"]);
        expect(map.tenants?.forms?.update?.related?.map((entry) => entry.name)).not.toEqual(
            expect.arrayContaining(["subscriptions"]),
        );
    });

    it("basicConfigs holds core's keys, then the wedding categories", () => {
        expect(Object.keys(basicConfigs)).toEqual([...BASIC_CONFIG_KEYS, ...Object.keys(WEDDINGS_CATEGORIES)]);
        expect(basicConfigs.tasks).toBe(wedding_videography_tasks);
    });

    it("getHomeConfig: per industry, null for legacy / unknown values", () => {
        expect(getHomeConfig("weddings")).toBe(homeWeddings);
        expect(getHomeConfig("gyms")).toBe(homeGyms);
        expect(getHomeConfig("system")).toBe(homeSystem);
        for (const industry of ["lovebooks", "custom", "wedding", "", undefined]) {
            expect(getHomeConfig(industry), String(industry)).toBeNull();
        }
    });
});

describe("industryRegistry (the real registration list)", () => {
    it("declares weddings, gyms and system once, in order", async () => {
        const { industryRegistry, LEGACY_INDUSTRY_KEYS } = await loadRegistry();
        expect(industryRegistry.keys).toEqual(["weddings", "gyms", "system"]);
        expect(industryRegistry.list.map((entry) => entry.key)).toEqual(["weddings", "gyms", "system"]);
        expect(LEGACY_INDUSTRY_KEYS).toEqual(["lovebooks", "custom"]);
    });

    it("entries carry the planned fields", async () => {
        const { industryRegistry } = await loadRegistry();
        const { weddings: w, gyms: g, system: s } = industryRegistry.byKey;
        expect(w).toEqual(
            expect.objectContaining({
                label: { en: "Weddings", es: "Bodas" },
                visibility: "public",
                roles: "custom",
                navCategories: [
                    "projects",
                    "weddings",
                    "addons",
                    "applied_addons",
                    "tasks",
                    "interests",
                    "deliverables",
                    "applied_deliverables",
                    "shoot_sessions",
                ],
            }),
        );
        expect(g).toEqual(
            expect.objectContaining({
                label: { en: "Gyms", es: "Gimnasios" },
                visibility: "public",
                roles: "custom",
                categories: {},
                navCategories: [],
            }),
        );
        expect(s).toEqual(
            expect.objectContaining({
                label: { en: "System", es: "Sistema" },
                visibility: "internal",
                roles: "custom",
                navCategories: ["addons", "invoices"],
            }),
        );
    });

    it("categoriesByIndustry and homeByIndustry hold the same objects as before", async () => {
        const { industryRegistry } = await loadRegistry();
        const { categoriesByIndustry, homeByIndustry } = industryRegistry;
        expect(Object.keys(categoriesByIndustry)).toEqual(["weddings", "gyms", "system"]);
        expect(Object.keys(categoriesByIndustry.weddings!)).toEqual(Object.keys(WEDDINGS_CATEGORIES));
        for (const [key, config] of Object.entries(WEDDINGS_CATEGORIES)) {
            expect(categoriesByIndustry.weddings![key], key).toBe(config);
        }
        expect(categoriesByIndustry.gyms).toEqual({});
        expect(Object.keys(categoriesByIndustry.system!)).toEqual(["books"]);
        expect(categoriesByIndustry.system!.books).toBe(books);
        expect(homeByIndustry).toEqual({ weddings: homeWeddings, gyms: homeGyms, system: homeSystem });
        expect(homeByIndustry.gyms).toBe(homeGyms);
    });
});

it.each(["weddings", "gyms"])("%s has every feature", (key) => {
    expect([...getIndustryFeatures(key)].sort()).toEqual([...INDUSTRY_FEATURES].sort());
});

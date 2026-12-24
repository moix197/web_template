import { describe, it, expect, vi } from "vitest";
import type { IndustryFeature } from "@/industries/_core/features";

// Feature resolution per industry and the config filter behind
// getConfigByCategory. Core's own and the example app's industries, plus
// three feature-limited ones and one that replaces a common category; legacy keys stay out of the registry.

vi.mock("@/industries/registry", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/industries/registry")>();
    const { buildIndustryRegistry, defineIndustry } = await import("@/industries/_core/defineIndustry");
    const { exampleIndustries } = await import("./exampleApp/registry");
    const { default: contacts } = await import("@/data/config/contacts");
    const make = (key: string, features: Partial<Record<IndustryFeature, boolean>>) =>
        defineIndustry({ key, label: { en: key, es: key }, visibility: "public", roles: "standard", categories: {}, features });
    return {
        ...actual,
        industryRegistry: buildIndustryRegistry([
            ...exampleIndustries(actual.industryRegistry.list),
            make("poc_a", { billing: false, payments: false, gmail: false }),
            make("poc_pay", { billing: false }),
            make("poc_b", { files: false }),
            { ...make("overlay", {}), categories: { tasks: contacts } },
        ]),
    };
});

import { getConfigByCategory } from "@/data/config/configs";
import { industryRegistry } from "@/industries/registry";
import { FEATURE_CATEGORIES, INDUSTRY_FEATURES } from "@/industries/_core/features";
import { resolveFeatures, type IndustryDefinition } from "@/industries/_core/defineIndustry";
import {
    billingMode,
    deploymentFeatures,
    deploymentFeaturesFromEnv,
    deploymentHasFeature,
    featureForRoute,
    getIndustryFeatures,
    industryHasFeature,
} from "@/lib/industryFeatures";

const ALL_FEATURE_CATEGORIES = INDUSTRY_FEATURES.flatMap((feature) => FEATURE_CATEGORIES[feature]);

function relatedNames(configs: ReturnType<typeof getConfigByCategory>): string[] {
    return (configs.tenants?.forms?.update?.related ?? []).map((entry) => entry.name);
}

function entryWith(features: Partial<Record<IndustryFeature, boolean>> | undefined): IndustryDefinition {
    return { key: "demo", label: { en: "Demo", es: "Demo" }, visibility: "public", roles: "standard", categories: {}, features };
}

describe("resolveFeatures", () => {
    it("treats omitted features as all on", () => {
        expect([...resolveFeatures(entryWith(undefined))]).toEqual([...INDUSTRY_FEATURES]);
    });

    it("drops only the features set to false", () => {
        expect([...resolveFeatures(entryWith({ files: false, realtime: true }))]).toEqual(
            INDUSTRY_FEATURES.filter((feature) => feature !== "files"),
        );
    });
});

describe("getIndustryFeatures", () => {
    it("gives every current industry every feature (today's behaviour)", () => {
        for (const key of ["workshop", "kiosk"]) expect([...getIndustryFeatures(key)]).toEqual([...INDUSTRY_FEATURES]);
    });

    it.each(["lovebooks", "custom", "not_registered", "", null, undefined])("gives %j no features (fail closed)", (key) => {
        expect(getIndustryFeatures(key).size).toBe(0);
        expect(industryHasFeature(key, "files")).toBe(false);
    });

    it("gives system the features some workspace industry has", () => {
        expect([...getIndustryFeatures("system")]).toEqual([...INDUSTRY_FEATURES]);
        expect(deploymentHasFeature("billing")).toBe(true);
    });

    it("reads per-industry flags", () => {
        expect(industryHasFeature("poc_pay", "payments")).toBe(true);
        expect(industryHasFeature("poc_pay", "billing")).toBe(false);
        expect(industryHasFeature("poc_b", "files")).toBe(false);
    });
});

describe("deploymentFeaturesFromEnv", () => {
    it("reads ENABLED_INDUSTRIES from the given map", () => {
        expect([...deploymentFeaturesFromEnv({ ENABLED_INDUSTRIES: "poc_a" })!].sort()).toEqual(["aiEmail", "files", "realtime"]);
    });

    it("is null for an unknown key and never throws", () => {
        expect(deploymentFeaturesFromEnv({ ENABLED_INDUSTRIES: "nope" })).toBeNull();
    });

    it("an empty map enables every industry (all 6 features)", () => {
        expect([...deploymentFeaturesFromEnv({})!]).toEqual([...INDUSTRY_FEATURES]);
    });

    it("ignores process.env and matches deploymentFeatures() for the same value", () => {
        vi.stubEnv("ENABLED_INDUSTRIES", "poc_a");
        expect([...deploymentFeaturesFromEnv({})!]).toEqual([...INDUSTRY_FEATURES]);
        expect([...deploymentFeatures()].sort()).toEqual(["aiEmail", "files", "realtime"]);
        vi.unstubAllEnvs();
    });
});

describe("billingMode", () => {
    it.each([
        ["workshop", "on"],
        ["poc_pay", "off"],
        ["poc_a", "off"],
        ["lovebooks", "unknown"],
        ["not_registered", "unknown"],
        [null, "unknown"],
    ])("%j is %s", (key, mode) => {
        expect(billingMode(key)).toBe(mode);
    });
});

describe("featureForRoute", () => {
    it.each([
        ["/api/fileSystem/createFolder", "files"],
        ["/api/fileSystem/createFolder/", "files"],
        ["/api/webhooks/paypal", ["billing", "payments"]],
        ["/api/webhooks/gmail/push", "gmail"],
        ["/api/admin/billing/actions/comp", "billing"],
        ["/api/admin/queue/retry", "none"],
        ["/api/auth/pwa-bridge/poll", "none"],
        ["/api/auth/callback/google", "none"],
        ["/api/create", "none"],
    ])("maps %s", (path, feature) => {
        expect(featureForRoute(path)).toEqual(feature);
    });

    it.each(["/api/not-a-route", "/api", "/dashboard", "/api/fileSystem"])("has no entry for %s", (path) => {
        expect(featureForRoute(path)).toBeUndefined();
    });
});

describe("getConfigByCategory feature filter", () => {
    const unfiltered = getConfigByCategory(null);

    it.each(["workshop", "overlay"])("leaves %s exactly as declared (common overlaid with its categories)", (industry) => {
        const entry = industryRegistry.byKey[industry];
        if (!entry) throw new Error(`${industry} entry missing`);
        const before = { ...unfiltered, ...entry.categories };
        const configs = getConfigByCategory(industry);
        expect(Object.keys(configs).sort()).toEqual(Object.keys(before).sort());
        for (const [key, config] of Object.entries(before)) expect(configs[key], key).toBe(config);
    });

    it("keeps a null industry unfiltered (bootstrap and system callers)", () => {
        const configs = getConfigByCategory(null);
        for (const key of ALL_FEATURE_CATEGORIES) expect(configs[key], key).toBeDefined();
        expect(relatedNames(configs)).toEqual(expect.arrayContaining(["subscriptions", "merchantAccounts"]));
    });

    it("poc_pay keeps its customer payments and drops platform billing", () => {
        const configs = getConfigByCategory("poc_pay");
        expect(configs.plans).toBe(unfiltered.plans);
        expect(configs.merchantAccounts).toBe(unfiltered.merchantAccounts);
        expect(configs.subscriptions).toBeUndefined();
        expect(relatedNames(configs)).toEqual(relatedNames(unfiltered).filter((name) => name !== "subscriptions"));
    });

    it("poc_a drops billing, payments and gmail categories and both related sections", () => {
        const configs = getConfigByCategory("poc_a");
        for (const feature of ["billing", "payments", "gmail"] as const) {
            for (const key of FEATURE_CATEGORIES[feature]) expect(configs[key], key).toBeUndefined();
        }
        expect(configs.fileSystem).toBe(unfiltered.fileSystem);
        expect(configs.aiEmailDrafts).toBe(unfiltered.aiEmailDrafts);
        expect(relatedNames(configs)).not.toEqual(expect.arrayContaining(["subscriptions"]));
        expect(relatedNames(configs)).not.toEqual(expect.arrayContaining(["merchantAccounts"]));
        expect(relatedNames(configs)).toEqual(expect.arrayContaining(["userTenants", "invites"]));
    });

    it("poc_b drops only fileSystem", () => {
        const configs = getConfigByCategory("poc_b");
        expect(configs.fileSystem).toBeUndefined();
        expect(configs.tenants).toBe(unfiltered.tenants);
        expect(configs.subscriptions).toBe(unfiltered.subscriptions);
    });

    it("lovebooks (legacy) drops every feature category", () => {
        const configs = getConfigByCategory("lovebooks");
        for (const key of ALL_FEATURE_CATEGORIES) expect(configs[key], key).toBeUndefined();
        expect(configs.users).toBe(unfiltered.users);
    });

    it("never mutates the shared tenants config", () => {
        const sharedRelated = relatedNames(unfiltered);
        const filtered = getConfigByCategory("poc_a");
        expect(filtered.tenants).not.toBe(unfiltered.tenants);
        expect(relatedNames(getConfigByCategory(null))).toEqual(sharedRelated);
        expect(relatedNames(getConfigByCategory("workshop"))).toEqual(sharedRelated);
    });
});

/**
 * Industry registry consumers (plans/in-progress/industry-registry.md, Phase 2):
 * the tenants industry select, the Tenant enum (incl. legacy values), the
 * legacy / unknown resolution table and the role-registry build errors.
 *
 * Modules added by Phase 2 load dynamically inside the tests that need them,
 * so the pins on existing behaviour run against the pre-registry code too.
 */
import { describe, expect, it } from "vitest";
import type { SchemaType } from "mongoose";
import { setAuthConfig } from "@moix197/auth/config";
import { expandPermissions } from "@moix197/web_auth/src/server/helpers";
import tenants from "@/data/config/tenants";
import Tenant from "@/data/models/Tenants.model";
import { getConfigByCategory, getHomeConfig } from "@/data/config/configs";
import { industryRoleRegistry } from "@/data/roles/registry";
import { getRoleOptionsForIndustry } from "@/data/roles/utils";
import { buildIndustryRegistry, defineIndustry } from "@/industries/_core/defineIndustry";
import { FEATURE_CATEGORIES, INDUSTRY_FEATURES } from "@/industries/_core/features";
import { industryRegistry } from "@/industries/registry";
import tasks from "@/data/config/tasks";
import { exampleIndustries } from "./exampleApp/registry";

setAuthConfig({
    checkIfItemExistsOnDb: null,
    basicModels: null,
    basicConfigs: null,
    industryRoleRegistry,
    secret: "",
});

const loadTenantsConfig = () => import("@/data/config/tenants");
const loadStandardRoles = () => import("@/data/roles/standardRoles");

type TestEntryInput = Pick<Parameters<typeof defineIndustry>[0], "key" | "visibility" | "roles" | "categories">;

function makeEntry(overrides: Partial<TestEntryInput> & Pick<TestEntryInput, "key">) {
    return defineIndustry({
        label: { en: overrides.key, es: overrides.key },
        visibility: "public",
        roles: "standard",
        categories: {},
        ...overrides,
    });
}

const WORKSHOP_OPTION = { value: "workshop", name: { en: "Workshop", es: "Taller" } };
const KIOSK_OPTION = { value: "kiosk", name: { en: "Kiosk", es: "Quiosco" } };

function industryField() {
    return tenants.forms.create.values.find((field) => field.name === "industry");
}

describe("tenants industry select", () => {
    it("offers the public registry industries in order, defaulting to the first", () => {
        const field = industryField();
        const publicEntries = industryRegistry.list.filter((entry) => entry.visibility === "public");
        expect(field?.options).toEqual(publicEntries.map(({ key, label }) => ({ value: key, name: label })));
        expect(field?.options).toEqual(expect.arrayContaining([WORKSHOP_OPTION, KIOSK_OPTION]));
        expect(field?.defaultValue).toBe(publicEntries[0]!.key);
    });

    it("appends a public entry last and leaves internal entries out", async () => {
        const { buildIndustrySelect } = await loadTenantsConfig();
        const registry = buildIndustryRegistry([
            ...exampleIndustries(industryRegistry.list),
            makeEntry({ key: "demo" }),
            makeEntry({ key: "backoffice", visibility: "internal" }),
        ]);
        expect(buildIndustrySelect(registry)).toEqual({
            defaultValue: "workshop",
            options: [WORKSHOP_OPTION, KIOSK_OPTION, { value: "demo", name: { en: "demo", es: "demo" } }],
        });
    });

    it("builds the tenants select from the registry", async () => {
        const { buildIndustrySelect } = await loadTenantsConfig();
        const field = industryField();
        expect({ options: field?.options, defaultValue: field?.defaultValue }).toEqual(
            buildIndustrySelect(industryRegistry),
        );
    });
});

/** Mongoose sets `enumValues` on string paths at runtime; its typings omit it. */
function enumValuesOf(path: SchemaType): unknown {
    return "enumValues" in path ? path.enumValues : undefined;
}

describe("Tenant industry enum", () => {
    it("is the registry keys plus the legacy keys", async () => {
        const { LEGACY_INDUSTRY_KEYS } = await import("@/industries/registry");
        const enumValues = enumValuesOf(Tenant.schema.path("industry"));
        expect(enumValues).toEqual(expect.arrayContaining(["system", "workshop", "kiosk", "lovebooks", "custom"]));
        expect(enumValues).toEqual([...industryRegistry.keys, ...LEGACY_INDUSTRY_KEYS]);
    });

    function industryError(industry: string) {
        return new Tenant({ name: "Studio", slug: "studio", industry }).validateSync()?.errors.industry;
    }

    it.each(["workshop", "system", "lovebooks", "custom"])("accepts stored value %s", (industry) => {
        expect(industryError(industry)).toBeUndefined();
    });

    it.each(["wedding", "demo"])("rejects %s", (industry) => {
        expect(industryError(industry)).toBeDefined();
    });
});

describe("legacy and unknown industry resolution (fail-closed)", () => {
    const commonKeys = Object.keys(getConfigByCategory("kiosk"));

    it.each(["lovebooks", "custom", "no_such_industry"])("%s resolves to common only, no roles, no home", (industry) => {
        // No features (industry-features C01): the common keys minus every feature category.
        const featureCategories = INDUSTRY_FEATURES.flatMap((feature) => FEATURE_CATEGORIES[feature]);
        expect(Object.keys(getConfigByCategory(industry))).toEqual(commonKeys.filter((key) => !featureCategories.includes(key)));
        expect(industryRoleRegistry[industry]).toBeUndefined();
        expect(expandPermissions(industry, "owner").size).toBe(0);
        expect(getRoleOptionsForIndustry(industry)).toEqual([]);
        expect(getHomeConfig(industry)).toBeNull();
    });

    it("has a role set for every registered industry and no other, core's custom ones first", () => {
        expect(Object.keys(industryRoleRegistry).sort()).toEqual([...industryRegistry.keys].sort());
        expect(Object.keys(industryRoleRegistry)[0]).toBe("system");
        expect(Object.keys(industryRoleRegistry).slice(-2)).toEqual(["workshop", "kiosk"]);
    });
});

describe("buildIndustryRoleRegistry", () => {
    const ownerOnly = { owner: { key: "owner", label: "Owner", rank: 100, permissions: ["*"] } };

    it("keeps custom sets first and adds the preset for standard entries", async () => {
        const { buildIndustryRoleRegistry, buildStandardRoles } = await loadStandardRoles();
        const registry = buildIndustryRegistry([
            makeEntry({ key: "alpha", roles: "custom" }),
            makeEntry({ key: "clinics", categories: { tasks } }),
        ]);
        const roles = buildIndustryRoleRegistry(registry, { alpha: ownerOnly });
        expect(Object.keys(roles)).toEqual(["alpha", "clinics"]);
        expect(roles.alpha).toBe(ownerOnly);
        expect(roles.clinics).toEqual(buildStandardRoles(["tasks"]));
    });

    it("rejects a custom entry without a hand-written set", async () => {
        const { buildIndustryRoleRegistry } = await loadStandardRoles();
        const registry = buildIndustryRegistry([makeEntry({ key: "alpha", roles: "custom" })]);
        expect(() => buildIndustryRoleRegistry(registry, {})).toThrow(/^Role registry: .*"alpha"/);
    });

    it("rejects a hand-written set without a registry entry (legacy keys never have one)", async () => {
        const { buildIndustryRoleRegistry } = await loadStandardRoles();
        const registry = buildIndustryRegistry([makeEntry({ key: "alpha", roles: "custom" })]);
        expect(() => buildIndustryRoleRegistry(registry, { alpha: ownerOnly, lovebooks: ownerOnly })).toThrow(
            /^Role registry: .*"lovebooks"/,
        );
    });

    it("rejects a standard entry that also has a hand-written set", async () => {
        const { buildIndustryRoleRegistry } = await loadStandardRoles();
        const registry = buildIndustryRegistry([makeEntry({ key: "clinics" })]);
        expect(() => buildIndustryRoleRegistry(registry, { clinics: ownerOnly })).toThrow(
            /^Role registry: .*"clinics"/,
        );
    });
});

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CategoryConfig, ProductIndustry, ProductSettings } from "@moix197/helpers";

const visits = {
    data: { name: "visits", singularName: { en: "Visit", es: "Visita" }, pluralName: { en: "Visits", es: "Visitas" }, scope: "all" },
    forms: {
        create: { values: [{ name: "title", label: { en: "Title", es: "Título" }, type: "text", validation: "text" }] },
        read: { values: [{ name: "title" }] },
    },
} satisfies CategoryConfig;

const clinic: ProductIndustry = { key: "clinic", label: { en: "Clinic", es: "Clínica" }, categories: { visits } };

const m = vi.hoisted(() => ({ settings: {} as ProductSettings }));
vi.mock("@moix197/product", async (importActual) => ({ ...(await importActual<object>()), settings: m.settings }));

async function load(industry: ProductIndustry) {
    vi.resetModules();
    Object.assign(m.settings, { industries: [industry] });
    return import("@/industries/registry");
}
const withVisits = (change: Partial<CategoryConfig>, key = "visits"): ProductIndustry => ({ ...clinic, categories: { [key]: { ...visits, ...change } } });

describe("a product industry", () => {
    beforeAll(async () => void (await load(clinic)));
    afterAll(() => vi.resetModules());

    it("comes after core's, public, with generated models and the standard roles", async () => {
        const { industryRegistry } = await import("@/industries/registry");
        expect(industryRegistry.keys).toEqual(["weddings", "gyms", "system", "clinic"]);
        expect(industryRegistry.byKey.clinic).toEqual({ ...clinic, visibility: "public", roles: "standard", generatedModels: ["visits"] });
        const { publicIndustryOptions } = await import("@/industries/industryOptions");
        expect(publicIndustryOptions(industryRegistry).map((option) => option.value)).toContain("clinic");
    });

    it("has its categories in its own workspaces only", async () => {
        const { basicConfigs, getConfigByCategory } = await import("@/data/config/configs");
        expect(getConfigByCategory("clinic").visits).toBe(visits);
        expect(basicConfigs.visits).toBe(visits);
        for (const industry of ["weddings", "gyms", "system", null]) expect(getConfigByCategory(industry)).not.toHaveProperty("visits");
    });

    it("has a model that needs a workspace, and can be stored on one", async () => {
        const { basicModels } = await import("@/data/models/models");
        const { default: Tenants } = await import("@/data/models/Tenants.model");
        const model = (basicModels as unknown as Record<string, typeof basicModels.contacts>).visits!;
        expect(model.schema.path("tenantId").isRequired).toBe(true);
        expect(model.schema.indexes().every(([fields]) => Object.keys(fields)[0] === "tenantId")).toBe(true);
        expect(Tenants.schema.path("industry").options.enum).toContain("clinic");
    });

    it("lets nobody in without a rule: other industries' roles get nothing", async () => {
        const { industryRoleRegistry } = await import("@/data/roles/registry");
        const { setAuthConfig } = await import("@moix197/web_auth/config");
        const { allowedFieldsForAction } = await import("@moix197/web_auth/src/server/guard");
        setAuthConfig({ industryRoleRegistry });
        const read = (industry: string, role: string) =>
            [...allowedFieldsForAction(visits, "read", { tenantRole: role }, { categoryName: "visits", industry, tenantRoleKey: role })];
        expect(read("clinic", "viewer")).toEqual(["title"]);
        for (const [industry, role] of [["clinic", "nurse"], ["clinic", ""], ["weddings", "owner"], ["nowhere", "owner"]] as const) {
            expect(read(industry, role), `${industry}/${role}`).toEqual([]);
        }
    });
});

describe("refused product industries", () => {
    it.each<[string, ProductIndustry, RegExp]>([
        ["a core industry's key", { ...clinic, key: "gyms" }, /duplicate key "gyms"/],
        ["another model", withVisits({ data: { ...visits.data, model: "invoices" } }), /data\.model must be/],
        ["another name", withVisits({ data: { ...visits.data, name: "users" } }), /data\.name must be/],
        ["creation without a role", withVisits({ skipRoleCheckForCreate: true }), /skipRoleCheckForCreate is not allowed/],
        ["items without a workspace", withVisits({ requiresActiveTenant: false }), /belong to a workspace/],
        ["the roles category", withVisits({ data: { ...visits.data, name: "roles" } }, "roles"), /reserved/],
        ["a wildcard key", withVisits({ data: { ...visits.data, name: "*" } }, "*"), /letters, digits/],
    ])("%s", async (_name, industry, message) => {
        await expect(load(industry)).rejects.toThrow(message);
    });

    it("a core category's key, and a core collection's name", async () => {
        await load(withVisits({ data: { ...visits.data, name: "contacts" } }, "contacts"));
        await expect(import("@/data/config/configs")).rejects.toThrow(/collides with common category "contacts"/);
        await load(withVisits({ data: { ...visits.data, name: "auditLogs" } }, "auditLogs"));
        await expect(import("@/data/models/models")).rejects.toThrow(/already a hand-written model/);
    });
});

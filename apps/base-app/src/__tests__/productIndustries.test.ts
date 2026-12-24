import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import type { CategoryConfig, ProductIndustry, ProductServerSettings, ProductSettings } from "@moix197/helpers";

const visits = {
    data: { name: "visits", singularName: { en: "Visit", es: "Visita" }, pluralName: { en: "Visits", es: "Visitas" }, scope: "all" },
    forms: {
        create: { values: [{ name: "title", label: { en: "Title", es: "Título" }, type: "text", validation: "text" }] },
        read: { values: [{ name: "title" }] },
    },
} satisfies CategoryConfig;

const clinic: ProductIndustry = { key: "clinic", label: { en: "Clinic", es: "Clínica" }, categories: { visits } };

const m = vi.hoisted(() => ({ settings: {} as ProductSettings, serverSettings: {} as ProductServerSettings }));
vi.mock("@moix197/product/server", () => ({ serverSettings: m.serverSettings }));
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

    it("comes before core's, public, with generated models and the standard roles", async () => {
        const { industryRegistry } = await import("@/industries/registry");
        expect(industryRegistry.keys).toContain("system");
        expect(industryRegistry.keys[0]).toBe("clinic");
        expect(industryRegistry.keys.filter((key) => key === "clinic")).toHaveLength(1);
        expect(industryRegistry.byKey.clinic).toEqual({ ...clinic, visibility: "public", roles: "standard", generatedModels: ["visits"] });
        const { publicIndustryOptions } = await import("@/industries/industryOptions");
        expect(publicIndustryOptions(industryRegistry).map((option) => option.value)).toContain("clinic");
    });

    it("has its categories in its own workspaces only", async () => {
        const { basicConfigs, getConfigByCategory } = await import("@/data/config/configs");
        expect(getConfigByCategory("clinic").visits).toBe(visits);
        expect(basicConfigs.visits).toBe(visits);
        const { industryRegistry } = await import("@/industries/registry");
        for (const industry of [...industryRegistry.keys.filter((key) => key !== "clinic"), null]) expect(getConfigByCategory(industry), String(industry)).not.toHaveProperty("visits");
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
        for (const [industry, role] of [["clinic", "nurse"], ["clinic", ""], ["system", "owner"], ["nowhere", "owner"]] as const) {
            expect(read(industry, role), `${industry}/${role}`).toEqual([]);
        }
    });
});

describe("a category with an internal name of its own", () => {
    it("still stores its records under its key", async () => {
        await load(withVisits({ data: { ...visits.data, name: "clinic_visits", model: "visits" } }));
        const { basicModels } = await import("@/data/models/models");
        const models = basicModels as unknown as Record<string, typeof basicModels.contacts>;
        expect(models.visits?.collection.collectionName).toBe("visits");
        expect(models).not.toHaveProperty("clinic_visits");
    });
});

describe("refused product industries", () => {
    it.each<[string, ProductIndustry, RegExp]>([
        ["a core industry's key", { ...clinic, key: "system" }, /duplicate key "system"/],
        ["another model", withVisits({ data: { ...visits.data, model: "invoices" } }), /data\.model must be/],
        ["another name", withVisits({ data: { ...visits.data, name: "users" } }), /data\.name must be/],
        ["creation without a role", withVisits({ skipRoleCheckForCreate: true }), /skipRoleCheckForCreate is not allowed/],
        ["items without a workspace", withVisits({ requiresActiveTenant: false }), /belong to a workspace/],
        ["the roles category", withVisits({ data: { ...visits.data, name: "roles" } }, "roles"), /reserved/],
        ["a wildcard key", withVisits({ data: { ...visits.data, name: "*" } }, "*"), /letters, digits/],
    ])("%s", async (_name, industry, message) => {
        await expect(load(industry)).rejects.toThrow(message);
    });

    it("an internal name that is another category's", async () => {
        await load(withVisits({ data: { ...visits.data, name: "contacts", model: "visits" } }));
        await expect(import("@/data/config/configs")).rejects.toThrow(/has data\.name "contacts", which is another category/);
    });

    it("an internal name two of its categories share", async () => {
        const shared = (model: string) => ({ ...visits, data: { ...visits.data, name: "clinic_items", model } });
        await load({ ...clinic, categories: { visits: shared("visits"), rooms: shared("rooms") } });
        await expect(import("@/data/config/configs")).rejects.toThrow(/has data\.name "clinic_items", which is another category/);
    });

    it("a core category's key, and a core collection's name", async () => {
        await load(withVisits({ data: { ...visits.data, name: "contacts" } }, "contacts"));
        await expect(import("@/data/config/configs")).rejects.toThrow(/collides with common category "contacts"/);
        await load(withVisits({ data: { ...visits.data, name: "auditLogs" } }, "auditLogs"));
        await expect(import("@/data/models/models")).rejects.toThrow(/already a hand-written model/);
    });
});

describe("a model written in server.ts", () => {
    const stages = { fields: { title: { type: "String" }, stages: [{ name: "String", done: "Boolean" }] }, indexes: [{ fields: { title: 1 }, unique: true }] } as const;
    async function visitsModel(models: ProductServerSettings["models"]) {
        await load(clinic);
        const mongoose = await import("mongoose");
        delete mongoose.default.models.GeneratedCategory_visits;
        Object.assign(m.serverSettings, { models });
        const { basicModels } = await import("@/data/models/models");
        return (basicModels as unknown as Record<string, typeof basicModels.contacts>).visits!;
    }
    afterAll(() => void Object.assign(m.serverSettings, { models: undefined }));

    it("stores its own fields, and core still ties it and its indexes to the workspace", async () => {
        const model = await visitsModel({ visits: stages });
        expect(model.schema.path("stages")).toBeDefined();
        expect(model.schema.path("tenantId").isRequired).toBe(true);
        expect(model.schema.indexes().map(([fields]) => Object.keys(fields))).toEqual([["tenantId", "seqId"], ["tenantId", "createdAt"], ["tenantId", "title"]]);
    });

    it.each<[string, ProductServerSettings["models"], RegExp]>([
        ["its own tenantId", { visits: { fields: { ...stages.fields, tenantId: { type: "String" } } } }, /"tenantId" is a reserved name/],
        ["an index across workspaces", { visits: { fields: { title: { type: "String", unique: true } } } }, /spans workspaces/],
        ["a form field it does not store", { visits: { fields: { stages: ["String"] } } }, /"title" is not one of its fields/],
        ["a core category", { visits: stages, invoices: stages }, /"invoices": no industry of the product/],
    ])("refuses %s", async (_name, models, message) => {
        await expect(visitsModel(models)).rejects.toThrow(message);
    });
});

describe("a model the app builds itself", () => {
    type Finished = NonNullable<ProductServerSettings["finishedModels"]>;
    const { Schema, model } = mongoose;
    const workspace = { type: Schema.Types.ObjectId, required: true };
    const define = (fields: object, indexes: [Record<string, 1>, { unique?: boolean }?][], collection = "clinic_visits"): Finished[string] => () => {
        const schema = new Schema(fields, { collection });
        for (const [index, options] of indexes) schema.index(index, options);
        return model("Visit", schema) as unknown as mongoose.Model<never>;
    };
    const tenantIndex: [Record<string, 1>] = [{ tenantId: 1 }];

    async function visitsModel(finishedModels: Finished, models?: ProductServerSettings["models"]) {
        await load(clinic);
        delete mongoose.models.Visit;
        Object.assign(m.serverSettings, { finishedModels, models });
        const { basicModels } = await import("@/data/models/models");
        return (basicModels as unknown as Record<string, typeof basicModels.contacts>).visits!;
    }
    afterAll(() => void Object.assign(m.serverSettings, { finishedModels: undefined, models: undefined }));

    it("is used as it is, with its own name and collection", async () => {
        const built = await visitsModel({ visits: define({ tenantId: workspace, code: String }, [tenantIndex]) });
        expect([built.modelName, built.collection.collectionName, Object.keys(built.schema.paths)]).toEqual(["Visit", "clinic_visits", ["tenantId", "code", "_id", "__v"]]);
    });

    it("can number its items per workspace, with core's counter", async () => {
        const { default: Counter } = await import("@/data/models/Counter.model");
        const count = vi.spyOn(Counter, "findOneAndUpdate").mockResolvedValue({ seq: 7 } as never);
        let number: Promise<number> | undefined;
        const tenantId = new mongoose.Types.ObjectId();
        await visitsModel({
            visits: (tools) => {
                number = tools.nextSeqId(tenantId, "visits");
                return define({ tenantId: workspace }, [tenantIndex])(tools);
            },
        });
        await expect(number).resolves.toBe(7);
        expect(JSON.stringify(count.mock.calls[0])).toContain(String(tenantId));
    });

    it.each<[string, Finished, RegExp, ProductServerSettings["models"]?]>([
        ["no workspace", { visits: define({ code: String }, [tenantIndex]) }, /required tenantId/],
        ["an optional workspace", { visits: define({ tenantId: Schema.Types.ObjectId }, [tenantIndex]) }, /required tenantId/],
        ["no index by workspace", { visits: define({ tenantId: workspace }, []) }, /index that starts with tenantId/],
        ["a value unique across workspaces", { visits: define({ tenantId: workspace, code: { type: String, unique: true } }, [tenantIndex]) }, /unique index must start with tenantId/],
        ["a core collection", { visits: define({ tenantId: workspace }, [tenantIndex], "invoices") }, /collection "invoices" is used/],
        ["a core model", { visits: () => mongoose.models.Invoice as unknown as mongoose.Model<never> }, /collection "invoices" is used/],
        ["a core category", { invoices: define({ tenantId: workspace }, [tenantIndex]) }, /"invoices": no industry of the product/],
        ["a second description of the model", { visits: define({ tenantId: workspace }, [tenantIndex]) }, /also in "models"/, { visits: { fields: { title: { type: "String" } } } }],
    ])("refuses %s", async (_name, finishedModels, message, models) => {
        await expect(visitsModel(finishedModels, models)).rejects.toThrow(message);
    });

    it.each(["MigrationRun", "RecurringJobRun", "RateLimitBucket", "NotificationDigestRecipient", "NotificationDigestRun"])("refuses core's %s, which is not in its registry", async (name) => {
        await import(`../data/models/${name}.model.ts`);
        const core = mongoose.models[name] as unknown as mongoose.Model<never>;
        await expect(visitsModel({ visits: () => core })).rejects.toThrow(`core uses the name "${name}"`);
        delete mongoose.models[name];
        await expect(visitsModel({ visits: define({ tenantId: workspace }, [tenantIndex], core.collection.collectionName) })).rejects.toThrow(/is used by another model/);
    });
});

/**
 * Offline schema tests for the tenant-scoped model generator (no DB).
 * Plan `generated-models` Phase 1, Invariant rows 1-4.
 */
import { describe, it, expect, vi } from "vitest";
import mongoose, { Schema, Types } from "mongoose";
import type { CategoryConfig, FieldDef } from "@moix197/helpers";

import {
    buildGeneratedCategorySchema,
    buildGeneratedModels,
    mapFieldToSchemaType,
    type GeneratedModelSpec,
} from "../../utils/generatedModel";
import type { CounterModel } from "../../utils/seqId";

const TENANT_A = new Types.ObjectId("64b000000000000000000001");

function makeField(overrides: Partial<FieldDef> & { name: string }): FieldDef {
    return { type: "text", validation: "text", ...overrides } as FieldDef;
}

function makeConfig(overrides: Partial<CategoryConfig> = {}, values: readonly FieldDef[] = [makeField({ name: "name" })]): CategoryConfig {
    return {
        data: { name: "notes", singularName: "Note", pluralName: "Notes" },
        forms: { create: { values }, update: { values }, read: { values: [...values.map(({ name }) => ({ name })), { name: "seqId" }] } },
        ...overrides,
    };
}

function makeCounterModel(): CounterModel {
    return { findOneAndUpdate: vi.fn().mockResolvedValue({ seq: 1 }) };
}

let uniqueKey = 0;
function nextCategory(prefix = "genTest"): string {
    uniqueKey += 1;
    return `${prefix}${uniqueKey}`;
}

describe("mapFieldToSchemaType (Invariant row 1)", () => {
    it.each([
        [makeField({ name: "a", type: "text" }), String],
        [makeField({ name: "a", type: "textarea" }), String],
        [makeField({ name: "a", type: "number", validation: "number" }), Number],
        [makeField({ name: "a", type: "checkbox", validation: "boolean" }), Boolean],
        [makeField({ name: "a", type: "date", validation: "date" }), Date],
        [makeField({ name: "a", type: "select", options: [{ value: "a", name: "A" }] } as Partial<FieldDef> & { name: string }), String],
        [makeField({ name: "a", type: "select", options: ["a", "b"] } as Partial<FieldDef> & { name: string }), String],
        [makeField({ name: "a", type: "select" }), String],
        [makeField({ name: "a", type: "searchableSelect", validation: "objectId" }), Schema.Types.ObjectId],
    ])("maps %o", (field, expected) => {
        expect(mapFieldToSchemaType("notes", field)).toBe(expected);
    });

    it("builds schema paths with the mapped instances", () => {
        const schema = buildGeneratedCategorySchema("notes", makeConfig({}, [
            makeField({ name: "title" }),
            makeField({ name: "amount", type: "number", validation: "number" }),
            makeField({ name: "done", type: "checkbox", validation: "boolean" }),
            makeField({ name: "dueAt", type: "date", validation: "date" }),
            makeField({ name: "kind", type: "select", options: [{ value: "a", name: "A" }] } as Partial<FieldDef> & { name: string }),
            makeField({ name: "ownerId", type: "searchableSelect", validation: "objectId" }),
        ]));
        expect(schema.path("title").instance).toBe("String");
        expect(schema.path("amount").instance).toBe("Number");
        expect(schema.path("done").instance).toBe("Boolean");
        expect(schema.path("dueAt").instance).toBe("Date");
        expect(schema.path("kind").instance).toBe("String");
        expect(schema.path("ownerId").instance).toBe("ObjectId");
    });

    it("adds no schema-level required or enum to form fields", () => {
        const schema = buildGeneratedCategorySchema("notes", makeConfig({}, [
            makeField({ name: "kind", type: "select", required: true, options: [{ value: "a", name: "A" }] } as Partial<FieldDef> & { name: string }),
        ]));
        expect(schema.path("kind").isRequired).toBeFalsy();
        expect((schema.path("kind") as unknown as { enumValues?: unknown[] }).enumValues ?? []).toEqual([]);
    });
});

describe("rejections (Invariant row 2)", () => {
    const build = (config: CategoryConfig) => () => buildGeneratedCategorySchema("notes", config);

    it("refuses a file field naming the category, the field type and the supported types", () => {
        const config = makeConfig({}, [makeField({ name: "doc", type: "file" })]);
        expect(build(config)).toThrow(/"notes"/);
        expect(build(config)).toThrow(/"file"/);
        expect(build(config)).toThrow(/Supported field types/);
        expect(build(config)).toThrow(/"doc"/);
    });

    it("refuses the reserved name tenantId", () => {
        expect(build(makeConfig({}, [makeField({ name: "tenantId" })]))).toThrow(/reserved/);
    });

    it.each(["_id", "__v", "seqId", "createdAt", "updatedAt"])("refuses the reserved name %s", (name) => {
        expect(build(makeConfig({}, [makeField({ name })]))).toThrow(/reserved/);
    });

    it("refuses a dotted name", () => {
        expect(build(makeConfig({}, [makeField({ name: "a.b" })]))).toThrow(/dotted/);
    });

    it("refuses requiresActiveTenant: false", () => {
        expect(build(makeConfig({ requiresActiveTenant: false }))).toThrow(/tenant/);
    });

    it("refuses skipRoleCheckForCreate", () => {
        expect(build(makeConfig({ skipRoleCheckForCreate: true }))).toThrow(/skipRoleCheckForCreate/);
    });

    it.each(["userOnly", "related"] as const)("refuses data.scope %s", (scope) => {
        const config = makeConfig();
        expect(build({ ...config, data: { ...config.data, scope } })).toThrow(/not tenant-scoped/);
    });

    it("refuses searchableSelect without objectId validation", () => {
        expect(build(makeConfig({}, [makeField({ name: "p", type: "searchableSelect", validation: "text" })]))).toThrow(/objectId/);
    });

    it("refuses a select with non-string option values", () => {
        const field = makeField({ name: "s", type: "select", options: [{ value: true, name: "Yes" }] } as Partial<FieldDef> & { name: string });
        expect(build(makeConfig({}, [field]))).toThrow(/"s"/);
    });

    it("refuses a select with a runtime option source", () => {
        const field = makeField({ name: "s", type: "select", options: "contacts" } as Partial<FieldDef> & { name: string });
        expect(build(makeConfig({}, [field]))).toThrow(/static string option values/);
    });

    it.each(["hidden", "multiSearchableSelect", "texteditor", "image", "object"])("refuses type %s", (type) => {
        expect(build(makeConfig({}, [makeField({ name: "x", type } as Partial<FieldDef> & { name: string })]))).toThrow(/Supported field types/);
    });

    it("refuses conflicting types across create and update", () => {
        const config: CategoryConfig = {
            ...makeConfig(),
            forms: {
                create: { values: [makeField({ name: "n", type: "number", validation: "number" })] },
                update: { values: [makeField({ name: "n", type: "text" })] },
            },
        };
        expect(build(config)).toThrow(/conflicting types/);
    });

    it("refuses fieldList and arrayList sections", () => {
        const section = { name: "items", values: [makeField({ name: "x" })] };
        expect(build({ ...makeConfig(), forms: { create: { values: [], fieldList: [section] } } })).toThrow(/fieldList/);
        expect(build({ ...makeConfig(), forms: { update: { values: [], arrayList: [section] } } })).toThrow(/arrayList/);
    });

    it("refuses a read field that is neither declared nor a system field", () => {
        const config: CategoryConfig = { ...makeConfig(), forms: { create: { values: [makeField({ name: "name" })] }, read: { values: [{ name: "ghost" }] } } };
        expect(build(config)).toThrow(/read field "ghost"/);
    });

    it("refuses a category key that is not a plain identifier", () => {
        expect(() => buildGeneratedCategorySchema("system.users", makeConfig())).toThrow(/plain identifier/);
    });

    it("accepts the union of create and update fields and system read fields", () => {
        const config: CategoryConfig = {
            ...makeConfig(),
            forms: {
                create: { values: [makeField({ name: "a" })] },
                update: { values: [makeField({ name: "b", type: "textarea" })] },
                read: { values: [{ name: "a" }, { name: "b" }, { name: "_id" }, { name: "createdAt" }] },
            },
        };
        const schema = buildGeneratedCategorySchema("notes", config);
        expect(schema.path("a")).toBeDefined();
        expect(schema.path("b")).toBeDefined();
    });
});

describe("a model written by hand", () => {
    const section = { name: "items", values: [makeField({ name: "x" })] };
    const none = { values: [] };

    it.each<[string, CategoryConfig["forms"]]>([
        ["create fieldList", { create: { ...none, fieldList: [section] } }],
        ["create arrayList", { create: { ...none, arrayList: [section] } }],
        ["create form with nothing else", { create: { arrayList: [section] } }],
        ["update fieldList", { update: { ...none, fieldList: [section] } }],
        ["update arrayList", { update: { ...none, arrayList: [section] } }],
    ])("must store the rows of a %s", (_name, forms) => {
        const config = { ...makeConfig(), forms };
        expect(() => buildGeneratedCategorySchema("notes", config, { fields: { name: String } })).toThrow('the form field "items" is not one of its fields');
        expect(buildGeneratedCategorySchema("notes", config, { fields: { items: [{ x: String }] } }).path("items")).toBeDefined();
    });
});

describe("tenant scoping (Invariant row 3)", () => {
    const category = nextCategory();
    const [model] = Object.values(buildGeneratedModels({
        specs: [{ category, config: makeConfig() }],
        existingModels: {},
        counterModel: makeCounterModel(),
    }));

    it("declares the tenantId-first compound indexes", () => {
        const indexes = model!.schema.indexes();
        expect(indexes).toContainEqual([{ tenantId: 1, seqId: 1 }, expect.objectContaining({ unique: true })]);
        expect(indexes).toContainEqual([{ tenantId: 1, createdAt: -1 }, expect.anything()]);
    });

    it("requires an immutable tenantId", () => {
        const path = model!.schema.path("tenantId") as unknown as { isRequired: boolean; options: { immutable?: boolean; ref?: string } };
        expect(path.isRequired).toBe(true);
        expect(path.options).toEqual(expect.objectContaining({ immutable: true, ref: "Tenant" }));
    });

    it("fails validation without tenantId", () => {
        const error = new model!({ name: "x" }).validateSync();
        expect(error?.errors.tenantId).toBeDefined();
    });

    it("strips unknown paths (strict schema) and keeps the collection name", () => {
        expect(new model!({ name: "x", tenantId: TENANT_A, extra: 1 }).get("extra")).toBeUndefined();
        expect(model!.schema.get("strict")).toBe(true);
        expect(model!.schema.get("timestamps")).toBe(true);
        expect(model!.collection.collectionName).toBe(category);
        expect(model!.modelName).toBe(`GeneratedCategory_${category}`);
    });

    it("fills seqId per tenant in pre-validate and skips the counter without a tenant", async () => {
        const counterModel = makeCounterModel();
        const key = nextCategory();
        const { [key]: M } = buildGeneratedModels({ specs: [{ category: key, config: makeConfig() }], existingModels: {}, counterModel });

        const withTenant = new M!({ name: "x", tenantId: TENANT_A });
        await withTenant.validate();
        expect(withTenant.get("seqId")).toBe(1);
        expect(counterModel.findOneAndUpdate).toHaveBeenCalledWith(
            { tenantId: TENANT_A, category: key },
            { $inc: { seq: 1 } },
            expect.objectContaining({ upsert: true }),
        );

        vi.mocked(counterModel.findOneAndUpdate).mockClear();
        await expect(new M!({ name: "x" }).validate()).rejects.toThrow(/tenantId/);
        expect(counterModel.findOneAndUpdate).not.toHaveBeenCalled();
    });
});

describe("collisions and caching (Invariant row 4)", () => {
    const counterModel = makeCounterModel();
    const existingInterest = mongoose.models.GenTestInterest
        ?? mongoose.model("GenTestInterest", new Schema({ a: String }), "interests");
    const existingNotesCollection = mongoose.models.GenTestNotesOwner
        ?? mongoose.model("GenTestNotesOwner", new Schema({ a: String }), "notes");

    it("throws when a spec key equals an existing model key", () => {
        expect(() => buildGeneratedModels({
            specs: [{ category: "interests", config: makeConfig() }],
            existingModels: { interests: existingInterest },
            counterModel,
        })).toThrow(/hand-written model/);
    });

    it("throws when a spec collection equals an existing model's collection", () => {
        expect(() => buildGeneratedModels({
            specs: [{ category: "notes", config: makeConfig() }],
            existingModels: { someOwner: existingNotesCollection },
            counterModel,
        })).toThrow(/collection "notes" is used by an existing model/);
    });

    it("throws when two specs share a collection", () => {
        const category = nextCategory();
        expect(() => buildGeneratedModels({
            specs: [{ category, config: makeConfig() }, { category, config: makeConfig() }],
            existingModels: {},
            counterModel,
        })).toThrow(/two specs/);
    });

    it("returns the identical model instance when called twice", () => {
        const specs: GeneratedModelSpec[] = [{ category: nextCategory(), config: makeConfig() }];
        const first = buildGeneratedModels({ specs, existingModels: {}, counterModel });
        const second = buildGeneratedModels({ specs, existingModels: {}, counterModel });
        expect(second[specs[0]!.category]).toBe(first[specs[0]!.category]);
    });

    it("throws when a mongoose-registered model outside existingModels owns the collection", () => {
        const category = nextCategory("genInfra");
        if (!mongoose.models.GenTestInfraOwner) {
            mongoose.model("GenTestInfraOwner", new Schema({ a: String }), category);
        }
        expect(() => buildGeneratedModels({
            specs: [{ category, config: makeConfig() }],
            existingModels: {},
            counterModel,
        })).toThrow(new RegExp(`collection "${category}" is used by an existing model`));
    });

    it("registers nothing when any spec is refused", () => {
        const good = nextCategory();
        expect(() => buildGeneratedModels({
            specs: [
                { category: good, config: makeConfig() },
                { category: nextCategory(), config: makeConfig({}, [makeField({ name: "doc", type: "file" })]) },
            ],
            existingModels: {},
            counterModel,
        })).toThrow(/"file"/);
        expect(mongoose.models[`GeneratedCategory_${good}`]).toBeUndefined();
    });
});

/**
 * Generic CRUD proof for every registry industry that declares `generatedModels`
 * (the `new:industry` scaffold's 2 categories are covered the moment one is
 * registered). Real generated models against mongodb-memory-server, through the
 * db helpers (`addItemToDb`, `getDataFromDb`, `updateItemFromDb`,
 * `deleteItemFromDb`): create, read, update and delete scoped by `tenantId`,
 * cross-tenant reads empty, invalid field rejected. The example app's
 * categories (`exampleApp/`) go through it, so it never runs empty.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import mongoose, { Schema, Types } from "mongoose";
// Not declared in base-app's package.json (lockfile is frozen; see integration/systemBootstrap.test.ts).
import { setupTestDb, teardownTestDb, type TestDbHandle } from "@moix197/test-utils/src/db";
import { addItemToDb, deleteItemFromDb, getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import { buildGeneratedModels, type CounterModel } from "@moix197/db";
import type { CategoryConfig, FieldDef } from "@moix197/helpers";
import { createFormValues } from "@moix197/helpers";
import type { IndustryDefinition } from "@/industries/_core/defineIndustry";
import { industryRegistry } from "@/industries/registry";
import { withWrittenModels } from "@/data/models/productModels";
import { serverSettings } from "@moix197/product/server";

const TENANT_A = new Types.ObjectId("64b000000000000000000001");
const TENANT_B = new Types.ObjectId("64b000000000000000000002");

// As `data/models/models.ts` does: with the models the product folder writes itself
const specs = withWrittenModels(industryRegistry.generatedModelSpecs, Object.keys(serverSettings.models ?? {}), serverSettings.models);

const counterSchema = new Schema({
    tenantId: { type: Schema.Types.ObjectId, required: true },
    category: { type: String, required: true },
    seq: { type: Number, required: true, default: 0 },
});
counterSchema.index({ tenantId: 1, category: 1 }, { unique: true });
const Counter = mongoose.models.IndustriesCrudCounter ?? mongoose.model("IndustriesCrudCounter", counterSchema, "industriesCrudCounters");

const models = buildGeneratedModels({
    specs,
    existingModels: { counters: Counter },
    counterModel: Counter as unknown as CounterModel,
});

type Doc = Record<string, unknown> & { _id: Types.ObjectId; tenantId: Types.ObjectId };

function createFields(config: CategoryConfig): FieldDef[] {
    return (createFormValues(config.forms?.create) ?? []) as FieldDef[];
}

function firstOptionValue(field: Extract<FieldDef, { type: "select" }>): string {
    const first = Array.isArray(field.options) ? field.options[0] : undefined;
    return typeof first === "string" ? first : String((first as { value: unknown }).value);
}

/** One valid value per supported v1 field type. */
function sampleValue(field: FieldDef): unknown {
    switch (field.type) {
        case "text":
        case "textarea":
            return `sample ${field.name}`;
        case "number":
            return 7;
        case "checkbox":
            return true;
        case "date":
            return new Date("2026-01-15T12:00:00Z");
        case "select":
            return firstOptionValue(field);
        case "searchableSelect":
            return new Types.ObjectId();
        default:
            throw new Error(`industriesCrud: no sample for field type "${field.type}" (${field.name})`);
    }
}

function sampleRow(config: CategoryConfig): Record<string, unknown> {
    return Object.fromEntries(createFields(config).map((field) => [field.name, sampleValue(field)]));
}

function firstTextField(config: CategoryConfig): string {
    const field = createFields(config).find((candidate) => candidate.type === "text");
    if (!field) throw new Error("industriesCrud: the category has no text field to update");
    return field.name;
}

function firstNumberField(config: CategoryConfig): string | undefined {
    return createFields(config).find((field) => field.type === "number")?.name;
}

let db: TestDbHandle | undefined;

beforeAll(async () => {
    db = await setupTestDb();
    await Promise.all(Object.values(models).map((model) => model.syncIndexes()));
}, 60_000);

afterAll(async () => {
    if (db) await teardownTestDb(db);
});

describe("industries with generated models", () => {
    it("exercises every declared generated model, the example app's among them", () => {
        const declared = (industryRegistry.list as readonly IndustryDefinition[]).flatMap((entry) => entry.generatedModels ?? []);
        expect(Object.keys(models)).toEqual(declared);
        expect(declared).toEqual(expect.arrayContaining(["repairs", "appointments", "inspections"]));
    });

    describe.each(specs.map((spec) => [`${spec.industry}/${spec.category}`, spec] as const))("%s", (_label, spec) => {
        const { category, config } = spec;

        it("creates a row pinned to its tenantId and reads it back", async () => {
            const created = await addItemToDb<Doc>({ category, models, data: { ...sampleRow(config), tenantId: TENANT_A } });
            expect(String(created.tenantId)).toBe(String(TENANT_A));
            expect(created.seqId).toEqual(expect.any(Number));

            const rows = await getDataFromDb<Doc>({ category, models, data: { tenantId: TENANT_A } });
            expect(rows.map((row) => String(row._id))).toContain(String(created._id));
            expect(rows.every((row) => String(row.tenantId) === String(TENANT_A))).toBe(true);
        });

        it("updates the row by id within its tenant and refuses another tenant's filter", async () => {
            const created = await addItemToDb<Doc>({ category, models, data: { ...sampleRow(config), tenantId: TENANT_A } });
            const field = firstTextField(config);

            await updateItemFromDb({ id: String(created._id), category, models, filterValues: { tenantId: TENANT_A }, data: { [field]: "changed" } });
            const [row] = await getDataFromDb<Doc>({ category, models, data: { _id: created._id, tenantId: TENANT_A } });
            expect(row![field]).toBe("changed");

            const foreign = await updateItemFromDb({
                id: String(created._id),
                category,
                models,
                filterValues: { tenantId: TENANT_B },
                data: { [field]: "hijacked" },
            });
            expect(foreign.matchedCount).toBe(0);
            const [after] = await getDataFromDb<Doc>({ category, models, data: { _id: created._id, tenantId: TENANT_A } });
            expect(after![field]).toBe("changed");
        });

        it("deletes the row within its tenant only", async () => {
            const created = await addItemToDb<Doc>({ category, models, data: { ...sampleRow(config), tenantId: TENANT_A } });

            await expect(deleteItemFromDb({ id: String(created._id), category, models, filterValues: { tenantId: TENANT_B } })).rejects.toThrow();
            expect(await getDataFromDb<Doc>({ category, models, data: { _id: created._id, tenantId: TENANT_A } })).toHaveLength(1);

            await deleteItemFromDb({ id: String(created._id), category, models, filterValues: { tenantId: TENANT_A } });
            expect(await getDataFromDb<Doc>({ category, models, data: { _id: created._id, tenantId: TENANT_A } })).toHaveLength(0);
        });

        it("returns nothing for another tenant", async () => {
            await addItemToDb<Doc>({ category, models, data: { ...sampleRow(config), tenantId: TENANT_A } });
            expect(await getDataFromDb<Doc>({ category, models, data: { tenantId: TENANT_B } })).toEqual([]);
        });

        it("rejects an insert without tenantId and an invalid field value", async () => {
            await expect(addItemToDb({ category, models, data: sampleRow(config) })).rejects.toThrow(/tenantId/);

            const numberField = firstNumberField(config);
            if (numberField) {
                await expect(
                    addItemToDb({ category, models, data: { ...sampleRow(config), [numberField]: "not-a-number", tenantId: TENANT_A } }),
                ).rejects.toThrow();
            }
        });
    });
});

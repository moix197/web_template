import { describe, it, expect, vi, beforeEach } from "vitest";

// Plan `generated-models` Phase 2: a registry entry's `generatedModels` get
// tenant-scoped models from `buildGeneratedModels` (@moix197/db), and a
// test-only fixture industry (`fixture_clinic`, not shipped) creates through
// the real resolveContext + runCreateLifecycle (real validation and field
// guard) and reads through the real getData `fetchDefault`. Only the db
// operations are faked; the main insert is captured, never written.

const TENANT = "64b000000000000000000001";
const OTHER_TENANT = "64b000000000000000000002";
const ME = "64b0000000000000000000aa";

type Doc = Record<string, unknown>;
type InsertOperation = { category: string; data: Doc };

// Inserts are captured, then the write throws: nothing is ever written.
const db = vi.hoisted(() => {
    const inserts: Array<{ category: string; data: Record<string, unknown> }> = [];
    const capture = (operations: typeof inserts) => {
        inserts.push(...operations.map(({ category, data }) => ({ category, data })));
        throw new Error("REACHED_WRITE");
    };
    return {
        inserts,
        getDataFromDb: vi.fn(async (): Promise<unknown[]> => []),
        checkIfItemExistsOnDb: vi.fn(async (): Promise<unknown> => null),
        addItemToDb: vi.fn(async (args: { category: string; data: Record<string, unknown> }) => capture([args])),
        addItemsWithTransaction: vi.fn(async (args: { operations: typeof inserts }) => capture(args.operations)),
    };
});
// fetchers.ts reads `basicModels` from the app registry: point it at the fixture's generated models.
const app = vi.hoisted(() => ({ basicModels: {} as Record<string, unknown> }));

vi.mock("@moix197/db/server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@moix197/db/server")>()),
    getDataFromDb: db.getDataFromDb,
    checkIfItemExistsOnDb: db.checkIfItemExistsOnDb,
    addItemToDb: db.addItemToDb,
    addItemsWithTransaction: db.addItemsWithTransaction,
}));
// Core's own industries only: this file brings its own fixture industry
vi.mock("@moix197/product", async (importActual) => ({ ...(await importActual<object>()), settings: {} }));
vi.mock("@moix197/product/server", () => ({ serverSettings: {} }));
vi.mock("@/data/models/models", () => ({ basicModels: app.basicModels }));

import mongoose, { Schema } from "mongoose";
import { buildGeneratedModels, type CounterModel } from "@moix197/db";
import { defineCategoryConfig, type CategoryConfig, type CategoryConfigMap } from "@moix197/helpers";
import { setAuthConfig } from "@moix197/auth/config";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { resolveContext, runCreateLifecycle, type CreateLifecycleDeps } from "@moix197/server-helpers";
import { buildIndustryRegistry, defineIndustry, type IndustryDefinition } from "@/industries/_core/defineIndustry";
import { industryRegistry } from "@/industries/registry";
import { getConfigByCategory as getShippedConfigs } from "@/data/config/configs";
import { industryRoleRegistry } from "@/data/roles/registry";
import { buildStandardRoles } from "@/data/roles/standardRoles";
import { fetchDefault, type FetchDataParams } from "../app/api/getData/fetchers";

// ---------------------------------------------------------------------------
// Fixture industry (test-only)
// ---------------------------------------------------------------------------

const patientFields = [
    { name: "name", type: "text", validation: "text" },
    { name: "birthDate", type: "date", validation: "date" },
    {
        name: "status",
        type: "select",
        validation: "text",
        options: [
            { value: "active", name: "Active" },
            { value: "inactive", name: "Inactive" },
        ],
    },
] as const;

const visitFields = [
    { name: "patientId", type: "searchableSelect", validation: "objectId", options: "patients" },
    { name: "visitAt", type: "date", validation: "date" },
    { name: "fee", type: "number", validation: "number" },
    { name: "paid", type: "checkbox", validation: "boolean" },
    { name: "notes", type: "textarea", validation: "text", required: false },
] as const;

function readValues(fields: readonly { name: string }[]) {
    return [...fields.map(({ name }) => ({ name })), { name: "seqId" }];
}

const patients = defineCategoryConfig({
    data: { name: "patients", singularName: "Patient", pluralName: "Patients" },
    forms: { create: { values: patientFields }, update: { values: patientFields }, read: { values: readValues(patientFields) } },
});

const visits = defineCategoryConfig({
    data: { name: "visits", singularName: "Visit", pluralName: "Visits" },
    forms: { create: { values: visitFields }, update: { values: visitFields }, read: { values: readValues(visitFields) } },
});

const fixtureClinic = defineIndustry({
    key: "fixture_clinic",
    label: { en: "Fixture clinic", es: "Clínica de prueba" },
    visibility: "internal",
    roles: "standard",
    categories: { patients, visits },
    generatedModels: ["patients", "visits"],
});

const fixtureRegistry = buildIndustryRegistry([...industryRegistry.list, fixtureClinic]);

const counterModel: CounterModel = { findOneAndUpdate: vi.fn(async () => ({ seq: 7 })) };
const generatedModels = buildGeneratedModels({ specs: fixtureRegistry.generatedModelSpecs, existingModels: {}, counterModel });
Object.assign(app.basicModels, generatedModels);

setAuthConfig({
    industryRoleRegistry: { ...industryRoleRegistry, fixture_clinic: buildStandardRoles(Object.keys(fixtureClinic.categories)) },
});

/** The shipped configs, plus the fixture's categories overlaid on common for `fixture_clinic`. */
function getConfigByCategory(industry: string | null | undefined): CategoryConfigMap {
    if (industry !== fixtureClinic.key) return getShippedConfigs(industry);
    return { ...getShippedConfigs(null), ...fixtureRegistry.categoriesByIndustry[fixtureClinic.key] };
}

const session = { startTransaction: vi.fn(), commitTransaction: vi.fn(), abortTransaction: vi.fn(), endSession: vi.fn() };

function makeDeps(basicModels: CreateLifecycleDeps["basicModels"]): CreateLifecycleDeps {
    return {
        getConfigByCategory,
        basicModels,
        connectToDatabase: async () => ({ client: { startSession: () => session } }) as never,
        validateValues: validateValuesFromDataModelAndReturnOnlyValidOnes,
        allowedFieldsForAction,
    };
}

const deps = makeDeps(generatedModels);

function makeUserTenant(role: string) {
    return { _id: ME, role, tenantId: { _id: TENANT, industry: fixtureClinic.key } };
}
const userToken = { id: "64b0000000000000000000cc", role: "user" };

function makeBody(category: string, data: Doc) {
    return { category, data, activeTenant: { _id: TENANT } };
}

async function createItem(role: string, category: string, data: Doc, lifecycleDeps = deps) {
    const body = makeBody(category, data);
    const userTenant = makeUserTenant(role);
    const ctx = await resolveContext(body, userToken, userTenant, lifecycleDeps);
    return runCreateLifecycle({
        body,
        userToken,
        userTenant,
        cfgForCat: ctx.cfgForCat,
        validatedValues: ctx.validatedValues,
        tenantId: ctx.tenantId,
        broadcastCallback: vi.fn(),
        deps: lifecycleDeps,
    });
}

function expectNoWrite() {
    expect(db.inserts).toEqual<InsertOperation[]>([]);
    expect(db.addItemsWithTransaction).not.toHaveBeenCalled();
    expect(db.addItemToDb).not.toHaveBeenCalled();
}

const ANA_PAYLOAD = { name: "Ana", birthDate: "2024-01-02", status: "active", evil: "x", tenantId: OTHER_TENANT };
const ANA_VALIDATED = { name: "Ana", birthDate: new Date(Date.UTC(2024, 0, 2, 12)), status: "active" };

beforeEach(() => {
    vi.clearAllMocks();
    db.inserts.length = 0;
});

// ---------------------------------------------------------------------------
// Registry wiring
// ---------------------------------------------------------------------------

describe("registry generatedModels", () => {
    it("builds the registry with the fixture and lists its generated categories", () => {
        expect(fixtureRegistry.keys).toContain("fixture_clinic");
        expect(fixtureRegistry.generatedModelSpecs.filter(({ industry }) => industry === "fixture_clinic")).toEqual([
            { industry: "fixture_clinic", category: "patients", config: patients },
            { industry: "fixture_clinic", category: "visits", config: visits },
        ]);
        expect(Object.keys(generatedModels)).toEqual(fixtureRegistry.generatedModelSpecs.map(({ category }) => category));
    });

    it("generates only what the registered industries ask for, and nothing when none does", () => {
        const asked = industryRegistry.list.flatMap(({ key, generatedModels: keys = [] }) => keys.map((category) => [key, category]));
        expect(industryRegistry.generatedModelSpecs.map(({ industry, category }) => [industry, category])).toEqual(asked);
        const quiet = buildIndustryRegistry(industryRegistry.list.filter(({ generatedModels: keys }) => !keys?.length));
        expect(quiet.generatedModelSpecs).toEqual([]);
        expect(buildGeneratedModels({ specs: quiet.generatedModelSpecs, existingModels: {}, counterModel })).toEqual({});
    });

    it("gives basicModels a generated model for those categories only", async () => {
        const actual = await vi.importActual<typeof import("@/data/models/models")>("@/data/models/models");
        const generated = Object.entries(actual.basicModels).filter(([, model]) => model.modelName.startsWith("GeneratedCategory_"));
        expect(generated.map(([category]) => category)).toEqual(industryRegistry.generatedModelSpecs.map(({ category }) => category));
        expect(Object.keys(actual.basicModels)).not.toContain("patients");
        expect(actual.basicModels.contacts.modelName).toBe("Contact");
    });

    it("rejects a generatedModels item that is not a category key", () => {
        const entry: IndustryDefinition = { ...fixtureClinic, key: "fixture_typo", generatedModels: ["nope"] };
        expect(() => buildIndustryRegistry([entry])).toThrow(/not a category/);
    });

    it("rejects a generated category whose data.name differs from its key", () => {
        const renamed: CategoryConfig = { ...patients, data: { ...patients.data, name: "people" } };
        const entry: IndustryDefinition = { ...fixtureClinic, categories: { patients: renamed }, generatedModels: ["patients"] };
        expect(() => buildIndustryRegistry([entry])).toThrow(/data\.name "people"/);
    });

    it("rejects a generated category whose data.model points at another model", () => {
        const shared: CategoryConfig = { ...patients, data: { ...patients.data, model: "contacts" } };
        const entry: IndustryDefinition = { ...fixtureClinic, categories: { patients: shared }, generatedModels: ["patients"] };
        expect(() => buildIndustryRegistry([entry])).toThrow(/data\.model "contacts"/);
    });

    it("refuses an unsupported field at wiring and registers no model of the entry", () => {
        const scans = defineCategoryConfig({
            data: { name: "fixtureScans", singularName: "Scan", pluralName: "Scans" },
            forms: {
                create: {
                    values: [
                        {
                            name: "document",
                            type: "file",
                            validation: "fileObject",
                            rootName: "scans",
                            parentId: "_id",
                            documentFolder: "scans",
                            tenantId: "tenantId",
                        },
                    ],
                },
            },
        });
        const notes = defineCategoryConfig({
            data: { name: "fixtureNotes", singularName: "Note", pluralName: "Notes" },
            forms: { create: { values: [{ name: "text", type: "text", validation: "text" }] } },
        });
        const withFile = defineIndustry({
            key: "fixture_files",
            label: { en: "Fixture files", es: "Archivos de prueba" },
            visibility: "internal",
            roles: "standard",
            categories: { fixtureNotes: notes, fixtureScans: scans },
            generatedModels: ["fixtureNotes", "fixtureScans"],
        });
        const registry = buildIndustryRegistry([withFile]);

        expect(() => buildGeneratedModels({ specs: registry.generatedModelSpecs, existingModels: {}, counterModel })).toThrow(
            /"fixtureScans": field "document" has unsupported type "file"/,
        );
        expect(mongoose.modelNames()).not.toContain("GeneratedCategory_fixtureNotes");
        expect(mongoose.modelNames()).not.toContain("GeneratedCategory_fixtureScans");
    });
});

// ---------------------------------------------------------------------------
// Create through the normal lifecycle
// ---------------------------------------------------------------------------

describe("fixture_clinic create through resolveContext + runCreateLifecycle", () => {
    it("a member's patients insert carries the caller's tenantId and validates on the generated model", async () => {
        await expect(createItem("member", "patients", ANA_PAYLOAD)).rejects.toThrow("REACHED_WRITE");

        expect(db.inserts).toHaveLength(1);
        const [insert] = db.inserts;
        expect(insert!.category).toBe("patients");
        expect(insert!.data).toEqual({ ...ANA_VALIDATED, tenantId: TENANT, _id: expect.anything() });

        // validate() runs the seqId hook (fake counter), as a real insert would.
        const doc = new generatedModels.patients!(insert!.data);
        await expect(doc.validate()).resolves.toBeUndefined();
        expect(doc.seqId).toBe(7);
        expect(String(doc.tenantId)).toBe(TENANT);
        expect(new generatedModels.patients!({ ...insert!.data, seqId: doc.seqId }).validateSync()).toBeUndefined();
    });

    it("rejects a viewer's create before any write", async () => {
        await expect(createItem("viewer", "patients", ANA_PAYLOAD)).rejects.toThrow(/No valid fields/);
        expectNoWrite();
    });

    it("rejects an invalid visits patientId before any write", async () => {
        await expect(createItem("member", "visits", { patientId: "not-an-id" })).rejects.toThrow(/patientId/);
        expectNoWrite();
    });
});

// ---------------------------------------------------------------------------
// Invariant: validation reads the config only, never the model
// ---------------------------------------------------------------------------

describe("Invariant: generated and hand-written models validate identically", () => {
    async function validatedWith(lifecycleDeps: CreateLifecycleDeps) {
        const ctx = await resolveContext(makeBody("patients", ANA_PAYLOAD), userToken, makeUserTenant("member"), lifecycleDeps);
        return ctx.validatedValues;
    }

    it("returns exactly the form fields, dropping evil and the client tenantId", async () => {
        expect(await validatedWith(deps)).toEqual(ANA_VALIDATED);
    });

    it("the validated output plus the server tenantId passes the generated model", () => {
        const doc = new generatedModels.patients!({ ...ANA_VALIDATED, tenantId: TENANT, seqId: 1 });
        expect(doc.validateSync()).toBeUndefined();
    });

    it("a hand-written stand-in model yields the same validated output", async () => {
        const handWrittenPatients =
            mongoose.models.FixtureHandWrittenPatient ??
            mongoose.model(
                "FixtureHandWrittenPatient",
                new Schema({ name: String, birthDate: Date, status: String, tenantId: Schema.Types.ObjectId }),
            );
        const handWrittenDeps = makeDeps({ ...generatedModels, patients: handWrittenPatients });

        expect(await validatedWith(handWrittenDeps)).toEqual(await validatedWith(deps));
    });
});

// ---------------------------------------------------------------------------
// Read through the normal fetcher
// ---------------------------------------------------------------------------

describe("fixture_clinic read through getData fetchDefault", () => {
    it("pins the patients read to the caller's tenant", async () => {
        const params = {
            category: "patients",
            data: JSON.stringify({ tenantId: OTHER_TENANT }),
            activeTenantId: TENANT,
            filters: "{}",
            userToken: { id: userToken.id, role: "user" },
            userTenant: { _id: ME, userId: userToken.id, role: "member", tenantId: { _id: TENANT, industry: fixtureClinic.key } },
            cfgForCat: getConfigByCategory(fixtureClinic.key).patients,
            select: "",
            filterQuery: { tenantId: OTHER_TENANT },
            sortObject: {},
            visibilityContext: undefined,
            visibilityConfig: undefined,
            limit: undefined,
            skip: undefined,
        } satisfies FetchDataParams;

        await fetchDefault(params);

        expect(db.getDataFromDb).toHaveBeenCalledTimes(1);
        expect(db.getDataFromDb).toHaveBeenCalledWith(
            expect.objectContaining({
                category: "patients",
                data: expect.objectContaining({ tenantId: TENANT }),
                models: expect.objectContaining({ patients: generatedModels.patients }),
            }),
        );
    });
});

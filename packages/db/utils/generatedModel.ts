/**
 * Tenant-scoped Mongoose models generated from simple category configs.
 *
 * Server-only: imports mongoose. Only the app's model registry
 * (`data/models/models.ts`) may import it; the industry registry never does.
 *
 * Every generated schema carries `tenantId` (required, immutable), a per-tenant
 * `seqId`, timestamps and the `{ tenantId, seqId }` / `{ tenantId, createdAt }`
 * compound indexes. Nothing in the signature can remove them. Configs that
 * are not tenant-scoped or not "simple" are refused with an error naming the
 * category, the field and the supported types.
 */
import mongoose, { Schema } from "mongoose";
import type { HydratedDocument, Model, SchemaDefinition, SchemaDefinitionProperty, Types } from "mongoose";
import {
    canCreateWithoutActiveTenant,
    createFormValues,
    type CategoryConfig,
    type FieldDef,
    type FormFieldsDef,
} from "@moix197/helpers";
import { getNextSeqId, type CounterModel } from "./seqId";
import { acceptUnpickedRecords } from "./unpickedRecords";

/** One category to generate: its registry key and its config. */
export interface GeneratedModelSpec {
    readonly category: string;
    readonly config: CategoryConfig;
    /** Owning industry; informational only. */
    readonly industry?: string;
    /** The stored fields, when the forms cannot say them. */
    readonly model?: WrittenModel;
}

/** What a category's model stores, written by hand. The system fields and their indexes are still added here. */
export interface WrittenModel {
    /** A Mongoose schema definition. */
    readonly fields: Readonly<Record<string, unknown>>;
    /** `tenantId` is put first in each, so `unique` means unique in one workspace. */
    readonly indexes?: readonly { readonly fields: Readonly<Record<string, 1 | -1>>; readonly unique?: boolean }[];
}

/** The system fields every generated document carries. */
export interface GeneratedCategoryDoc {
    tenantId: Types.ObjectId;
    seqId: number;
    createdAt: Date;
    updatedAt: Date;
    [field: string]: unknown;
}

export type GeneratedCategoryModel = Model<GeneratedCategoryDoc>;

/** The slice of an existing model the collision check reads. */
export interface ExistingModelLike {
    readonly collection: { readonly collectionName: string };
}

export interface BuildGeneratedModelsParams {
    readonly specs: readonly GeneratedModelSpec[];
    readonly existingModels: Readonly<Record<string, ExistingModelLike>>;
    readonly counterModel: CounterModel;
}

const SUPPORTED_TYPES_HINT =
    "Supported field types: text, textarea, number, checkbox, date, select, searchableSelect(objectId). Write a hand-written model instead.";

const RESERVED_FIELD_NAMES = new Set(["_id", "__v", "tenantId", "seqId", "createdAt", "updatedAt"]);

/** Category keys become collection names as is: keep them plain identifiers. */
const CATEGORY_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_]*$/;

type GeneratedFieldType = StringConstructor | NumberConstructor | BooleanConstructor | DateConstructor | typeof Schema.Types.ObjectId;

function refuse(category: string, reason: string): Error {
    return new Error(`Generated model "${category}": ${reason}. ${SUPPORTED_TYPES_HINT}`);
}

const GENERATED_MODEL_PREFIX = "GeneratedCategory_";

function generatedModelName(category: string): string {
    return `${GENERATED_MODEL_PREFIX}${category}`;
}

/** The create form, also one with only list sections. */
function formFieldsOf(create: NonNullable<CategoryConfig["forms"]>["create"]): FormFieldsDef | undefined {
    return create === undefined || Array.isArray(create) ? undefined : (create as FormFieldsDef);
}

function sectionFieldsOf(form: FormFieldsDef | undefined): readonly unknown[] {
    return [...(form?.fieldList ?? []), ...(form?.arrayList ?? [])];
}

/** Refuses configs that are not tenant-scoped (writes without a tenant, related / user-only reads). */
function assertTenantScoped(category: string, config: CategoryConfig): void {
    if (!CATEGORY_KEY_PATTERN.test(category)) {
        throw refuse(category, "the category key must be a plain identifier (letters, digits, _)");
    }
    if (canCreateWithoutActiveTenant(config)) {
        throw refuse(category, "requiresActiveTenant: false allows writes without a tenant");
    }
    if (config.skipRoleCheckForCreate) {
        throw refuse(category, "skipRoleCheckForCreate is not supported");
    }
    const scope = config.data.scope;
    if (scope === "related" || scope === "userOnly") {
        throw refuse(category, `data.scope "${scope}" is not tenant-scoped`);
    }
}

/** Fields of the create and update forms, by name. Refuses `fieldList` / `arrayList` sections. */
export function collectFormFields(category: string, config: CategoryConfig): readonly FieldDef[] {
    const create = config.forms?.create;
    const createForm = formFieldsOf(create);
    const updateForm = config.forms?.update;
    if (sectionFieldsOf(createForm).length > 0 || sectionFieldsOf(updateForm).length > 0) {
        throw refuse(category, "fieldList / arrayList sections are not supported");
    }
    return [...(createFormValues(create) ?? []), ...(updateForm?.values ?? [])];
}

function selectHasOnlyStringValues(field: Extract<FieldDef, { type: "select" }>): boolean {
    if (field.options === undefined) return true;
    if (typeof field.options === "string") return false; // runtime option source: values unknown
    return field.options.every((option) => typeof option === "string" || typeof option.value === "string");
}

/** The Mongoose type of one supported field; throws naming the field otherwise. */
export function mapFieldToSchemaType(category: string, field: FieldDef): GeneratedFieldType {
    switch (field.type) {
        case "text":
        case "textarea":
            return String;
        case "number":
            return Number;
        case "checkbox":
            return Boolean;
        case "date":
            return Date;
        case "select":
            if (selectHasOnlyStringValues(field)) return String;
            throw refuse(category, `field "${field.name}" (select) must list static string option values`);
        case "searchableSelect":
            if (field.validation === "objectId") return Schema.Types.ObjectId;
            throw refuse(category, `field "${field.name}" (searchableSelect) needs validation "objectId"`);
        default:
            throw refuse(category, `field "${field.name}" has unsupported type "${field.type}"`);
    }
}

function assertFieldName(category: string, name: string): void {
    if (name.includes(".")) throw refuse(category, `field "${name}" is a dotted path`);
    if (RESERVED_FIELD_NAMES.has(name)) throw refuse(category, `field "${name}" is a reserved name`);
}

/** Maps every form field (union by name), refusing reserved names and cross-form type conflicts. */
function mapFormFields(category: string, fields: readonly FieldDef[]): Map<string, GeneratedFieldType> {
    const mapped = new Map<string, GeneratedFieldType>();
    for (const field of fields) {
        assertFieldName(category, field.name);
        const type = mapFieldToSchemaType(category, field);
        const previous = mapped.get(field.name);
        if (previous !== undefined && previous !== type) {
            throw refuse(category, `field "${field.name}" has conflicting types across create and update`);
        }
        mapped.set(field.name, type);
    }
    return mapped;
}

function assertReadFieldsDeclared(category: string, config: CategoryConfig, declared: ReadonlyMap<string, unknown>): void {
    for (const { name } of config.forms?.read?.values ?? []) {
        if (!declared.has(name) && !RESERVED_FIELD_NAMES.has(name)) {
            throw refuse(category, `read field "${name}" is neither a form field nor a system field`);
        }
    }
}

/** Throws unless the config is tenant-scoped and simple; returns its mapped form fields. */
export function assertGeneratable(category: string, config: CategoryConfig): Map<string, GeneratedFieldType> {
    assertTenantScoped(category, config);
    const mapped = mapFormFields(category, collectFormFields(category, config));
    assertReadFieldsDeclared(category, config, mapped);
    return mapped;
}

/** Throws unless the config is tenant-scoped and the written fields cover its forms (Mongoose drops unknown ones silently). */
function assertWrittenModel(category: string, config: CategoryConfig, { fields }: WrittenModel): void {
    assertTenantScoped(category, config);
    for (const name of Object.keys(fields)) assertFieldName(category, name);
    const { create, update, read } = config.forms ?? {};
    const createForm = formFieldsOf(create);
    const sections = [createForm, update].flatMap((form) => sectionFieldsOf(form) as { name: string }[]);
    const used = [...(createForm?.values ?? []), ...(update?.values ?? []), ...sections, ...(read?.values ?? [])];
    for (const { name } of used) {
        const root = name.split(".")[0] ?? name;
        if (!Object.hasOwn(fields, root) && !RESERVED_FIELD_NAMES.has(root)) {
            throw new Error(`Model "${category}": the form field "${name}" is not one of its fields`);
        }
    }
}

function toSchemaDefinition(fields: Readonly<Record<string, SchemaDefinitionProperty>>): SchemaDefinition {
    const definition: Record<string, SchemaDefinitionProperty> = { ...fields };
    // System fields last so no form field can shadow them (reserved names are refused anyway).
    definition.tenantId = { type: Schema.Types.ObjectId, required: true, ref: "Tenant", immutable: true };
    definition.seqId = { type: Number, required: true };
    return definition;
}

/** `unique` or `index` on a field would span workspaces: one could tell what another one stores. */
function assertIndexesPerTenant(category: string, schema: Schema<GeneratedCategoryDoc>): void {
    const shared = schema.indexes().find(([fields]) => Object.keys(fields)[0] !== "tenantId");
    if (shared) throw new Error(`Model "${category}": the index on "${Object.keys(shared[0]).join(", ")}" spans workspaces; list it in "indexes" instead`);
}

/**
 * The tenant-scoped schema for one simple category config. The seqId hook
 * needs the counter model, so it is added by `buildGeneratedModels`.
 */
export function buildGeneratedCategorySchema(category: string, config: CategoryConfig, model?: WrittenModel): Schema<GeneratedCategoryDoc> {
    if (model) assertWrittenModel(category, config, model);
    const fields = model
        ? (model.fields as Record<string, SchemaDefinitionProperty>)
        : Object.fromEntries([...assertGeneratable(category, config)].map(([name, type]) => [name, { type }]));
    const schema = new Schema<GeneratedCategoryDoc>(toSchemaDefinition(fields), {
        timestamps: true,
        strict: true,
        collection: category,
    });
    schema.index({ tenantId: 1, seqId: 1 }, { unique: true });
    schema.index({ tenantId: 1, createdAt: -1 });
    for (const index of model?.indexes ?? []) schema.index({ tenantId: 1, ...index.fields }, { unique: index.unique ?? false });
    assertIndexesPerTenant(category, schema);
    acceptUnpickedRecords(schema);
    return schema;
}

/** Fills `seqId` per tenant on insert. Without a tenant it does nothing, so validation rejects the document. */
function addSeqIdHook(schema: Schema<GeneratedCategoryDoc>, category: string, counterModel: CounterModel): void {
    schema.pre<HydratedDocument<GeneratedCategoryDoc>>("validate", async function () {
        if (!this.isNew || this.seqId != null || this.tenantId == null) return;
        this.seqId = await getNextSeqId({ tenantId: this.tenantId, category, counterModel });
    });
}

/** The cached model when present (hot reload, warm instances), else a new one bound to `collection`. */
export function getOrCreateModel(name: string, schema: Schema<GeneratedCategoryDoc>, collection: string): GeneratedCategoryModel {
    const cached = mongoose.models[name] as GeneratedCategoryModel | undefined;
    return cached ?? mongoose.model<GeneratedCategoryDoc>(name, schema, collection);
}

/**
 * Collections of the caller's models plus every model registered with
 * mongoose (infra models such as MigrationRun live outside the app registry).
 * Generated models are skipped so a rebuild finds its own cached models.
 */
function collectExistingCollections(existingModels: Readonly<Record<string, ExistingModelLike>>): Set<string> {
    const registered = Object.entries(mongoose.models)
        .filter(([name]) => !name.startsWith(GENERATED_MODEL_PREFIX))
        .map(([, model]) => model.collection.collectionName);
    return new Set([...Object.values(existingModels).map((m) => m.collection.collectionName), ...registered]);
}

/** A generated model must never attach to an existing collection or registry key. */
function assertNoCollisions(specs: readonly GeneratedModelSpec[], existingModels: Readonly<Record<string, ExistingModelLike>>): void {
    const existingCollections = collectExistingCollections(existingModels);
    const seen = new Set<string>();
    for (const { category } of specs) {
        if (Object.prototype.hasOwnProperty.call(existingModels, category)) {
            throw new Error(`Generated model "${category}": the key is already a hand-written model.`);
        }
        if (existingCollections.has(category)) {
            throw new Error(`Generated model "${category}": collection "${category}" is used by an existing model.`);
        }
        if (seen.has(category)) {
            throw new Error(`Generated model "${category}": collection "${category}" is listed by two specs.`);
        }
        seen.add(category);
    }
}

/**
 * Builds a tenant-scoped model per spec, keyed by category. Every spec is
 * checked before any model is registered, so a refused spec registers nothing.
 */
export function buildGeneratedModels({ specs, existingModels, counterModel }: BuildGeneratedModelsParams): Record<string, GeneratedCategoryModel> {
    assertNoCollisions(specs, existingModels);
    const schemas = specs.map(({ category, config, model }) => ({ category, schema: buildGeneratedCategorySchema(category, config, model) }));
    const models: Record<string, GeneratedCategoryModel> = {};
    for (const { category, schema } of schemas) {
        addSeqIdHook(schema, category, counterModel);
        models[category] = getOrCreateModel(generatedModelName(category), schema, category);
    }
    return models;
}

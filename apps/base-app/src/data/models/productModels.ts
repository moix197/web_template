/** What the product folder changes in the model registry (`models.ts`). Server-only. */
import mongoose, { type Model } from "mongoose";
import { acceptUnpickedRecords, addFieldsToModel, getNextSeqId, type CounterModel, type GeneratedModelSpec } from "@moix197/db";
import type { CategoryConfigMap, ProductCategoryChange, ProductFinishedModel, ProductModel } from "@moix197/helpers";
import { toFieldDef } from "../../lib/categoryChanges";

/** Core's models outside its registry, by collection. Some are registered later, so they cannot be read from mongoose here. */
const UNREGISTERED_CORE_MODELS: Readonly<Record<string, string>> = {
    migrationruns: "MigrationRun",
    recurringjobruns: "RecurringJobRun",
    ratelimitcounters: "RateLimitBucket",
    notificationdigestrecipients: "NotificationDigestRecipient",
    notificationdigestruns: "NotificationDigestRun",
};

type ModelMap = Readonly<Record<string, Model<never>>>;

/** The core models that get the fields `categoryChanges` adds, by model key. */
export function extendCoreModels(
    models: ModelMap,
    configs: CategoryConfigMap,
    changes: Readonly<Record<string, ProductCategoryChange>> = {},
): Record<string, Model<never>> {
    const extended: Record<string, Model<never>> = {};
    for (const [category, { addFields = [] }] of Object.entries(changes)) {
        if (addFields.length === 0) continue;
        const data = configs[category]?.data;
        const key = data?.model ?? data?.name ?? category;
        const model = extended[key] ?? (Object.hasOwn(models, key) ? models[key] : undefined);
        if (!model) throw new Error(`packages/product/settings.ts, categoryChanges "${category}": the category has no data model to add fields to`);
        try {
            extended[key] = addFieldsToModel(model, category, addFields.map(toFieldDef));
        } catch (error) {
            throw new Error(`packages/product/settings.ts, categoryChanges "${category}": ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    return extended;
}

/** The registry's specs, with the models `server.ts` writes. Only for the product's own categories. */
export function withWrittenModels(
    specs: readonly GeneratedModelSpec[],
    productCategories: readonly string[],
    models: Readonly<Record<string, ProductModel>> = {},
): GeneratedModelSpec[] {
    const unknown = Object.keys(models).find((category) => !productCategories.includes(category));
    if (unknown !== undefined) throw new Error(`packages/product/server.ts, models "${unknown}": no industry of the product has this category`);
    return specs.map((spec) => (Object.hasOwn(models, spec.category) ? { ...spec, model: models[spec.category] } : spec));
}

function finishedModelProblem(model: Model<never>, takenCollections: ReadonlySet<string>): string | null {
    const collection = model.collection.collectionName;
    if (Object.values(UNREGISTERED_CORE_MODELS).includes(model.modelName)) return `core uses the name "${model.modelName}"`;
    if (takenCollections.has(collection) || Object.hasOwn(UNREGISTERED_CORE_MODELS, collection)) return `its collection "${collection}" is used by another model`;
    if (!(model.schema.path("tenantId") instanceof mongoose.Schema.Types.ObjectId) || !model.schema.path("tenantId").isRequired) return "it needs a required tenantId of type ObjectId";
    const indexes = model.schema.indexes().map(([fields, options]) => ({ first: Object.keys(fields)[0], unique: options?.unique === true }));
    if (!indexes.some(({ first }) => first === "tenantId")) return "it needs an index that starts with tenantId";
    // A unique value across workspaces tells one what another one stores.
    return indexes.some(({ first, unique }) => unique && first !== "tenantId") ? "each unique index must start with tenantId" : null;
}

/** The models the product builds itself, checked: per workspace, in collections of their own. */
export function buildFinishedModels(
    finished: Readonly<Record<string, ProductFinishedModel>> = {},
    { productCategories, coreModels, counterModel, written = {} }: {
        readonly productCategories: readonly string[];
        readonly coreModels: ModelMap;
        readonly counterModel: CounterModel;
        /** `models` of `server.ts`. */
        readonly written?: Readonly<Record<string, unknown>>;
    },
): Record<string, Model<never>> {
    const tools = { nextSeqId: (tenantId: mongoose.Types.ObjectId, category: string) => getNextSeqId({ tenantId, category, counterModel }), acceptUnpickedRecords };
    const built: Record<string, Model<never>> = {};
    for (const [category, build] of Object.entries(finished)) {
        const refuse = (problem: string): never => {
            throw new Error(`packages/product/server.ts, finishedModels "${category}": ${problem}`);
        };
        if (!productCategories.includes(category)) refuse("no industry of the product has this category");
        if (Object.hasOwn(written, category)) refuse('it is also in "models"');
        const model = build(tools) as Model<never>;
        // Also models outside the app's registry, such as the record of migrations.
        const others = [...Object.values(coreModels), ...Object.values(built), ...Object.values(mongoose.models as Record<string, Model<never>>).filter((other) => other !== model)];
        const problem = finishedModelProblem(model, new Set(others.map((other) => other.collection.collectionName)));
        if (problem) refuse(problem);
        built[category] = model;
    }
    return built;
}

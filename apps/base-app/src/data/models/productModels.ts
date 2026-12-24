/** What the product folder changes in the model registry (`models.ts`). Server-only. */
import type { Model } from "mongoose";
import { addFieldsToModel } from "@moix197/db";
import type { CategoryConfigMap, ProductCategoryChange } from "@moix197/helpers";
import { toFieldDef } from "../../lib/categoryChanges";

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
        extended[key] = addFieldsToModel(model, category, addFields.map(toFieldDef));
    }
    return extended;
}

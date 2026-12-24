import mongoose, { type Model } from "mongoose";
import type { FieldDef } from "@moix197/helpers";
import { mapFieldToSchemaType } from "./generatedModel";

/** Schema option that marks an added path, so a second copy of the app code recognises it. */
const ADDED_FIELD = "addedByProduct";

function isAlreadyAdded(model: Model<unknown>, name: string): boolean {
    const path = model.schema.path(name) as { options?: Record<string, unknown> } | undefined;
    if (path?.options?.[ADDED_FIELD]) return true;
    if (path || model.schema.pathType(name) !== "adhocOrUndefined" || name in model.prototype) {
        throw new Error(`model "${model.modelName}" already uses the name "${name}"`);
    }
    return false;
}

/**
 * The model with extra simple optional fields, registered under the same name
 * and collection. Core's paths, hooks and indexes stay as they are. Models are
 * shared by every server bundle of the process: fields already added are kept.
 */
export function addFieldsToModel<TModel extends { readonly modelName: string }>(model: TModel, category: string, fields: readonly FieldDef[]): TModel {
    // eslint-disable-next-line no-restricted-syntax -- every caller passes a mongoose model; its document type does not matter here
    const target = model as unknown as Model<unknown>;
    const missing = fields.filter(({ name }) => !isAlreadyAdded(target, name));
    if (missing.length === 0) return model;
    const schema = target.schema.clone();
    schema.add(Object.fromEntries(missing.map((field) => [field.name, { type: mapFieldToSchemaType(category, field), [ADDED_FIELD]: true }])));
    const extended = mongoose.model(target.modelName, schema, target.collection.collectionName, { overwriteModels: true });
    // eslint-disable-next-line no-restricted-syntax -- the same model with more optional paths
    return extended as unknown as TModel;
}

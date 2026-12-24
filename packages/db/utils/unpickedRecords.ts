import mongoose from "mongoose";
import type { Schema, SchemaType } from "mongoose";

type PathSchema = Pick<Schema, "eachPath" | "path">;

/** The optional "pick a record" paths of a schema and of its lists and sub-documents. */
function eachOptionalId(schema: PathSchema, visit: (type: SchemaType) => void): void {
    schema.eachPath((_name, type) => {
        const inner = (type as { schema?: PathSchema }).schema;
        if (inner) eachOptionalId(inner, visit);
        else if (isOptionalId(type)) visit(type);
    });
}

const isOptionalId = (type: SchemaType | undefined): boolean =>
    type?.instance === "ObjectId" && type.path !== "_id" && !type.isRequired;

/** An empty `$set` value for an optional id clears it. */
function clearEmptyIds(schema: PathSchema, values: unknown): void {
    if (typeof values !== "object" || values === null) return;
    for (const [path, value] of Object.entries(values)) {
        if (value === "" && isOptionalId(schema.path(path))) Reflect.set(values, path, null);
    }
}

/**
 * Forms send "" for a record nobody picked: it is stored as none. Only for what
 * is written: in a filter "" stays refused, or it would match every item without one.
 */
export function acceptUnpickedRecords<TDoc>(schema: Schema<TDoc>): void {
    eachOptionalId(schema, (type) => type.set(function (this: unknown, value: unknown) {
        return value === "" && !(this instanceof mongoose.Query) ? null : value;
    }));
    schema.pre(["updateOne", "updateMany", "findOneAndUpdate"], function () {
        const update = this.getUpdate();
        if (Array.isArray(update)) return;
        clearEmptyIds(schema, update);
        clearEmptyIds(schema, update?.$set);
    });
}

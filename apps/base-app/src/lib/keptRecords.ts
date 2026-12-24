// Records nobody may delete through the app: payments history, invoices, user
// activity and job history. Two layers: `/api/delete` answers 403 before any
// write (`assertDeletable`), and the models themselves refuse deletes
// (`keepRecords`), which also covers cascades, hooks and scripts.
// Database expiry (TTL) indexes are not affected.
import { PUBLIC_HTTP_ERROR_BRAND } from "@moix197/next-server/src/api/handlers/publicHttpError";
import { isRecord } from "@moix197/helpers/src/configHelpers/readFormFields";
import type { Schema } from "mongoose";

/** Categories and model keys whose configs set `preventDelete`; also holds when an industry has no such config. */
const KEPT_CATEGORIES: ReadonlySet<string> = new Set([
    "invoices",
    "transactions",
    "userActivity",
    "queueJobHistory",
]);

/** Branded, not a `UserFacingError`: models outlive the server bundle that registered them, so `instanceof` can fail. */
class KeptRecordError extends Error {
    readonly [PUBLIC_HTTP_ERROR_BRAND] = true as const;
    readonly expose = true;
    readonly statusCode = 403;

    constructor(readonly translationKey: "errors.deleteNotAllowed" | "errors.recordChangeNotAllowed") {
        super(translationKey === "errors.deleteNotAllowed" ? "These records can't be deleted" : "These records can't be changed");
        this.name = "KeptRecordError";
    }
}

function refuseDelete(): never {
    throw new KeptRecordError("errors.deleteNotAllowed");
}

function refuseChange(): never {
    throw new KeptRecordError("errors.recordChangeNotAllowed");
}

/** Throws 403 when any of the delete targets (category or model key) is a record to keep. */
export function assertDeletable(...targets: ReadonlyArray<string | undefined>): void {
    if (targets.some((target) => target !== undefined && KEPT_CATEGORIES.has(target))) refuseDelete();
}

/** Kept categories whose rows are written once (`keepRecords` with `fixed: "all"`). */
const WRITE_ONCE_CATEGORIES: ReadonlySet<string> = new Set(["userActivity", "queueJobHistory"]);

/** Throws 403 when the update target (category or model key) is a write-once record. */
export function assertChangeable(...targets: ReadonlyArray<string | undefined>): void {
    if (targets.some((target) => target !== undefined && WRITE_ONCE_CATEGORIES.has(target))) refuseChange();
}

/**
 * Fields an update may not touch: `"all"` for write-once records, else the
 * fields that tie the record to its owner. Rewriting those would make it
 * disappear just like a delete.
 */
export type FixedFields = "all" | readonly string[];

const rootOf = (path: string): string => path.split(".")[0] ?? path;

/** Paths an update document writes on an existing row, or `null` when it can blank or compute any field. */
function writtenPaths(update: unknown): string[] | null {
    if (Array.isArray(update) || !isRecord(update)) return null; // aggregation pipeline
    const paths: string[] = [];
    for (const [key, value] of Object.entries(update)) {
        if (key === "$setOnInsert") continue;
        if (key === "$unset" || key === "$rename") return null;
        if (key.startsWith("$")) paths.push(...Object.keys(isRecord(value) ? value : {}));
        else paths.push(key);
    }
    return paths;
}

function assertUpdateKeepsRecord(update: unknown, fixed: FixedFields): void {
    if (fixed === "all") refuseChange();
    const paths = writtenPaths(update);
    if (!paths || paths.some((path) => fixed.includes(rootOf(path)))) refuseChange();
}

function assertBulkOperationKeepsRecord(operation: object, fixed: FixedFields): void {
    for (const [type, spec] of Object.entries(operation)) {
        if (type === "insertOne") continue;
        if (type !== "updateOne" && type !== "updateMany") refuseDelete();
        assertUpdateKeepsRecord(isRecord(spec) ? spec.update : undefined, fixed);
    }
}

/** Mongoose plugin: the model refuses deletes, replacements and updates of `fixed`. Register before `model()`. */
export function keepRecords(schema: Schema, { fixed }: { fixed: FixedFields }): void {
    schema.pre(["deleteOne", "deleteMany", "findOneAndDelete", "findOneAndReplace", "replaceOne"], refuseDelete);
    schema.pre("deleteOne", { document: true, query: false }, refuseDelete);
    schema.pre(["updateOne", "updateMany", "findOneAndUpdate"], function () {
        assertUpdateKeepsRecord(this.getUpdate(), fixed);
    });
    schema.pre("bulkWrite", function (operations) {
        for (const operation of operations) assertBulkOperationKeepsRecord(operation, fixed);
    });
    schema.pre("save", function () {
        if (this.isNew) return;
        if (fixed === "all" ? this.isModified() : fixed.some((path) => this.isModified(path))) refuseChange();
    });
}

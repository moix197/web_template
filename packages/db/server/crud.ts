import mongoose, { type Types } from "mongoose";
import {
    findDocuments,
    findSingleDocument,
    insertDocument,
    joinDocuments,
    updateDocument,
    insertMultipleDocumentsWithTransaction,
} from "../utils/crud";
import { readProperty, transformObjectIds } from "../utils/helpers";
import { resolveQueryLimit, warnQueryTruncated } from "../utils/queryGuards";
import { checkTenantScopedWrite } from "../utils/tenantWriteGuard";
import { assertNonEmptyFilter } from "../utils/filterGuard";
import type {
    ClientSession,
    DbDocument,
    DbModel,
    DeleteResult,
    Filter,
    InsertModel,
    Models,
    PopulateSpec,
    UpdateResult,
    UpdateSpec,
} from "../utils/types";
import type { TransactionOperation, TransactionStepResult } from "../utils/crud";
import { ObjectId } from "mongodb";
import {
    buildMembershipBasedVisibilityQuery,
    buildRelatedItemVisibilityQuery,
    VisibilityContext,
    VisibilityConfig,
} from "@moix197/helpers/src/visibilitySystem";
import { asIndexable } from "@moix197/helpers/src/propertyAccess";
import { idToString, isObjectIdString } from "@moix197/helpers/src/objectId";
import type { ModelRegistry } from "@moix197/helpers/src/types/modelTypes";

/** Read filter: a filter object, or its JSON string (ObjectId-looking strings are converted). */
export type ReadFilterInput = Filter | string | null | undefined;

export type ReadModel = Pick<DbModel, "find" | "findOne">;

interface GetDataFromDbBaseProps {
    category: string;
    data: ReadFilterInput;
    populate?: PopulateSpec;
    select?: string | string[];
    skipNotFound?: boolean;
    modelKey?: string;
    visibilityConfig?: VisibilityConfig;
    categoryConfig?: unknown; // only `data.scope` is read here; handed as-is to the visibility builders
    sort?: Record<string, 1 | -1>; // MongoDB sort object: { field: 1 } for asc, { field: -1 } for desc
    limit?: number; // Maximum docs to return. Omitted, 0, or above DB_MAX_QUERY_LIMIT (default 5000) → capped at DB_MAX_QUERY_LIMIT unless `unbounded`.
    skip?: number; // Documents to skip; only applied when > 0 (0 is a valid first-page no-op).
    unbounded?: boolean; // Opt-out of the DB_MAX_QUERY_LIMIT cap for internal callers that need every row (sweeps, cascades).
}

/**
 * Registry for a visibility-filtered read: the read chain plus the models the
 * `@moix197/helpers` visibility builders query (`memberships`, `distinct`).
 * The app's `basicModels` satisfies it.
 */
export type VisibilityReadModels = Models<ReadModel> & ModelRegistry;

/**
 * Without `visibilityContext` the registry only needs the read chain; with
 * one it must also serve the visibility builders (`VisibilityReadModels`).
 */
export type GetDataFromDbProps = GetDataFromDbBaseProps &
    (
        | { models: Models<ReadModel>; visibilityContext?: undefined }
        | { models: VisibilityReadModels; visibilityContext?: VisibilityContext }
    );

/** The registry's model for `key`; throws when the registry has none. */
function requireModel<M>(models: Models<M>, key: string): M {
    const model = models[key];
    if (!model) throw new Error(`No model found for "${key}"`);
    return model;
}

/** Parses the JSON-string form of a read filter. */
function parseReadFilter(data: string): Filter {
    return JSON.parse(data);
}

async function getDataFromDb<T = DbDocument>(props: GetDataFromDbProps): Promise<T[]> {
    const {
        category,
        data,
        models,
        populate,
        select,
        modelKey,
        visibilityConfig,
        categoryConfig,
        sort = {},
        limit,
        skip,
        unbounded = false,
    } = props;
    const registry: Models<ReadModel> = models;
    let filter: Filter = {};
    if (data) {
        filter = typeof data === "string" ? parseReadFilter(data) : data;
        transformObjectIds(filter);
    }

    const visibilityQuery = props.visibilityContext
        ? await buildReadVisibilityFilter({
              category,
              models: props.models,
              visibilityContext: props.visibilityContext,
              visibilityConfig,
              categoryConfig,
          })
        : null;
    if (visibilityQuery && Object.keys(visibilityQuery).length > 0) {
        filter =
            Object.keys(filter).length > 0
                ? { $and: [filter, visibilityQuery] }
                : visibilityQuery;
    }

    const actualModelKey = modelKey || category;
    const resolved = resolveQueryLimit(limit, unbounded);

    const dataFromDb = await findDocuments<T>(
        requireModel(registry, actualModelKey),
        filter,
        sort,
        select,
        populate,
        // fetch one extra row when capped so truncation can be detected
        resolved.capped ? resolved.limit + 1 : resolved.limit,
        skip,
    );

    if (!dataFromDb) {
        throw new Error("We couldn't get the data, please try again later");
    }

    if (resolved.capped && dataFromDb.length > resolved.limit) {
        warnQueryTruncated(category, resolved.limit);
        return dataFromDb.slice(0, resolved.limit);
    }

    return dataFromDb;
}

/**
 * Visibility filter for a read (scope "related" or membership-based).
 * Fails closed: if the builder throws, the read is aborted rather than run
 * without the filter (which would widen the result set). Exported so writes
 * by id (`buildReadableItemFilter`, server-helpers) apply the same decision.
 */
export async function buildReadVisibilityFilter({
    category,
    models,
    visibilityContext,
    visibilityConfig,
    categoryConfig,
}: Pick<GetDataFromDbBaseProps, "category" | "visibilityConfig" | "categoryConfig"> & {
    models: ModelRegistry;
    visibilityContext: VisibilityContext;
}): Promise<Filter | null> {
    const isRelatedScope = readProperty(readProperty(categoryConfig, "data"), "scope") === "related";
    if (!isRelatedScope && !visibilityConfig) return null;

    try {
        return isRelatedScope
            ? await buildRelatedItemVisibilityQuery(
                  visibilityContext,
                  category,
                  categoryConfig,
                  models,
              )
            : await buildMembershipBasedVisibilityQuery(
                  visibilityContext,
                  category,
                  models,
                  visibilityConfig,
              );
    } catch (error) {
        console.error(`[db] Failed to build visibility filter for "${category}":`, error);
        throw new Error("We couldn't get the data, please try again later");
    }
}

interface UpdateItemFromDbProps {
    id: string;
    category: string;
    data: object;
    models: Models<Pick<DbModel, "updateOne" | "schema">>;
    filterValues?: Filter;
    modelKey?: string;
    customUpdateField?: UpdateSpec | null; // Optional: custom MongoDB update operators (e.g., $unset, $inc)
    session?: ClientSession | null;
}
async function updateItemFromDb({
    id,
    category,
    data,
    models,
    filterValues = {},
    modelKey,
    customUpdateField,
    session,
}: UpdateItemFromDbProps): Promise<UpdateResult> {
    const registry: Models<Pick<DbModel, "updateOne" | "schema">> = models;
    const actualModelKey = modelKey || category;
    const idString = idToString(id);
    if (!isObjectIdString(idString)) {
        throw new Error("A valid item id is required");
    }
    // filterValues may add constraints (e.g. tenantId) but never replace _id
    const filter = { ...filterValues, _id: new ObjectId(idString) };
    const model = requireModel(registry, actualModelKey);
    checkTenantScopedWrite(model, filter, "updateItemFromDb", category);
    const updatedItem = await updateDocument(
        model,
        filter,
        data,
        customUpdateField, // Pass through custom update field
        session,
    );

    if (!updatedItem) {
        throw new Error(`We couldn't update the document`);
    }

    return updatedItem;
}

interface AddItemToDbProps {
    category: string;
    data: object;
    models: Models<InsertModel>;
    populate?: PopulateSpec;
    modelKey?: string;
    session?: ClientSession | null;
}

async function addItemToDb<T extends object = DbDocument>({
    category,
    data,
    models,
    modelKey,
    session,
}: AddItemToDbProps): Promise<T> {
    const registry: Models<InsertModel> = models;
    const actualModelKey = modelKey || category;
    const insertItem = await insertDocument<T>(requireModel(registry, actualModelKey), data, undefined, session);

    if (!insertItem) {
        throw new Error("Failed to create the item.");
    }

    return insertItem;
}

interface TransactionInputBase {
    category: string;
    modelKey?: string;
}

/** One `addItemsWithTransaction` step. Update / delete need a non-empty filter (checked at runtime too). */
export type TransactionInputOperation =
    | (TransactionInputBase & { type: "insert"; data?: object })
    | (TransactionInputBase & {
          type: "update";
          filter: Filter;
          update?: object;
          /**
           * Raw update operators (e.g. `{ $set: { "meta.x": {...} }, $unset: {...} }`)
           * used instead of `$set` of the flattened `update`: sets a whole nested
           * object even where the stored parent is null.
           */
          rawUpdate?: Record<string, unknown>;
      })
    | (TransactionInputBase & {
          type: "delete";
          filter: Filter;
          /** remove at most one document (deleteOne) */
          single?: boolean;
      });

/** Update / delete steps must carry a non-empty plain-object filter (no whole-collection writes). */
function assertTransactionOperationFilter(operation: TransactionInputOperation): void {
    if (operation.type !== "update" && operation.type !== "delete") return;
    assertNonEmptyFilter(
        operation.filter,
        `addItemsWithTransaction ${operation.type} ("${operation.category}")`,
    );
}

/** `requireModel` for a transaction step, reported like any other failed step. */
function requireTransactionModel(models: Models, key: string): DbModel {
    const model = models[key];
    if (!model) throw new Error(`Transaction failed: No model found for "${key}"`);
    return model;
}

interface AddItemsWithTransactionProps {
    operations: TransactionInputOperation[];
    models: Models;
    session?: ClientSession | null;
}

async function addItemsWithTransaction({
    operations,
    models,
    session,
}: AddItemsWithTransactionProps): Promise<TransactionStepResult[]> {
    // Validate every step before any of them runs, so a bad one can't leave a partial write.
    operations.forEach(assertTransactionOperationFilter);
    // Prepare operations for the transaction function
    const preparedOperations = operations.map((operation): TransactionOperation => {
        const actualModelKey = operation.modelKey || operation.category;
        const { type } = operation;

        if (type === "insert") {
            return {
                type: "insert",
                category: operation.category,
                model: requireTransactionModel(models, actualModelKey),
                data: operation.data,
            };
        } else if (type === "update") {
            const collection = requireTransactionModel(models, actualModelKey);
            checkTenantScopedWrite(collection, operation.filter, "addItemsWithTransaction.update", operation.category);
            return {
                type: "update",
                category: operation.category,
                collection,
                filter: operation.filter,
                update: operation.update,
                rawUpdate: operation.rawUpdate,
            };
        } else if (type === "delete") {
            const collection = requireTransactionModel(models, actualModelKey);
            checkTenantScopedWrite(collection, operation.filter, "addItemsWithTransaction.delete", operation.category);
            return {
                type: "delete",
                category: operation.category,
                collection,
                filter: operation.filter,
                single: operation.single === true,
            };
        }

        throw new Error(`Unknown operation type: ${type}`);
    });

    const result =
        await insertMultipleDocumentsWithTransaction(preparedOperations, session);

    if (!result.err) {
        return result.results;
    }

    throw new Error(
        `Transaction failed: ${result.error?.message || "Unknown error"}`,
    );
}

interface FindOneAndUpdateInDbProps {
    category: string;
    filter: Filter;
    update: object;
    models: Models<Pick<DbModel, "findOneAndUpdate" | "schema">>;
    modelKey?: string;
}

/** `$set` on the first match; resolves to the document as it was BEFORE the update (or null). */
async function findOneAndUpdateInDb<T = DbDocument>({
    category,
    filter,
    update,
    models,
    modelKey,
}: FindOneAndUpdateInDbProps): Promise<T | null> {
    const actualModelKey = modelKey || category;
    assertNonEmptyFilter(filter, `findOneAndUpdateInDb("${category}")`);
    transformObjectIds(filter);
    const model = requireModel(models, actualModelKey);
    checkTenantScopedWrite(model, filter, "findOneAndUpdateInDb", category);
    return model.findOneAndUpdate<T>(
        filter,
        { $set: update },
        { returnDocument: "before", runValidators: true },
    );
}

interface IncrementItemFieldInDbProps {
    category: string;
    filter: Record<string, unknown>;
    field: string;
    amount?: number;
    models: Models<Pick<DbModel, "findOneAndUpdate" | "schema">>;
    modelKey?: string;
}

// Plain dotted identifier path; no operators ($), no empty segments.
const INCREMENT_FIELD_PATH = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)*$/;
const PROTECTED_INCREMENT_FIELDS = new Set(["_id", "tenantId"]);

function assertValidIncrement(field: string, amount: number, filter: Record<string, unknown>): void {
    if (typeof field !== "string" || !INCREMENT_FIELD_PATH.test(field)) {
        throw new Error("incrementItemFieldInDb: field must be a plain field path");
    }
    const [rootField = field] = field.split(".");
    if (PROTECTED_INCREMENT_FIELDS.has(rootField)) {
        throw new Error(`incrementItemFieldInDb: refusing to increment "${field}"`);
    }
    if (!Number.isSafeInteger(amount)) {
        throw new Error("incrementItemFieldInDb: amount must be a finite integer");
    }
    assertNonEmptyFilter(filter, "incrementItemFieldInDb");
}

/** Copy of plain objects / arrays (ObjectId, Date, ... kept by reference) so callers' filters aren't mutated. */
function clonePlainFilter(filter: Filter): Filter {
    if (Object.getPrototypeOf(filter) !== Object.prototype) return filter;
    return Object.fromEntries(Object.entries(filter).map(([key, inner]) => [key, clonePlainValue(inner)]));
}

function clonePlainValue(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(clonePlainValue);
    return value !== null && typeof value === "object" ? clonePlainFilter(asIndexable(value)) : value;
}

/**
 * One atomic `$inc` of `field` on the first document matching `filter`.
 * Put the cap in the filter (e.g. `{ _id, attempts: { $lt: max } }`) to get
 * a counter concurrent callers can't push past it. Returns the updated
 * document, or null when nothing matched (missing, or already at the cap).
 * `field` must be a plain path (not `_id` / `tenantId`), `amount` an
 * integer and `filter` non-empty; the caller's filter is not mutated.
 */
async function incrementItemFieldInDb<T = DbDocument>({
    category,
    filter,
    field,
    amount = 1,
    models,
    modelKey,
}: IncrementItemFieldInDbProps): Promise<T | null> {
    assertValidIncrement(field, amount, filter);
    const actualModelKey = modelKey || category;
    const query = clonePlainFilter(filter);
    transformObjectIds(query);
    const model = requireModel(models, actualModelKey);
    checkTenantScopedWrite(model, query, "incrementItemFieldInDb", category);
    return model.findOneAndUpdate<T>(
        query,
        { $inc: { [field]: amount } },
        { returnDocument: "after" },
    );
}

interface UpdateManyInDbProps {
    category: string;
    filter: Record<string, unknown>;
    update: Record<string, unknown>;
    models: Models<Pick<DbModel, "updateMany" | "schema">>;
    modelKey?: string;
    session?: ClientSession;
}

/** `$set` on every document matching `filter`; same tenant write guard as the single-document helpers. */
async function updateManyInDb({
    category,
    filter,
    update,
    models,
    modelKey,
    session,
}: UpdateManyInDbProps): Promise<UpdateResult> {
    const actualModelKey = modelKey || category;
    const registry: Models<Pick<DbModel, "updateMany" | "schema">> | null | undefined = models;
    const model: Pick<DbModel, "updateMany" | "schema"> | undefined = registry?.[actualModelKey];
    if (!model) throw new Error(`No model found for "${category}"`);
    assertNonEmptyFilter(filter, `updateManyInDb("${category}")`);
    checkTenantScopedWrite(model, filter, "updateManyInDb", category);
    return model.updateMany(
        filter,
        { $set: update },
        session ? { session, runValidators: true } : { runValidators: true },
    );
}

/**
 * Single-document lookup: only `findOne` is called on the model. `models` may
 * be unset (auth's lookup before `setAuthConfig` wires a registry): the
 * lookup then throws the TypeError of reading a key of `undefined`.
 */
export interface CheckIfItemExistsOnDbProps {
    category: string;
    data: ReadFilterInput;
    models: Models<Pick<DbModel, "findOne">> | undefined;
    populate?: PopulateSpec;
    skipNotFound?: boolean;
    modelKey?: string;
    session?: ClientSession | null;
}

async function checkIfItemExistsOnDb<T = DbDocument>({
    category,
    data,
    models,
    populate,
    skipNotFound = false,
    modelKey,
    session,
}: CheckIfItemExistsOnDbProps): Promise<T | null> {
    let filter: Filter = {};
    if (data) {
        filter = typeof data === "string" ? parseReadFilter(data) : data;
        transformObjectIds(filter);
    }

    const actualModelKey = modelKey || category;
    if (!models) {
        throw new TypeError(`Cannot read properties of undefined (reading '${actualModelKey}')`);
    }
    const dataFromDb = await findSingleDocument<T>(
        requireModel(models, actualModelKey),
        filter,
        {},
        populate,
        session,
    );

    if (!dataFromDb && !skipNotFound) {
        throw new Error(
            `The item doesn't exists, please contact a system admin`,
        );
    }

    return dataFromDb;
}

interface DeleteItemFromDbProps {
    id: string;
    category: string;
    models: Models<Pick<DbModel, "deleteOne" | "schema">>;
    modelKey?: string;
    /** Optional extra constraints (e.g. tenantId); never replaces _id. */
    filterValues?: Filter;
}

async function deleteItemFromDb({
    id,
    category,
    models,
    modelKey,
    filterValues = {},
}: DeleteItemFromDbProps): Promise<DeleteResult> {
    const actualModelKey = modelKey || category;
    const filter = { ...filterValues, _id: new ObjectId(id) };
    const model = requireModel(models, actualModelKey);
    checkTenantScopedWrite(model, filter, "deleteItemFromDb", category);
    const result = await model.deleteOne(filter);

    if (!result || result.deletedCount === 0) {
        throw new Error(`We couldn't delete the ${category} item`);
    }

    return result;
}

/** One tenant the user belongs to, as projected by `getTenantsForUser`. */
export type TenantForUser = {
    _id: Types.ObjectId;
    name?: string;
    slug?: string;
    industry?: string;
    status?: string;
    language?: string;
    timezone?: string;
    role?: string;
};

async function getTenantsForUser(userId: string): Promise<TenantForUser[]> {
    const uid = mongoose.isValidObjectId(userId)
        ? new mongoose.Types.ObjectId(userId)
        : null; // we'll handle both string and ObjectId matches

    const pipeline = [
        // --- MATCH userTenants by userId in either type (string or ObjectId) ---
        {
            $match: {
                // remove this status filter while debugging if unsure:
                // status: "active",
                $expr: {
                    $or: [
                        // Case 1: field is ObjectId
                        ...(uid ? [{ $eq: ["$userId", uid] }] : []),
                        // Case 2: field is string
                        { $eq: [{ $toString: "$userId" }, userId] },
                    ],
                },
            },
        },

        // --- JOIN tenants using a pipeline so we can cast tenantId if needed ---
        {
            $lookup: {
                from: "tenants", // must be the ACTUAL collection name
                let: { tid: "$tenantId" },
                pipeline: [
                    {
                        $match: {
                            // remove this while debugging if unsure:
                            // status: "active",
                            $expr: {
                                $or: [
                                    // tenantId stored as ObjectId
                                    { $eq: ["$_id", "$$tid"] },
                                    // tenantId stored as string -> cast to ObjectId (if valid)
                                    {
                                        $and: [
                                            {
                                                $ne: [
                                                    { $type: "$$tid" },
                                                    "objectId",
                                                ],
                                            },
                                            {
                                                $eq: [
                                                    "$_id",
                                                    { $toObjectId: "$$tid" },
                                                ],
                                            },
                                        ],
                                    },
                                ],
                            },
                        },
                    },
                    // --- Explicit field allowlist — do NOT replace with a config-driven select. ---
                    // Fails closed: sensitive tenant fields (isSystem, internal slug/ids, billing)
                    // are never exposed to the client. Adding a tenant field is intentionally
                    // two-step: add it to the schema, then add it here.
                    {
                        $project: {
                            name: 1,
                            industry: 1,
                            status: 1,
                            slug: 1,
                            language: 1,
                            timezone: 1,
                            createdAt: 1,
                        },
                    },
                ],
                as: "tenant",
            },
        },
        { $unwind: "$tenant" },

        // Keep tenant fields and carry over the role from userTenants
        {
            $project: {
                _id: "$tenant._id",
                name: "$tenant.name",
                slug: "$tenant.slug",
                industry: "$tenant.industry",
                status: "$tenant.status",
                language: "$tenant.language",
                timezone: "$tenant.timezone",
                role: "$role",
            },
        },

        // Optional sorting
        // { $sort: { name: 1 } },
    ];

    // IMPORTANT: ensure the *source* collection name is correct here too
    // If your real collection is "usertenants" (Mongoose default), use that.
    return joinDocuments<TenantForUser>("usertenants", pipeline);
}
export {
    getDataFromDb,
    updateItemFromDb,
    addItemToDb,
    deleteItemFromDb,
    addItemsWithTransaction,
    checkIfItemExistsOnDb,
    getTenantsForUser,
    findOneAndUpdateInDb,
    incrementItemFieldInDb,
    updateManyInDb,
};

import mongoose, { type ClientSession } from "mongoose";
import {
    findDocuments,
    findSingleDocument,
    insertDocument,
    joinDocuments,
    updateDocument,
    insertMultipleDocumentsWithTransaction,
} from "../utils/crud";
import { transformObjectIds } from "../utils/helpers";
import { resolveQueryLimit, warnQueryTruncated } from "../utils/queryGuards";
import { checkTenantScopedWrite } from "../utils/tenantWriteGuard";
import { ObjectId } from "mongodb";
import {
    buildMembershipBasedVisibilityQuery,
    buildRelatedItemVisibilityQuery,
    VisibilityContext,
    VisibilityConfig,
} from "@moix197/helpers/src/visibilitySystem";
import { idToString, isObjectIdString } from "@moix197/helpers/src/objectId";

export interface GetDataFromDbProps {
    category: string;
    data: any;
    models: any;
    populate?: any;
    select?: any;
    skipNotFound?: boolean;
    modelKey?: string;
    visibilityContext?: VisibilityContext;
    visibilityConfig?: VisibilityConfig;
    categoryConfig?: any;
    sort?: Record<string, 1 | -1>; // MongoDB sort object: { field: 1 } for asc, { field: -1 } for desc
    limit?: number; // Maximum docs to return. Omitted, 0, or above DB_MAX_QUERY_LIMIT (default 5000) → capped at DB_MAX_QUERY_LIMIT unless `unbounded`.
    skip?: number; // Documents to skip; only applied when > 0 (0 is a valid first-page no-op).
    unbounded?: boolean; // Opt-out of the DB_MAX_QUERY_LIMIT cap for internal callers that need every row (sweeps, cascades).
}

async function getDataFromDb({
    category,
    data,
    models,
    populate,
    select,
    modelKey,
    visibilityContext,
    visibilityConfig,
    categoryConfig,
    sort = {},
    limit,
    skip,
    unbounded = false,
}: GetDataFromDbProps) {
    let filter = {};
    if (data) {
        filter = typeof data === "string" ? JSON.parse(data) : data;
        transformObjectIds(filter);
    }

    const visibilityQuery = await buildReadVisibilityFilter({
        category,
        models,
        visibilityContext,
        visibilityConfig,
        categoryConfig,
    });
    if (visibilityQuery && Object.keys(visibilityQuery).length > 0) {
        filter =
            Object.keys(filter).length > 0
                ? { $and: [filter, visibilityQuery] }
                : visibilityQuery;
    }

    const actualModelKey = modelKey || category;
    const resolved = resolveQueryLimit(limit, unbounded);

    const dataFromDb = await findDocuments(
        models[actualModelKey],
        filter,
        sort,
        select,
        populate,
        // fetch one extra row when capped so truncation can be detected
        resolved.capped ? resolved.limit! + 1 : resolved.limit,
        skip,
    );

    if (!dataFromDb) {
        throw new Error("We couldn't get the data, please try again later");
    }

    if (resolved.capped && dataFromDb.length > resolved.limit!) {
        warnQueryTruncated(category, resolved.limit!);
        return dataFromDb.slice(0, resolved.limit);
    }

    return dataFromDb;
}

/**
 * Visibility filter for a read (scope "related" or membership-based).
 * Fails closed: if the builder throws, the read is aborted rather than run
 * without the filter (which would widen the result set).
 */
async function buildReadVisibilityFilter({
    category,
    models,
    visibilityContext,
    visibilityConfig,
    categoryConfig,
}: Pick<
    GetDataFromDbProps,
    "category" | "models" | "visibilityContext" | "visibilityConfig" | "categoryConfig"
>): Promise<Record<string, any> | null> {
    if (!visibilityContext) return null;
    const isRelatedScope = categoryConfig?.data?.scope === "related";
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
    data: any;
    models: any;
    filterValues?: any | undefined;
    modelKey?: string;
    customUpdateField?: any; // Optional: custom MongoDB update operators (e.g., $unset, $inc)
    session?: any;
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
}: UpdateItemFromDbProps) {
    const actualModelKey = modelKey || category;
    const idString = idToString(id);
    if (!isObjectIdString(idString)) {
        throw new Error("A valid item id is required");
    }
    // filterValues may add constraints (e.g. tenantId) but never replace _id
    const filter = { ...filterValues, _id: new ObjectId(idString) };
    checkTenantScopedWrite(models[actualModelKey], filter, "updateItemFromDb", category);
    const updatedItem = await updateDocument(
        models[actualModelKey],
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
    data: any;
    models: any;
    populate?: any;
    modelKey?: string;
    session?: any;
}
async function addItemToDb({
    category,
    data,
    models,
    modelKey,
    session,
}: AddItemToDbProps) {
    const actualModelKey = modelKey || category;
    const insertItem = await insertDocument(models[actualModelKey], data, undefined, session);

    if (!insertItem) {
        throw new Error("Failed to create the item.");
    }

    return insertItem;
}

interface AddItemsWithTransactionProps {
    operations: Array<{
        type: "insert" | "update" | "delete";
        category: string;
        data?: any;
        filter?: any;
        update?: any;
        modelKey?: string;
        /** delete only: remove at most one document (deleteOne) */
        single?: boolean;
    }>;
    models: any;
    session?: any;
}

async function addItemsWithTransaction({
    operations,
    models,
    session,
}: AddItemsWithTransactionProps) {
    // Prepare operations for the transaction function
    const preparedOperations = operations.map((operation) => {
        const actualModelKey = operation.modelKey || operation.category;

        if (operation.type === "insert") {
            return {
                type: "insert",
                category: operation.category,
                model: models[actualModelKey],
                data: operation.data,
            };
        } else if (operation.type === "update") {
            checkTenantScopedWrite(models[actualModelKey], operation.filter, "addItemsWithTransaction.update", operation.category);
            return {
                type: "update",
                category: operation.category,
                collection: models[actualModelKey],
                filter: operation.filter,
                update: operation.update,
            };
        } else if (operation.type === "delete") {
            checkTenantScopedWrite(models[actualModelKey], operation.filter, "addItemsWithTransaction.delete", operation.category);
            return {
                type: "delete",
                category: operation.category,
                collection: models[actualModelKey],
                filter: operation.filter,
                single: operation.single === true,
            };
        }

        throw new Error(`Unknown operation type: ${operation.type}`);
    });

    const result =
        await insertMultipleDocumentsWithTransaction(preparedOperations, session);

    if (!result.err) {
        return (result as { err: false; results: any[] }).results;
    }

    throw new Error(
        `Transaction failed: ${result.error?.message || "Unknown error"}`,
    );
}

interface FindOneAndUpdateInDbProps {
    category: string;
    filter: any;
    update: any;
    models: any;
    modelKey?: string;
}

async function findOneAndUpdateInDb({
    category,
    filter,
    update,
    models,
    modelKey,
}: FindOneAndUpdateInDbProps) {
    const actualModelKey = modelKey || category;
    transformObjectIds(filter);
    checkTenantScopedWrite(models[actualModelKey], filter, "findOneAndUpdateInDb", category);
    return models[actualModelKey].findOneAndUpdate(
        filter,
        { $set: update },
        { new: false, runValidators: true },
    );
}

interface IncrementItemFieldInDbProps {
    category: string;
    filter: Record<string, unknown>;
    field: string;
    amount?: number;
    models: any;
    modelKey?: string;
}

// Plain dotted identifier path; no operators ($), no empty segments.
const INCREMENT_FIELD_PATH = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)*$/;
const PROTECTED_INCREMENT_FIELDS = new Set(["_id", "tenantId"]);

function assertValidIncrement(field: string, amount: number, filter: Record<string, unknown>): void {
    if (typeof field !== "string" || !INCREMENT_FIELD_PATH.test(field)) {
        throw new Error("incrementItemFieldInDb: field must be a plain field path");
    }
    if (PROTECTED_INCREMENT_FIELDS.has(field.split(".")[0])) {
        throw new Error(`incrementItemFieldInDb: refusing to increment "${field}"`);
    }
    if (!Number.isSafeInteger(amount)) {
        throw new Error("incrementItemFieldInDb: amount must be a finite integer");
    }
    if (!filter || typeof filter !== "object" || Object.keys(filter).length === 0) {
        throw new Error("incrementItemFieldInDb: a non-empty filter is required");
    }
}

/** Copy of plain objects / arrays (ObjectId, Date, ... kept by reference) so callers' filters aren't mutated. */
function clonePlainFilter<T>(value: T): T {
    if (Array.isArray(value)) return value.map(clonePlainFilter) as T;
    if (value === null || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return value;
    const entries = Object.entries(value).map(([key, inner]) => [key, clonePlainFilter(inner)]);
    return Object.fromEntries(entries) as T;
}

/**
 * One atomic `$inc` of `field` on the first document matching `filter`.
 * Put the cap in the filter (e.g. `{ _id, attempts: { $lt: max } }`) to get
 * a counter concurrent callers can't push past it. Returns the updated
 * document, or null when nothing matched (missing, or already at the cap).
 * `field` must be a plain path (not `_id` / `tenantId`), `amount` an
 * integer and `filter` non-empty; the caller's filter is not mutated.
 */
async function incrementItemFieldInDb({
    category,
    filter,
    field,
    amount = 1,
    models,
    modelKey,
}: IncrementItemFieldInDbProps) {
    assertValidIncrement(field, amount, filter);
    const actualModelKey = modelKey || category;
    const query = clonePlainFilter(filter);
    transformObjectIds(query);
    checkTenantScopedWrite(models[actualModelKey], query, "incrementItemFieldInDb", category);
    return models[actualModelKey].findOneAndUpdate(
        query,
        { $inc: { [field]: amount } },
        { new: true },
    );
}

interface UpdateManyModel {
    updateMany: (
        filter: Record<string, unknown>,
        update: Record<string, unknown>,
        options: { session?: ClientSession; runValidators: boolean },
    ) => Promise<unknown>;
}

interface UpdateManyInDbProps {
    category: string;
    filter: Record<string, unknown>;
    update: Record<string, unknown>;
    models: Record<string, unknown>;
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
}: UpdateManyInDbProps) {
    const actualModelKey = modelKey || category;
    const model = models?.[actualModelKey] as UpdateManyModel | undefined;
    if (!model) throw new Error(`No model found for "${category}"`);
    if (!filter || Object.keys(filter).length === 0) {
        throw new Error(`updateManyInDb("${category}") requires a non-empty filter`);
    }
    checkTenantScopedWrite(model, filter, "updateManyInDb", category);
    return model.updateMany(
        filter,
        { $set: update },
        session ? { session, runValidators: true } : { runValidators: true },
    );
}

async function checkIfItemExistsOnDb({
    category,
    data,
    models,
    populate,
    skipNotFound = false,
    modelKey,
    session,
}: GetDataFromDbProps & { session?: any }) {
    let filter = {};
    if (data) {
        filter = typeof data === "string" ? JSON.parse(data) : data;
        transformObjectIds(filter);
    }

    const actualModelKey = modelKey || category;
    const dataFromDb = await findSingleDocument(
        models[actualModelKey],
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
    models: any;
    modelKey?: string;
    /** Optional extra constraints (e.g. tenantId); never replaces _id. */
    filterValues?: Record<string, any>;
}

async function deleteItemFromDb({
    id,
    category,
    models,
    modelKey,
    filterValues = {},
}: DeleteItemFromDbProps) {
    const actualModelKey = modelKey || category;
    const filter = { ...filterValues, _id: new ObjectId(id) };
    checkTenantScopedWrite(models[actualModelKey], filter, "deleteItemFromDb", category);
    const result = await models[actualModelKey].deleteOne(filter);

    if (!result || result.deletedCount === 0) {
        throw new Error(`We couldn't delete the ${category} item`);
    }

    return result;
}

async function getTenantsForUser(userId: string) {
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
    return joinDocuments("usertenants", pipeline);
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

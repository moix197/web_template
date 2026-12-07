import mongoose from "mongoose";
import {
    findDocuments,
    findSingleDocument,
    insertDocument,
    joinDocuments,
    updateDocument,
    insertMultipleDocumentsWithTransaction,
} from "../utils/crud";
import { transformObjectIds } from "../utils/helpers";
import { ObjectId } from "mongodb";
import {
    buildVisibilityQuery,
    buildMembershipBasedVisibilityQuery,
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
    limit?: number; // Maximum docs to return; only applied when > 0 (omit or 0 = no limit). Note: Mongo's native .limit(0) means "no limit", so 0 is treated as a no-op here for safety.
    skip?: number; // Documents to skip; only applied when > 0 (0 is a valid first-page no-op).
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
}: GetDataFromDbProps) {
    let filter = {};
    if (data) {
        filter = typeof data === "string" ? JSON.parse(data) : data;
        transformObjectIds(filter);
    }

    const dataScope = categoryConfig?.data?.scope;

    // Handle scope: "related" - inherit access from parent items
    if (dataScope === "related" && visibilityContext) {
        try {
            const { buildRelatedItemVisibilityQuery } =
                await import("@moix197/helpers/src/visibilitySystem");

            const relatedVisibilityQuery =
                await buildRelatedItemVisibilityQuery(
                    visibilityContext,
                    category,
                    categoryConfig,
                    models,
                );

            if (Object.keys(relatedVisibilityQuery).length > 0) {
                filter =
                    Object.keys(filter).length > 0
                        ? { $and: [filter, relatedVisibilityQuery] }
                        : relatedVisibilityQuery;
            }
        } catch (error) {
            console.error("Failed to apply related item visibility:", error);
        }
    }
    // Apply standard visibility filtering if context and config are provided
    else if (visibilityContext && visibilityConfig) {
        try {
            // Use membership-based visibility query for better performance
            const visibilityQuery = await buildMembershipBasedVisibilityQuery(
                visibilityContext,
                category,
                models,
                visibilityConfig,
            );

            // Merge visibility query with existing filter
            if (Object.keys(visibilityQuery).length > 0) {
                if (Object.keys(filter).length > 0) {
                    filter = { $and: [filter, visibilityQuery] };
                } else {
                    filter = visibilityQuery;
                }
            }
        } catch (error) {
            console.error(
                "Failed to apply membership-based visibility:",
                error,
            );
            // Fallback to basic visibility query
            const visibilityQuery = buildVisibilityQuery(
                visibilityConfig,
                visibilityContext,
                category,
            );
            if (Object.keys(visibilityQuery).length > 0) {
                if (Object.keys(filter).length > 0) {
                    filter = { $and: [filter, visibilityQuery] };
                } else {
                    filter = visibilityQuery;
                }
            }
        }
    }

    const actualModelKey = modelKey || category;

    const dataFromDb = await findDocuments(
        models[actualModelKey],
        filter,
        sort,
        select,
        populate,
        limit,
        skip,
    );

    if (!dataFromDb) {
        throw new Error("We couldn't get the data, please try again later");
    }

    return dataFromDb;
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
    const updatedItem = await updateDocument(
        models[actualModelKey],
        { ...filterValues, _id: new ObjectId(idString) },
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
            return {
                type: "update",
                category: operation.category,
                collection: models[actualModelKey],
                filter: operation.filter,
                update: operation.update,
            };
        } else if (operation.type === "delete") {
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
    return models[actualModelKey].findOneAndUpdate(
        filter,
        { $set: update },
        { new: false, runValidators: true },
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
}

async function deleteItemFromDb({
    id,
    category,
    models,
    modelKey,
}: DeleteItemFromDbProps) {
    const actualModelKey = modelKey || category;
    const result = await models[actualModelKey].deleteOne({
        _id: new ObjectId(id),
    });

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
};

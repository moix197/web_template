import mongoose from "mongoose";
import {
    findDocuments,
    findSingleDocument,
    insertDocument,
    joinDocuments,
    updateDocument,
} from "../utils/crud";
import { transformObjectIds } from "../utils/helpers";
import { ObjectId } from "mongodb";

interface GetDataFromDbProps {
    category: string;
    data: any;
    models: any;
    populate?: any;
    select?: any;
    skipNotFound?: boolean;
}

async function getDataFromDb({
    category,
    data,
    models,
    populate,
    select,
}: GetDataFromDbProps) {
    let filter = {};
    if (data) {
        filter = typeof data === "string" ? JSON.parse(data) : data;
        transformObjectIds(filter);
    }

    const dataFromDb = await findDocuments(
        models[category],
        {
            ...filter,
        },
        {},
        select,
        populate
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
}
async function updateItemFromDb({
    id,
    category,
    data,
    models,
    filterValues = {},
}: UpdateItemFromDbProps) {
    const updatedItem = await updateDocument(
        models[category],
        { _id: new ObjectId(id), ...filterValues },
        data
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
}
async function addItemToDb({ category, data, models }: AddItemToDbProps) {
    const insertItem = await insertDocument(models[category], data);

    if (!insertItem) {
        throw new Error("Failed to create the item.");
    }

    return insertItem;
}

async function checkIfItemExistsOnDb({
    category,
    data,
    models,
    populate,
    skipNotFound = false,
}: GetDataFromDbProps) {
    let filter = {};
    if (data) {
        filter = typeof data === "string" ? JSON.parse(data) : data;
        transformObjectIds(filter);
    }

    const dataFromDb = await findSingleDocument(
        models[category],
        filter,
        {},
        populate
    );

    if (!dataFromDb && !skipNotFound) {
        throw new Error(
            "The item doesn't exists in the DB, please contact a system admin"
        );
    }

    return dataFromDb;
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
                    {
                        $project: {
                            name: 1,
                            industry: 1,
                            status: 1,
                            slug: 1,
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
    checkIfItemExistsOnDb,
    getTenantsForUser,
};

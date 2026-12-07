// Existing imports and connectToDatabase function...

import type { ClientSession } from "mongoose";
import { connectToDatabase } from "./connection";
import { flattenUpdateObject } from "@moix197/helpers";
import { isObjectIdString } from "@moix197/helpers/src/objectId";

const MAX_BULK_UPDATE_IDS = 1000;

async function insertDocument(
    model: any,
    values: any,
    errorMessage = "We couldn't create the new entry on the DB, please try again later",
    session?: any
) {
    await connectToDatabase();
    const newDocument = new model(values);
    const result = await newDocument.save(session ? { session } : undefined);

    if (!result) {
        throw new Error(errorMessage);
    }
    return result.toObject({
        getters: true,
        virtuals: true,
        versionKey: false,
    });
}

//create a function that queries the database for documents with the same value I provide, if it does not exists it creates a new document
async function findOrCreateDocument(model: any, query: any, values: any) {
    await connectToDatabase();
    const findResult = await model?.findOne(query);
    //now if document does not get a value, it means it does not exist, so we create a new document
    if (!findResult) {
        const newDocument = await new model(values);
        try {
            const insertedNewDocument = await newDocument.save();
            return insertedNewDocument;
        } catch (error) {
            console.log("error", error);
            return error;
        }
    }

    return findResult;
}

async function findSingleDocument(
    model: any,
    query = {},
    sort = {},
    populate?: any,
    session?: any
) {
    await connectToDatabase();

    let q = model.findOne(query);
    if (sort && Object.keys(sort).length) q = q.sort(sort);
    if (populate) q = q.populate(populate);
    if (session) q = q.session(session);

    // ← plain JSON-ish object, no Mongoose internals
    const doc = await q.lean();
    return doc; // or null
}

async function findDocuments(
    model: any,
    query = {},
    sort = {},
    select?: string | string[],
    populate?: any,
    limit?: number,
    skip?: number
) {
    await connectToDatabase();
    let q = model.find(query);
    if (sort && Object.keys(sort).length) q = q.sort(sort);
    if (select) q = q.select(Array.isArray(select) ? select.join(" ") : select);
    if (populate) q = q.populate(populate);
    if (skip !== undefined && skip > 0) q = q.skip(skip);
    if (limit !== undefined && limit > 0) q = q.limit(limit);

    return await q.lean(); // return plain objects
}

async function updateDocument(
    model: any, // Mongoose model instead of collection name
    filter: any, // Query filter for the update
    update: any, // Fields to be updated
    customUpdateField = null, // Optionally, custom update fields
    session: ClientSession | null = null // Optional session for transactions
) {
    try {
        let updateField;

        // If customUpdateField is provided, use it instead of $set
        if (customUpdateField) {
            updateField = customUpdateField;
        } else {
            // Flatten nested update objects to use MongoDB dot notation
            // This prevents overwriting entire nested objects and allows partial updates
            // Example: { event: { location: { name: "value" } } } becomes { "event.location.name": "value" }
            const flattenedUpdate = flattenUpdateObject(update);
            updateField = { $set: flattenedUpdate };
        }

        // Use Mongoose model to update
        const result = await model.updateOne(filter, updateField, {
            session,
            runValidators: true,
        });

        return result;
    } catch (error) {
        console.error("Error updating document:", error);
        throw error;
    }
}

async function insertMultipleDocuments(
    collectionName: any,
    givenItemsAry: any
) {
    const { db } = (await connectToDatabase()) as any;
    const collection = db.collection(collectionName);

    const result = await collection.insertMany(givenItemsAry);
    return result;
}

async function joinDocuments(collectionName: any, pipeline: any) {
    const { db } = (await connectToDatabase()) as any;
    const collection = db?.collection(collectionName);
    const documents = await collection.aggregate(pipeline).toArray();
    return documents;
}

async function updateDocumentWithTransaction(values: any) {
    const { client, db } = (await connectToDatabase()) as any;
    const session = client.startSession();
    try {
        session.startTransaction({
            readConcern: { level: "snapshot" },
            writeConcern: { w: "majority" },
        });

        let resultAry = [];
        for (const item of values) {
            let result = await updateDocument(
                item.collection,
                item.filter,
                item.update,
                null,
                session
            );

            if (!result || result.modifiedCount == 0) {
                throw new Error("We couldn't update the fields");
            }
            resultAry.push(result);
        }

        await session.commitTransaction();
        session.endSession();
        return {
            err: false,
        };
    } catch (error) {
        await session.abortTransaction();
        session.endSession();

        return {
            err: true,
            error: error,
        };
    }
}

type TransactionResult =
	| { err: false; results: any[] }
	| { err: true; error: Error };

async function insertMultipleDocumentsWithTransaction(
	operations: any[],
	externalSession?: any
): Promise<TransactionResult> {
    const ownsSession = !externalSession;
    const { client } = (await connectToDatabase()) as any;
    const session = externalSession ?? client.startSession();

    try {
        if (ownsSession) {
            session.startTransaction({
                readConcern: { level: "snapshot" },
                writeConcern: { w: "majority" },
            });
        }

        let results = [];
        for (const operation of operations) {
            let result;

            if (operation.type === "insert") {
                // Create new document
                const newDocument = new operation.model(operation.data);
                result = await newDocument.save({ session });
                if (!result) {
                    throw new Error(
                        `Failed to insert document in ${operation.category}`
                    );
                }
                // Store result with operation info for reference
                results.push({
                    category: operation.category,
                    id: result._id,
                    data: result.toObject({
                        getters: true,
                        virtuals: true,
                        versionKey: false,
                    }),
                });
            } else if (operation.type === "update") {
                // Update existing document
                result = await updateDocument(
                    operation.collection,
                    operation.filter,
                    operation.update,
                    null,
                    session
                );
                if (!result || result.modifiedCount === 0) {
                    throw new Error(
                        `Failed to update document in ${operation.category}`
                    );
                }
                results.push({
                    category: operation.category,
                    modifiedCount: result.modifiedCount,
                });
            } else if (operation.type === "delete") {
                // Delete matching documents (single → at most one)
                const deleteFn = operation.single ? "deleteOne" : "deleteMany";
                result = await operation.collection[deleteFn](
                    operation.filter
                ).session(session);

                if (!result) {
                    throw new Error(
                        `Failed to delete documents in ${operation.category}`
                    );
                }

                results.push({
                    category: operation.category,
                    deletedCount: result.deletedCount,
                });
            }
        }

        if (ownsSession) {
            await session.commitTransaction();
            session.endSession();
        }
        return {
            err: false,
            results,
        };
    } catch (error) {
        if (ownsSession) {
            await session.abortTransaction();
            session.endSession();
        }
        return {
            err: true,
            error: error as Error,
        };
    }
}

/**
 * Update multiple documents at once
 * @param model - Mongoose model
 * @param ids - Array of document IDs to update (24-hex strings, max 1000)
 * @param update - Fields to be updated (will be flattened and applied to all documents)
 * @param tenantId - Only documents of this tenant are updated
 * @returns Result with number of modified documents
 */
async function bulkUpdateDocuments(
    model: any,
    ids: string[],
    update: any,
    tenantId: string
) {
    if (
        !Array.isArray(ids) ||
        ids.length === 0 ||
        ids.length > MAX_BULK_UPDATE_IDS ||
        !ids.every(isObjectIdString)
    ) {
        throw new Error("'ids' must be 1-1000 valid item ids");
    }
    if (!isObjectIdString(tenantId)) {
        throw new Error("A tenant is required for this operation");
    }
    try {
        await connectToDatabase();

        // Flatten nested update objects to use MongoDB dot notation
        const flattenedUpdate = flattenUpdateObject(update);
        const updateField = { $set: flattenedUpdate };

        // Use updateMany with $in operator to update all matching IDs
        const result = await model.updateMany(
            { _id: { $in: ids }, tenantId },
            updateField,
            { runValidators: true }
        );

        return result;
    } catch (error) {
        console.error("Error bulk updating documents:", error);
        throw error;
    }
}

async function deleteDocument(collectionName: any, filter: any) {
    try {
        const { db, client } = (await connectToDatabase()) as any;
        const collection = db.collection(collectionName);
        const result = await collection.deleteOne(filter);
        await client.close();
        return result;
    } catch (error) {
        return {
            err: true,
            error: error,
        };
    }
}

export {
    insertDocument,
    insertMultipleDocuments,
    findDocuments,
    findSingleDocument,
    joinDocuments,
    updateDocument,
    bulkUpdateDocuments,
    deleteDocument,
    updateDocumentWithTransaction,
    insertMultipleDocumentsWithTransaction,
    findOrCreateDocument,
};

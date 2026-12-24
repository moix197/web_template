// Existing imports and connectToDatabase function...

import { abortTransaction } from "./abortTransaction";
import type { mongo } from "mongoose";
import { connectToDatabase } from "./connection";
import type {
    ClientSession,
    DbDocument,
    DbHydratedDocument,
    DbModel,
    DeleteResult,
    Filter,
    InsertModel,
    PopulateSpec,
    SortSpec,
    UpdateResult,
    UpdateSpec,
} from "./types";
import { flattenUpdateObject } from "@moix197/helpers";
import { assertNonEmptyFilter } from "./filterGuard";
import { isDuplicateKeyError } from "./mongoErrors";
import { isObjectIdString } from "@moix197/helpers/src/objectId";

const MAX_BULK_UPDATE_IDS = 1000;

async function insertDocument<T extends object = DbDocument>(
    model: InsertModel,
    values: object,
    errorMessage = "We couldn't create the new entry on the DB, please try again later",
    session?: ClientSession | null
): Promise<T> {
    await connectToDatabase();
    const newDocument = new model(values);
    const result = await newDocument.save(session ? { session } : undefined);

    if (!result) {
        throw new Error(errorMessage);
    }
    return result.toObject<T>({
        getters: true,
        virtuals: true,
        versionKey: false,
    });
}

/**
 * Returns the existing (hydrated) document matching `query`, or saves and
 * returns a new one built from `values`. A failed save is rethrown.
 */
async function findOrCreateDocument(
    model: InsertModel & Pick<DbModel, "findOne">,
    query: Filter,
    values: object
): Promise<DbHydratedDocument> {
    await connectToDatabase();
    const existing = await model.findOne(query);
    if (isHydratedDocument(existing)) return existing;

    const saved = await saveOrFindRaceWinner(model, query, values);
    if (!saved) {
        throw new Error("We couldn't create the new entry on the DB, please try again later");
    }
    return saved;
}

/**
 * Two concurrent first calls (e.g. uploads to a new folder) both miss the
 * lookup and race on the unique index: the loser gets E11000 and returns the
 * winner's document instead. Rethrows when the re-read finds nothing.
 */
async function saveOrFindRaceWinner(
    model: InsertModel & Pick<DbModel, "findOne">,
    query: Filter,
    values: object
): Promise<DbHydratedDocument | null | undefined> {
    try {
        return await new model(values).save();
    } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        const winner = await model.findOne(query);
        if (isHydratedDocument(winner)) return winner;
        throw error;
    }
}

function isHydratedDocument(value: unknown): value is DbHydratedDocument {
    return value !== null && typeof value === "object" && typeof Reflect.get(value, "save") === "function";
}

async function findSingleDocument<T = DbDocument>(
    model: Pick<DbModel, "findOne">,
    query: Filter = {},
    sort: SortSpec = {},
    populate?: PopulateSpec,
    session?: ClientSession | null
): Promise<T | null> {
    await connectToDatabase();

    let q = model.findOne(query);
    if (sort && Object.keys(sort).length) q = q.sort(sort);
    if (populate) q = q.populate(populate);
    if (session) q = q.session(session);

    // ← plain JSON-ish object, no Mongoose internals
    const doc = await q.lean<T>();
    return doc; // or null
}

async function findDocuments<T = DbDocument>(
    model: Pick<DbModel, "find">,
    query: Filter = {},
    sort: SortSpec = {},
    select?: string | string[],
    populate?: PopulateSpec,
    limit?: number,
    skip?: number
): Promise<T[]> {
    await connectToDatabase();
    let q = model.find(query);
    if (sort && Object.keys(sort).length) q = q.sort(sort);
    if (select) q = q.select(Array.isArray(select) ? select.join(" ") : select);
    if (populate) q = q.populate(populate);
    if (skip !== undefined && skip > 0) q = q.skip(skip);
    if (limit !== undefined && limit > 0) q = q.limit(limit);

    return await q.lean<T[]>(); // return plain objects
}

async function updateDocument(
    model: Pick<DbModel, "updateOne">,
    filter: Filter, // Query filter for the update (non-empty)
    update: object | undefined, // Fields to be updated
    customUpdateField: UpdateSpec | null = null, // Optionally, custom update fields
    session: ClientSession | null = null // Optional session for transactions
): Promise<UpdateResult> {
    assertNonEmptyFilter(filter, "updateDocument");
    try {
        let updateField: UpdateSpec;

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

/** The native driver db; connectToDatabase() only resolves once the handle is set. */
async function getNativeDb(): Promise<mongo.Db> {
    const { db } = await connectToDatabase();
    if (!db) throw new Error("Connected to MongoDB without a native db handle");
    return db;
}

async function insertMultipleDocuments(
    collectionName: string,
    givenItemsAry: mongo.OptionalId<mongo.Document>[]
) {
    const db = await getNativeDb();
    const collection = db.collection(collectionName);

    const result = await collection.insertMany(givenItemsAry);
    return result;
}

async function joinDocuments<T extends mongo.Document = mongo.Document>(
    collectionName: string,
    pipeline: mongo.Document[]
): Promise<T[]> {
    const db = await getNativeDb();
    const collection = db.collection(collectionName);
    const documents = await collection.aggregate<T>(pipeline).toArray();
    return documents;
}

interface TransactionUpdate {
    collection: Pick<DbModel, "updateOne">;
    filter: Filter;
    update: object;
}

async function updateDocumentWithTransaction(values: TransactionUpdate[]) {
    const { client } = await connectToDatabase();
    const session = client.startSession();
    try {
        session.startTransaction({
            readConcern: { level: "snapshot" },
            writeConcern: { w: "majority" },
        });

        let resultAry: UpdateResult[] = [];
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
        await abortTransaction(session);
        session.endSession();

        return {
            err: true,
            error: error,
        };
    }
}

/** One step of `insertMultipleDocumentsWithTransaction` (built by `addItemsWithTransaction`). */
type TransactionOperation =
    | { type: "insert"; category: string; model: InsertModel; data: object | undefined }
    | {
          type: "update";
          category: string;
          collection: Pick<DbModel, "updateOne">;
          filter: Filter;
          update: object | undefined;
          /** Raw update operators used instead of `$set` of the flattened `update`. */
          rawUpdate?: UpdateSpec;
      }
    | {
          type: "delete";
          category: string;
          collection: Pick<DbModel, "deleteOne" | "deleteMany">;
          filter: Filter;
          single?: boolean;
      };

type TransactionStepResult =
    | { category: string; id: unknown; data: object }
    | { category: string; modifiedCount: number }
    | { category: string; deletedCount: number };

type TransactionResult =
	| { err: false; results: TransactionStepResult[] }
	| { err: true; error: Error };

async function insertMultipleDocumentsWithTransaction(
	operations: TransactionOperation[],
	externalSession?: ClientSession | null
): Promise<TransactionResult> {
    const ownsSession = !externalSession;
    const { client } = await connectToDatabase();
    const session = externalSession ?? client.startSession();

    try {
        if (ownsSession) {
            session.startTransaction({
                readConcern: { level: "snapshot" },
                writeConcern: { w: "majority" },
            });
        }

        let results: TransactionStepResult[] = [];
        for (const operation of operations) {

            if (operation.type === "insert") {
                // Create new document
                const newDocument = new operation.model(operation.data);
                const result = await newDocument.save({ session });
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
                const result = await updateDocument(
                    operation.collection,
                    operation.filter,
                    operation.update,
                    operation.rawUpdate ?? null,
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
                // Delete matching documents (single → at most one); never the whole collection
                assertNonEmptyFilter(operation.filter, `delete in ${operation.category}`);
                const deleteFn = operation.single ? "deleteOne" : "deleteMany";
                const result: DeleteResult = await operation.collection[deleteFn](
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
            await abortTransaction(session);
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
    model: Pick<DbModel, "updateMany">,
    ids: string[],
    update: object,
    tenantId: string
): Promise<UpdateResult> {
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

export type { TransactionOperation, TransactionStepResult, TransactionResult };

export {
    insertDocument,
    insertMultipleDocuments,
    findDocuments,
    findSingleDocument,
    joinDocuments,
    updateDocument,
    bulkUpdateDocuments,
    updateDocumentWithTransaction,
    insertMultipleDocumentsWithTransaction,
    findOrCreateDocument,
};

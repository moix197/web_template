import { Types } from "mongoose";
import type { Filter, FindOneAndUpdateOptions, UpdateSpec } from "./types";

/** Minimal surface of the Counter mongoose model ({ tenantId, category, seq }). */
export interface CounterModel {
    findOneAndUpdate(
        filter: Filter,
        update: UpdateSpec,
        options: FindOneAndUpdateOptions
    ): PromiseLike<{ seq?: unknown } | null>;
}

interface GetNextSeqIdParams {
    /** null/undefined (e.g. a tenant-less plan) key one shared counter per category. */
    tenantId: Types.ObjectId | string | null | undefined;
    category: string;
    counterModel: CounterModel; // Counter model instance
}

/**
 * Generates the next sequential ID for a given tenant and category
 * Uses atomic operations to ensure thread-safety and uniqueness
 *
 * @param tenantId - The tenant ID (ObjectId or string)
 * @param category - The category/model name (e.g., "projects", "tasks", "plans")
 * @param counterModel - The Counter model instance
 * @returns Promise<number> - The next sequential ID
 */
async function getNextSeqId({
    tenantId,
    category,
    counterModel,
}: GetNextSeqIdParams): Promise<number> {
    try {
        // Ensure tenantId is an ObjectId
        const tenantObjectId =
            typeof tenantId === "string"
                ? new Types.ObjectId(tenantId)
                : tenantId;

        // Use atomic findOneAndUpdate with upsert to get the next sequence number
        // This ensures thread-safety even with concurrent requests
        const counterDoc = await counterModel.findOneAndUpdate(
            {
                tenantId: tenantObjectId,
                category: category,
            },
            {
                $inc: { seq: 1 },
            },
            {
                returnDocument: "after", // Return the updated document
                upsert: true, // Create if doesn't exist
                setDefaultsOnInsert: true, // Apply defaults when creating
            }
        );

        if (!counterDoc || typeof counterDoc.seq !== "number") {
            throw new Error(
                `Failed to generate seqId for tenant ${tenantObjectId} and category ${category}`
            );
        }

        return counterDoc.seq;
    } catch (error) {
        // Enhanced error handling with context
        const errorMessage =
            error instanceof Error ? error.message : "Unknown error";
        throw new Error(
            `SeqId generation failed for tenant ${tenantId}, category ${category}: ${errorMessage}`
        );
    }
}

/**
 * Reset counter for a specific tenant and category (primarily for testing)
 * Use with caution in production
 */
export async function resetSeqIdCounter({
    tenantId,
    category,
    counterModel,
    newValue = 0,
}: GetNextSeqIdParams & { newValue?: number }): Promise<void> {
    const tenantObjectId =
        typeof tenantId === "string" ? new Types.ObjectId(tenantId) : tenantId;

    await counterModel.findOneAndUpdate(
        {
            tenantId: tenantObjectId,
            category: category,
        },
        {
            seq: newValue,
        },
        {
            upsert: true,
        }
    );
}

export { getNextSeqId };

import { Types } from "mongoose";
import { connectToDatabase } from "./connection";
import { isDuplicateKeyError } from "./mongoErrors";
import type { Filter, FindOneAndUpdateOptions, UpdateSpec } from "./types";

/** Minimal surface of the RecurringJobRun mongoose model. */
export interface RecurringJobRunModel {
    findOneAndUpdate(filter: Filter, update: UpdateSpec, options: FindOneAndUpdateOptions): PromiseLike<unknown>;
}

interface ClaimRecurringJobRunParams {
    tenantId: Types.ObjectId | string;
    key: string; // `${queueName}:${jobName}`
    occurrence: Date;
    runModel: RecurringJobRunModel; // RecurringJobRun model ({ tenantId, key, lastRunAt }, unique on tenantId+key)
}

/**
 * Atomically claims one occurrence of a recurring job across serverless
 * instances (QUEUE_DRIVER=inline). Advances `lastRunAt` to `occurrence` only
 * if it is older (or missing) and returns true for the single caller that
 * did so. A concurrent upsert losing the race hits the unique index and
 * returns false.
 */
async function claimRecurringJobRun({
    tenantId,
    key,
    occurrence,
    runModel,
}: ClaimRecurringJobRunParams): Promise<boolean> {
    await connectToDatabase();
    const tenantObjectId =
        typeof tenantId === "string" ? new Types.ObjectId(tenantId) : tenantId;

    try {
        // The filter only matches a stale record, so any successful update or
        // insert means this call owns the occurrence
        await runModel.findOneAndUpdate(
            {
                tenantId: tenantObjectId,
                key,
                $or: [{ lastRunAt: { $lt: occurrence } }, { lastRunAt: { $exists: false } }],
            },
            { $set: { lastRunAt: occurrence } },
            { upsert: true, returnDocument: "before" }
        );
        return true;
    } catch (error) {
        // Filter didn't match an existing doc (already ran) → upsert collides
        if (isDuplicateKeyError(error)) return false;
        throw error;
    }
}

export { claimRecurringJobRun };

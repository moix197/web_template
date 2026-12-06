import { Types } from "mongoose";
import { connectToDatabase } from "./connection";

interface ConsumeRateLimitParams {
    tenantId: Types.ObjectId | string;
    key: string; // e.g. `magic-link:ip:1.2.3.4`
    limit: number; // max hits allowed per window
    windowMs: number;
    bucketModel: any; // RateLimitBucket model ({ tenantId, key, windowStart, count, expiresAt }, unique on tenantId+key+windowStart, TTL on expiresAt)
    now?: number;
}

interface RateLimitResult {
    allowed: boolean;
    count: number;
    remaining: number;
    resetAt: Date;
}

const DUPLICATE_KEY_ERROR = 11000;

function isDuplicateKeyError(error: unknown): boolean {
    return (error as { code?: number })?.code === DUPLICATE_KEY_ERROR;
}

/**
 * Fixed-window rate limiter backed by MongoDB, shared across serverless
 * instances. Atomically increments the hit counter for the current window and
 * reports whether this hit is within `limit`. Two first hits racing on the
 * upsert can collide on the unique index; the loser retries once and then
 * matches the existing doc.
 */
async function consumeRateLimit({
    tenantId,
    key,
    limit,
    windowMs,
    bucketModel,
    now = Date.now(),
}: ConsumeRateLimitParams): Promise<RateLimitResult> {
    if (!key) throw new Error("Rate limit key is required");
    if (!(limit > 0) || !(windowMs > 0)) throw new Error("Rate limit and window must be positive");

    await connectToDatabase();
    const tenantObjectId = typeof tenantId === "string" ? new Types.ObjectId(tenantId) : tenantId;
    const windowStart = new Date(Math.floor(now / windowMs) * windowMs);
    const resetAt = new Date(windowStart.getTime() + windowMs);

    const increment = () =>
        bucketModel.findOneAndUpdate(
            { tenantId: tenantObjectId, key, windowStart },
            { $inc: { count: 1 }, $setOnInsert: { expiresAt: resetAt } },
            { upsert: true, new: true }
        );

    let bucket;
    try {
        bucket = await increment();
    } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        bucket = await increment();
    }

    const count = Number(bucket?.count) || 1;
    return { allowed: count <= limit, count, remaining: Math.max(0, limit - count), resetAt };
}

export { consumeRateLimit };
export type { ConsumeRateLimitParams, RateLimitResult };

import { Types } from "mongoose";
import { connectToDatabase } from "./connection";

/**
 * Minimal surface of the RateLimitBucket mongoose model
 * ({ tenantId, key, count, expiresAt }, unique on tenantId+key, TTL on expiresAt).
 */
export interface RateLimitBucketModel {
    findOneAndUpdate(filter: object, update: object, options: object): PromiseLike<unknown>;
    findOne(filter: object): PromiseLike<unknown>;
}

interface CreateMongoRateLimitStoreParams {
    bucketModel: RateLimitBucketModel;
    tenantId: Types.ObjectId | string; // SYSTEM_TENANT_ID
    now?: () => number;
}

/** Same shape as `RateLimitStore` from `@moix197/rate-limit` (kept structural: db has no workspace deps). */
export interface MongoRateLimitStore {
    get(key: string): Promise<{ count: number; expiresAt: number } | null>;
    increment(key: string, windowMs: number, amount?: number): Promise<{ count: number; expiresAt: number }>;
}

const DUPLICATE_KEY_ERROR = 11000;
const OBJECT_ID = /^[0-9a-fA-F]{24}$/;

function isDuplicateKeyError(error: unknown): boolean {
    return (error as { code?: number } | null)?.code === DUPLICATE_KEY_ERROR;
}

function parseBucket(doc: unknown): { count: number; expiresAt: number } | null {
    if (!doc || typeof doc !== "object") return null;
    const { count, expiresAt } = doc as { count?: unknown; expiresAt?: unknown };
    const expiresAtMs = expiresAt instanceof Date ? expiresAt.getTime() : NaN;
    if (typeof count !== "number" || !Number.isFinite(count) || !Number.isFinite(expiresAtMs)) return null;
    return { count, expiresAt: expiresAtMs };
}

/**
 * Mongo-backed rate-limit store shared by every instance (serverless-safe).
 * One document per bucket key; the fixed-window strategy puts the window
 * start in the key, so each window is a fresh document and the TTL index
 * on `expiresAt` deletes old ones.
 *
 * `increment` is one atomic upsert + `$inc`. Two first hits racing on the
 * same new key can both try to insert; the loser gets E11000 and is retried
 * once, which then matches the winner's document. Every other error is
 * thrown: callers decide whether that fails open or closed.
 *
 * Throws at creation when `tenantId` is not a 24-hex ObjectId, so a bad
 * SYSTEM_TENANT_ID fails at startup instead of on every limited request.
 */
function createMongoRateLimitStore({
    bucketModel,
    tenantId,
    now = Date.now,
}: CreateMongoRateLimitStoreParams): MongoRateLimitStore {
    if (typeof tenantId === "string" && !OBJECT_ID.test(tenantId)) {
        throw new Error("createMongoRateLimitStore: tenantId (SYSTEM_TENANT_ID) must be a 24-hex ObjectId");
    }
    const tenantObjectId = typeof tenantId === "string" ? new Types.ObjectId(tenantId) : tenantId;
    const toTenantObjectId = () => tenantObjectId;

    function upsertIncrement(key: string, windowMs: number, amount: number) {
        return bucketModel.findOneAndUpdate(
            { tenantId: toTenantObjectId(), key },
            { $inc: { count: amount }, $setOnInsert: { expiresAt: new Date(now() + windowMs) } },
            { upsert: true, new: true }
        );
    }

    return {
        async get(key) {
            await connectToDatabase();
            const doc = await bucketModel.findOne({
                tenantId: toTenantObjectId(),
                key,
                expiresAt: { $gt: new Date(now()) },
            });
            return parseBucket(doc);
        },

        async increment(key, windowMs, amount = 1) {
            await connectToDatabase();
            let doc: unknown;
            try {
                doc = await upsertIncrement(key, windowMs, amount);
            } catch (error) {
                if (!isDuplicateKeyError(error)) throw error;
                doc = await upsertIncrement(key, windowMs, amount);
            }
            const bucket = parseBucket(doc);
            if (!bucket) throw new Error(`rate limit bucket "${key}": unexpected document shape`);
            return bucket;
        },
    };
}

export { createMongoRateLimitStore };

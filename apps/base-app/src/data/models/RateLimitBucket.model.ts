// models/RateLimitBucket.model.ts
// System-level counters for durable rate limits (@moix197/rate-limit policies
// with durable: true) when Redis is absent, e.g. Vercel serverless.
// tenantId is always SYSTEM_TENANT_ID; the real scope (tenant, email hash...)
// is part of `key`, which also carries the fixed-window start.
import { Schema, model, models, Types, type InferSchemaType, type Model } from "mongoose";

const RateLimitBucketSchema = new Schema({
    tenantId: { type: Types.ObjectId, required: true },
    key: { type: String, required: true },
    // No default: setDefaultsOnInsert must not add count next to the upsert's $inc
    count: { type: Number, required: true },
    expiresAt: { type: Date, required: true },
});

// One doc per {tenantId, key}; the unique index makes concurrent upserts safe
RateLimitBucketSchema.index({ tenantId: 1, key: 1 }, { unique: true });
// Delete buckets once their window has passed
RateLimitBucketSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Own collection: an older limiter used "ratelimitbuckets" with a unique
// {tenantId, key, windowStart} index and docs without `count`/`expiresAt`;
// sharing it could leave the {tenantId, key} unique index unbuilt.
export const RATE_LIMIT_COUNTERS_COLLECTION = "ratelimitcounters";

const RateLimitBucket: Model<InferSchemaType<typeof RateLimitBucketSchema>> =
    models.RateLimitBucket ||
    model("RateLimitBucket", RateLimitBucketSchema, RATE_LIMIT_COUNTERS_COLLECTION);

export default RateLimitBucket;

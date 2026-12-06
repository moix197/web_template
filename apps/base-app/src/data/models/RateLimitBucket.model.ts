// models/RateLimitBucket.model.ts
// System-level fixed-window rate limit counters for public endpoints, shared
// across serverless instances. Each doc is deleted once its window ends.
import { Schema, model, models, Types } from "mongoose";

const RateLimitBucketSchema = new Schema({
    tenantId: { type: Types.ObjectId, required: true },
    key: { type: String, required: true }, // e.g. `magic-link:ip:1.2.3.4`
    windowStart: { type: Date, required: true },
    count: { type: Number, required: true },
    expiresAt: { type: Date, required: true }, // windowStart + windowMs
});

// One counter per {tenantId, key, window}: concurrent first hits race on the upsert
RateLimitBucketSchema.index({ tenantId: 1, key: 1, windowStart: 1 }, { unique: true });
RateLimitBucketSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const RateLimitBucket = models.RateLimitBucket || model("RateLimitBucket", RateLimitBucketSchema);

export default RateLimitBucket;

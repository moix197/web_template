// models/RecurringJobRun.model.ts
// System-level bookkeeping for QUEUE_DRIVER=inline: last claimed occurrence
// per recurring job, so overlapping cron ticks run each occurrence once.
import { Schema, model, models, Types, type InferSchemaType, type Model } from "mongoose";

const RecurringJobRunSchema = new Schema(
    {
        tenantId: { type: Types.ObjectId, required: true, index: true },
        key: { type: String, required: true }, // `${queueName}:${jobName}`
        lastRunAt: { type: Date, required: true },
    },
    { timestamps: true }
);

// One doc per {tenantId, key}; the unique index makes concurrent upserts safe
RecurringJobRunSchema.index({ tenantId: 1, key: 1 }, { unique: true });

const RecurringJobRun: Model<InferSchemaType<typeof RecurringJobRunSchema>> =
    models.RecurringJobRun || model("RecurringJobRun", RecurringJobRunSchema);

export default RecurringJobRun;

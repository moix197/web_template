import { Schema, model, models, Types, type Model } from "mongoose";
import { keepRecords } from "../../lib/keptRecords";

export interface QueueJobHistoryDoc {
    _id: Types.ObjectId;
    jobId: string;
    queueName: string;
    status: "completed" | "failed" | "throttled";
    tenantId: Types.ObjectId;
    requestId?: string;
    durationMs?: number;
    error?: string;
    jobData?: Record<string, unknown>;
    returnValue?: Record<string, unknown>;
    completedAt: Date;
    createdAt: Date;
    updatedAt: Date;
}

const QueueJobHistorySchema = new Schema<QueueJobHistoryDoc>(
    {
        jobId: { type: String, required: true },
        queueName: { type: String, required: true },
        status: {
            type: String,
            required: true,
            enum: ["completed", "failed", "throttled"],
        },
        tenantId: {
            type: Schema.Types.ObjectId,
            required: true,
            ref: "Tenant",
        },
        requestId: { type: String, default: null },
        durationMs: { type: Number },
        error: { type: String },
        jobData: { type: Schema.Types.Mixed },
        returnValue: { type: Schema.Types.Mixed },
        completedAt: { type: Date, required: true, default: Date.now },
    },
    { timestamps: true },
);

// Primary query pattern: tenant-scoped, ordered by completion time
QueueJobHistorySchema.index({ tenantId: 1, completedAt: -1 });

// Correlation lookups — sparse because requestId is nullable
QueueJobHistorySchema.index({ requestId: 1 }, { sparse: true });

// TTL index: auto-delete records after 14 days (1,209,600 seconds)
QueueJobHistorySchema.index({ completedAt: 1 }, { expireAfterSeconds: 1209600 });

// Idempotency: prevent duplicate records for the same job + status
QueueJobHistorySchema.index({ jobId: 1, status: 1 }, { unique: true });

// Written once per final job state, never changed or deleted by the app
QueueJobHistorySchema.plugin(keepRecords, { fixed: "all" });

const QueueJobHistory: Model<QueueJobHistoryDoc> =
    models.QueueJobHistory ||
    model<QueueJobHistoryDoc>("QueueJobHistory", QueueJobHistorySchema);

export default QueueJobHistory;

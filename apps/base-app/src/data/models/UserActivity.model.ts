import { Schema, model, models, Types, type Model } from "mongoose";
import { ActivityOutcomeValues, type ActivityOutcome } from "@moix197/helpers/src/types/statusTypes";
import { keepRecords } from "../../lib/keptRecords";

export interface UserActivityDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;
    userTenantId?: Types.ObjectId;
    userId?: Types.ObjectId;
    category: string;
    action: "create" | "update" | "delete" | "customAction";
    source: "server" | "client";
    requestId?: string;
    durationMs?: number;
    /** Absent on client events. */
    outcome?: ActivityOutcome;
    metadata?: Record<string, unknown>;
    recordedAt: Date;
    createdAt: Date;
    updatedAt: Date;
}

const UserActivitySchema = new Schema<UserActivityDoc>(
    {
        tenantId: {
            type: Schema.Types.ObjectId,
            required: true,
            ref: "Tenant",
        },
        userTenantId: {
            type: Schema.Types.ObjectId,
            ref: "UserTenant",
            default: null,
        },
        userId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        category: { type: String, required: true },
        action: {
            type: String,
            required: true,
            enum: ["create", "update", "delete", "customAction"],
        },
        source: {
            type: String,
            required: true,
            enum: ["server", "client"],
        },
        requestId: { type: String, default: null },
        durationMs: { type: Number },
        outcome: { type: String, enum: ActivityOutcomeValues },
        metadata: { type: Schema.Types.Mixed },
        recordedAt: { type: Date, required: true, default: Date.now },
    },
    { timestamps: true },
);

// Primary query pattern: tenant-scoped, ordered by recording time
UserActivitySchema.index({ tenantId: 1, recordedAt: -1 });

// Tenant-facing future use: per-user activity within a tenant
UserActivitySchema.index({ userTenantId: 1, recordedAt: -1 });

// Correlation lookups — sparse because requestId is nullable
UserActivitySchema.index({ requestId: 1 }, { sparse: true });

// TTL index: auto-delete records after 90 days (7,776,000 seconds)
UserActivitySchema.index({ recordedAt: 1 }, { expireAfterSeconds: 7776000 });

// Written once, never changed or deleted by the app
UserActivitySchema.plugin(keepRecords, { fixed: "all" });

const UserActivity: Model<UserActivityDoc> =
    models.UserActivity ||
    model<UserActivityDoc>("UserActivity", UserActivitySchema);

export default UserActivity;

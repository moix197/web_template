import { Schema, model, models, Types } from "mongoose";
import Counter from "./Counter.model";
import { getNextSeqId } from "@moix197/db";
import { RequestStatusValues, RequestStatus } from "@moix197/helpers";

export interface InterestDoc {
    _id: Types.ObjectId;
    scope: string; // "tasks", "projects", etc.
    scopeId: Types.ObjectId;
    userTenantId: Types.ObjectId;
    tenantId: Types.ObjectId;
    seqId: number;

    status: RequestStatus;
    note?: string;

    userDisplay?: { name?: string; email?: string };

    respondedAt?: Date;
    respondedBy?: Types.ObjectId;
    respondedByDisplay?: { name?: string; email?: string };
    responseNote?: string;

    createdAt: Date;
    updatedAt: Date;
}

const InterestSchema = new Schema<InterestDoc>(
    {
        scope: { type: String, required: true, index: true },
        scopeId: {
            type: Schema.Types.ObjectId,
            required: true,
            refPath: "scope",
        },
        userTenantId: {
            type: Schema.Types.ObjectId,
            required: true,
            ref: "UserTenant",
        },
        tenantId: {
            type: Schema.Types.ObjectId,
            required: true,
            ref: "Tenant",
        },
        seqId: { type: Number, required: true, index: true },
        status: {
            type: String,
            enum: RequestStatusValues,
            default: "pending",
        },
        note: { type: String },
        userDisplay: { name: String, email: String },
        respondedAt: { type: Date },
        respondedBy: { type: Schema.Types.ObjectId, ref: "UserTenant" },
        respondedByDisplay: { name: String, email: String },
        responseNote: { type: String },
    },
    { timestamps: true }
);

// Indexes
InterestSchema.index({ userTenantId: 1, tenantId: 1 });
InterestSchema.index({ scope: 1, scopeId: 1, tenantId: 1 });
InterestSchema.index({ status: 1, tenantId: 1 });
InterestSchema.index(
    { tenantId: 1, scope: 1, scopeId: 1, userTenantId: 1 },
    { unique: true }
);

// Auto-generate seqId
InterestSchema.pre("validate", async function (next) {
    if (this.isNew && !this.seqId) {
        this.seqId = await getNextSeqId({
            tenantId: this.tenantId as any,
            category: "interests",
            counterModel: Counter,
        });
    }
    next();
});

const Interest =
    models.Interest || model<InterestDoc>("Interest", InterestSchema);
export default Interest;

import { Schema, model, models, Types, type Model } from "mongoose";
import { RequestStatusValues, RequestStatus, type ProductModelTools } from "@moix197/helpers";
import { numberItems } from "./numberItems";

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
        scope: { type: String, required: true },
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
InterestSchema.index({ tenantId: 1, status: 1 });
InterestSchema.index(
    { tenantId: 1, scope: 1, scopeId: 1, userTenantId: 1 },
    { unique: true }
);

export function interestModel(tools: ProductModelTools): Model<InterestDoc> {
    if (models.Interest) return models.Interest;
    numberItems(InterestSchema, "interests", "interest", tools);
    return model<InterestDoc>("Interest", InterestSchema);
}

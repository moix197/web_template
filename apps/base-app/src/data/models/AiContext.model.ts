import { Schema, model, models, Types, type Model } from "mongoose";
import { LifecycleStatusValues, type LifecycleStatus } from "@moix197/helpers";

export interface AiContextDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;
    scope: string;
    scopeId: Types.ObjectId;
    content: string;
    status: LifecycleStatus;
    createdBy?: Types.ObjectId;
    createdAt: Date;
    updatedAt: Date;
}

const AiContextSchema = new Schema<AiContextDoc>(
    {
        tenantId: {
            type: Schema.Types.ObjectId,
            ref: "Tenant",
            required: true,
        },
        scope: { type: String, required: true },
        scopeId: {
            type: Schema.Types.ObjectId,
            required: true,
            refPath: "scope",
        },
        content: { type: String, required: true, maxlength: 600 },
        status: {
            type: String,
            enum: LifecycleStatusValues,
            default: "active",
        },
        createdBy: {
            type: Schema.Types.ObjectId,
            ref: "UserTenant",
        },
    },
    { timestamps: true }
);

// Primary key — one AI context per scope+scopeId (dedup guard)
AiContextSchema.index(
    { tenantId: 1, scope: 1, scopeId: 1 },
    { unique: true }
);
// Pipeline read path — filters on all 4 fields
AiContextSchema.index({ tenantId: 1, scope: 1, scopeId: 1, status: 1 });
// List all contexts for a scope type
AiContextSchema.index({ tenantId: 1, scope: 1 });

const AiContextModel: Model<AiContextDoc> =
    models.AiContext || model<AiContextDoc>("AiContext", AiContextSchema);

export default AiContextModel;

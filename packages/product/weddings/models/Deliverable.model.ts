import { Schema, model, models, Types, type Model } from "mongoose";
import { LifecycleStatus, LifecycleStatusValues, type ProductModelTools } from "@moix197/helpers";
import { numberItems } from "./numberItems";

export interface DeliverableDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;
    seqId: number;
    name: string;
    description?: string;
    status: LifecycleStatus;
    createdBy?: Types.ObjectId;
    createdByDisplay?: { name?: string; email?: string };
    createdAt: Date;
    updatedAt: Date;
}

const DeliverableSchema = new Schema<DeliverableDoc>(
    {
        tenantId: {
            type: Schema.Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        seqId: { type: Number, required: true, index: true },

        name: { type: String, required: true, trim: true },
        description: { type: String, trim: true },

        status: {
            type: String,
            enum: LifecycleStatusValues,
            default: "active",
            index: true,
        },

        createdBy: { type: Schema.Types.ObjectId, ref: "UserTenant" },
        createdByDisplay: { name: String, email: String },
    },
    { timestamps: true },
);

DeliverableSchema.index({ tenantId: 1, seqId: 1 });
DeliverableSchema.index({ tenantId: 1, status: 1 });

export function deliverableModel(tools: ProductModelTools): Model<DeliverableDoc> {
    if (models.Deliverable) return models.Deliverable;
    numberItems(DeliverableSchema, "deliverables", "deliverable", tools);
    return model<DeliverableDoc>("Deliverable", DeliverableSchema);
}

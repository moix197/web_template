import { Schema, model, models, Types } from "mongoose";
import { getNextSeqId } from "@moix197/db";
import { LifecycleStatus, LifecycleStatusValues } from "@moix197/helpers";
import { basicModels } from "./models";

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

DeliverableSchema.pre("validate", async function (next) {
    try {
        if (this.isNew && !this.seqId) {
            this.seqId = await getNextSeqId({
                tenantId: this.tenantId as any,
                category: "deliverables",
                counterModel: basicModels.counters,
            });
        }
        next();
    } catch (error) {
        const errorMessage =
            error instanceof Error ? error.message : "Unknown error";
        next(
            new Error(
                `Failed to generate seqId for deliverable: ${errorMessage}`,
            ),
        );
    }
});

const Deliverable =
    models.Deliverable || model<DeliverableDoc>("Deliverable", DeliverableSchema);

export default Deliverable;

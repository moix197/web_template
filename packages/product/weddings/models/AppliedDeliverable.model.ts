import { Schema, model, models, Types, type Model } from "mongoose";
import { DeliverableStatus, DeliverableStatusValues, type ProductModelTools } from "@moix197/helpers";
import { numberItems } from "./numberItems";

export interface DeliverableVersionDoc {
    version: number;
    content?: string;
    sentAt?: Date;
    sentBy?: Types.ObjectId;
    sentByDisplay?: { name?: string; email?: string };
    assignedTo?: Types.ObjectId;
    assignedToDisplay?: { name?: string; email?: string };
    status: DeliverableStatus;
    feedback?: string;
    taskId?: Types.ObjectId;
    createdAt: Date;
}

export interface AppliedDeliverableDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;
    seqId: number;

    scope: string;
    scopeId: Types.ObjectId;

    deliverableId: Types.ObjectId;
    deliverableName: string; // snapshot — frozen at creation
    projectTitle?: string;

    content?: string; // long text filled by PM
    status: DeliverableStatus;

    currentVersion: number;
    versions: DeliverableVersionDoc[];

    assignedTo?: Types.ObjectId;
    assignedToDisplay?: { name?: string; email?: string };

    appliedBy?: Types.ObjectId;
    appliedByDisplay?: { name?: string; email?: string };
    appliedAt: Date;

    createdAt: Date;
    updatedAt: Date;
}

const AppliedDeliverableSchema = new Schema<AppliedDeliverableDoc>(
    {
        tenantId: {
            type: Schema.Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        seqId: { type: Number, required: true, index: true },

        scope: { type: String, required: true },
        scopeId: {
            type: Schema.Types.ObjectId,
            required: true,
            refPath: "scope",
        },

        deliverableId: {
            type: Schema.Types.ObjectId,
            ref: "Deliverable",
            required: true,
            index: true,
        },
        deliverableName: { type: String, required: true, trim: true },
        projectTitle: { type: String },

        content: { type: String },

        status: {
            type: String,
            enum: DeliverableStatusValues,
            default: "draft",
            index: true,
        },

        currentVersion: { type: Number, default: 1 },
        versions: [
            {
                version: { type: Number, required: true },
                content: { type: String },
                sentAt: { type: Date },
                sentBy: { type: Schema.Types.ObjectId, ref: "UserTenant" },
                sentByDisplay: { name: String, email: String },
                assignedTo: { type: Schema.Types.ObjectId, ref: "Contact" },
                assignedToDisplay: { name: String, email: String },
                status: {
                    type: String,
                    enum: DeliverableStatusValues,
                    default: "draft",
                },
                feedback: { type: String },
                taskId: { type: Schema.Types.ObjectId, ref: "Task" },
                createdAt: { type: Date, default: Date.now },
            },
        ],

        assignedTo: { type: Schema.Types.ObjectId, ref: "Contact" },
        assignedToDisplay: { name: String, email: String },

        appliedBy: { type: Schema.Types.ObjectId, ref: "UserTenant" },
        appliedByDisplay: { name: String, email: String },
        appliedAt: { type: Date, required: true, default: Date.now },
    },
    {
        timestamps: true,
        collection: "applied_deliverables",
    },
);

AppliedDeliverableSchema.index({ tenantId: 1, scope: 1, scopeId: 1 });
AppliedDeliverableSchema.index({ tenantId: 1, deliverableId: 1 });
AppliedDeliverableSchema.index({ tenantId: 1, scope: 1, scopeId: 1, status: 1 });
AppliedDeliverableSchema.index({ tenantId: 1, assignedTo: 1 });

export function appliedDeliverableModel(tools: ProductModelTools): Model<AppliedDeliverableDoc> {
    if (models.AppliedDeliverable) return models.AppliedDeliverable;
    tools.acceptUnpickedRecords(AppliedDeliverableSchema);
    numberItems(AppliedDeliverableSchema, "applied_deliverables", "applied deliverable", tools);
    return model<AppliedDeliverableDoc>("AppliedDeliverable", AppliedDeliverableSchema);
}

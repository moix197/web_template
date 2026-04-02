import { Schema, model, models, Types } from "mongoose";
import { getNextSeqId } from "@moix197/db";
import { DeliverableStatus, DeliverableStatusValues } from "@moix197/helpers";
import Counter from "./Counter.model";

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

AppliedDeliverableSchema.pre("validate", async function (next) {
    try {
        if (this.isNew && !this.seqId) {
            this.seqId = await getNextSeqId({
                tenantId: this.tenantId as any,
                category: "applied_deliverables",
                counterModel: Counter,
            });
        }
        next();
    } catch (error) {
        const errorMessage =
            error instanceof Error ? error.message : "Unknown error";
        next(
            new Error(
                `Failed to generate seqId for applied deliverable: ${errorMessage}`,
            ),
        );
    }
});

const AppliedDeliverable =
    models.AppliedDeliverable ||
    model<AppliedDeliverableDoc>("AppliedDeliverable", AppliedDeliverableSchema);

export default AppliedDeliverable;

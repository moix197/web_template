import { Schema, model, models, Types, type Model } from "mongoose";

// Who can see it?
export type CommentVisibility =
    | "internal" // admins/owners/managers only (never shooters/editors/clients)
    | "team" // internal crew (owners, managers, shooters, editors) but NOT clients
    | "assignees" // only task/project assignees + owners/managers
    | "client"; // visible to clients as well (e.g., review notes)

export interface CommentDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;
    scope?: string;
    scopeId?: Types.ObjectId;
    parentId?: Types.ObjectId;

    visibility: CommentVisibility;

    body: string; // markdown/plain
    attachments?: Array<{ name: string; url: string; size?: number }>;

    mentions?: Array<{
        subjectId: Types.ObjectId; // UserTenant
        // No email: recipients resolve it by subjectId (strict mode drops a sent one).
        display?: { name?: string };
    }>;

    createdBy: Types.ObjectId; // UserTenant
    // No email: createdByDisplay is returned to every reader of the comment.
    createdByDisplay?: { name?: string };

    createdAt: Date;
    updatedAt: Date;
}

const CommentSchema = new Schema<CommentDoc>(
    {
        tenantId: {
            type: Schema.Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        scope: { type: String, required: true }, // Dynamic collection name (e.g., "projects", "weddings")
        scopeId: {
            type: Schema.Types.ObjectId,
            required: true,
            refPath: "scope", // Dynamic reference based on scope field
        },
        parentId: {
            type: Schema.Types.ObjectId,
            required: false,
        },
        visibility: {
            type: String,
            enum: ["internal", "team", "assignees", "client"],
            default: "team",
        },

        body: { type: String, required: true },
        attachments: [{ name: String, url: String, size: Number }],

        mentions: [
            {
                subjectId: { type: Schema.Types.ObjectId, ref: "UserTenant" },
                display: { name: String },
            },
        ],

        createdBy: {
            type: Schema.Types.ObjectId,
            ref: "UserTenant",
            required: true,
        },
        createdByDisplay: { name: String },
    },
    { timestamps: true }
);

// Speedy filters
CommentSchema.index({
    tenantId: 1,
    scopeId: 1,
    createdAt: -1,
});
CommentSchema.index({ tenantId: 1, createdAt: -1 });
CommentSchema.index({ tenantId: 1, parentId: 1, createdAt: -1 });
CommentSchema.index({ tenantId: 1, scopeId: 1, visibility: 1, createdAt: -1 });

const Comment: Model<CommentDoc> =
    models.Comment || model<CommentDoc>("Comment", CommentSchema);

export default Comment;

import { Schema, model, models, Types } from "mongoose";

// Where does the comment live?
export type CommentScope =
    | "project" // general project chatter
    | "task"; // attached to a specific task

// Who can see it?
export type CommentVisibility =
    | "internal" // admins/owners/managers only (never shooters/editors/clients)
    | "team" // internal crew (owners, managers, shooters, editors) but NOT clients
    | "assignees" // only task/project assignees + owners/managers
    | "client"; // visible to clients as well (e.g., review notes)

export interface CommentDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId;
    projectId: Types.ObjectId;
    taskId?: Types.ObjectId; // required if scope = "task"

    scope: CommentScope;
    visibility: CommentVisibility;

    body: string; // markdown/plain
    attachments?: Array<{ name: string; url: string; size?: number }>;

    mentions?: Array<{
        subjectId: Types.ObjectId; // UserTenant
        display?: { name?: string; email?: string };
    }>;

    createdBy: Types.ObjectId; // UserTenant
    createdByDisplay?: { name?: string; email?: string };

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
        projectId: {
            type: Schema.Types.ObjectId,
            ref: "Project",
            required: true,
            index: true,
        },
        taskId: { type: Schema.Types.ObjectId, ref: "Task" },

        scope: {
            type: String,
            enum: ["project", "task"],
            required: true,
            index: true,
        },
        visibility: {
            type: String,
            enum: ["internal", "team", "assignees", "client"],
            default: "team",
            index: true,
        },

        body: { type: String, required: true },
        attachments: [{ name: String, url: String, size: Number }],

        mentions: [
            {
                subjectId: { type: Schema.Types.ObjectId, ref: "UserTenant" },
                display: { name: String, email: String },
            },
        ],

        createdBy: {
            type: Schema.Types.ObjectId,
            ref: "UserTenant",
            required: true,
        },
        createdByDisplay: { name: String, email: String },
    },
    { timestamps: true }
);

// Speedy filters
CommentSchema.index({ tenantId: 1, projectId: 1, scope: 1, createdAt: -1 });
CommentSchema.index({ tenantId: 1, taskId: 1, createdAt: -1 });

const Comment = models.Comment || model<CommentDoc>("Comment", CommentSchema);

export default Comment;

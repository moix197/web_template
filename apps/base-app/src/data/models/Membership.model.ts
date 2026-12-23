import { Schema, models, model, Document, Types, type Model } from "mongoose";

export interface IMembership extends Document {
    scope: string; // Any category name (e.g., "tasks", "projects", "weddings", "wedding_videography_tasks", etc.)
    scopeId: Types.ObjectId;
    userTenantId: Types.ObjectId;
    tenantId: Types.ObjectId;
    userDisplay?: { name?: string; email?: string }; // Cached user info to avoid joins
    role?: string; // e.g., "assignee", "viewer", "owner", "creator"
    direct: boolean; // true = direct assignment, false = inherited/mirrored
    taskCount: number; // reference counter for inherited access
    createdAt: Date;
    updatedAt: Date;
}

const MembershipSchema = new Schema<IMembership>(
    {
        scope: {
            type: String,
            required: true,
            // No enum restriction - allows any category name for flexibility
        },
        scopeId: {
            type: Schema.Types.ObjectId,
            required: true,
            refPath: "scope", // Dynamic reference based on scope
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
        userDisplay: { name: String, email: String },
        role: { type: String, trim: true, default: "asignee" },
        direct: {
            type: Boolean,
            required: true,
            default: false,
        },
        taskCount: {
            type: Number,
            required: true,
            default: 0,
            min: 0,
        },
    },
    {
        timestamps: true,
        collection: "memberships",
    }
);

// Indexes for performance
MembershipSchema.index(
    { tenantId: 1, scope: 1, scopeId: 1, userTenantId: 1 },
    { unique: true }
); // Unique constraint
MembershipSchema.index({ tenantId: 1, userTenantId: 1, scope: 1 }); // All memberships for a user within a tenant
MembershipSchema.index({ scope: 1, scopeId: 1, tenantId: 1 }); // All members of a scope

const Membership: Model<IMembership> =
    models.Membership || model<IMembership>("Membership", MembershipSchema);

export default Membership;

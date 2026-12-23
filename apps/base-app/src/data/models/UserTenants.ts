import { Schema, model, models, Types, type Model } from "mongoose";
import {
    MembershipStatusValues,
    MembershipStatus,
} from "@moix197/helpers";

export type UserTenantStatus = MembershipStatus;

export interface UserTenantDoc {
    _id: Types.ObjectId;
    userId: Types.ObjectId; // ref User
    tenantId: Types.ObjectId; // ref Tenant
    display: { name?: string; email?: string; phone?: string };
    role: string; // validated against allowed roles elsewhere
    status: MembershipStatus; // invited|active|paused|banned
    createdAt: Date;
    updatedAt: Date;
}

const UserTenantSchema = new Schema<UserTenantDoc>(
    {
        userId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        tenantId: {
            type: Schema.Types.ObjectId,
            ref: "Tenant",
            required: true,
        },
        display: { name: String, email: String },
        role: { type: String, required: true, trim: true },
        status: {
            type: String,
            enum: MembershipStatusValues,
            default: "invited",
        },
    },
    { timestamps: true }
);

// Prevent duplicate membership
UserTenantSchema.index({ userId: 1, tenantId: 1 }, { unique: true });

UserTenantSchema.index({ tenantId: 1, "display.email": 1 }, { unique: true }); // per-tenant unique

const UserTenant: Model<UserTenantDoc> =
    models.UserTenant || model<UserTenantDoc>("UserTenant", UserTenantSchema);

export default UserTenant;

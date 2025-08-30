import { Schema, model, models, Types } from "mongoose";

export type MembershipStatus = "active" | "invited";

export interface UserTenantDoc {
	_id: Types.ObjectId;
	userId: Types.ObjectId; // ref User
	tenantId: Types.ObjectId; // ref Tenant
	role: string; // validated against allowed roles elsewhere
	status: MembershipStatus; // invited|active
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
		role: { type: String, required: true, trim: true },
		status: {
			type: String,
			enum: ["active", "banned", "paused"],
			default: "invited",
		},
	},
	{ timestamps: true }
);

// Prevent duplicate membership
UserTenantSchema.index({ userId: 1, tenantId: 1 }, { unique: true });

const UserTenant =
	models.UserTenant || model<UserTenantDoc>("UserTenant", UserTenantSchema);

export default UserTenant;

// models/invite.ts
import { Schema, model, models, Types, type Model } from "mongoose";
import { RequestStatusValues, RequestStatus } from "@moix197/helpers";

export interface InviteDoc {
    _id: Types.ObjectId;
    tenantId: Types.ObjectId; // ref Tenant/Workspace
    role: string; // validated in service layer
    tokenHash: string; // store hash only
    account?: string; // optional binding
    status: RequestStatus;
    expiresAt: Date;
    createdBy: Types.ObjectId; // ref User (inviter)
    createdByDisplay: string;
    createdAt: Date;
    updatedAt: Date;
    usedAt?: Date;
}

const InviteSchema = new Schema<InviteDoc>(
    {
        tenantId: {
            type: Schema.Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        role: { type: String, required: true, trim: true },
        tokenHash: { type: String, required: true, unique: true }, // unique hashed token
        account: { type: String, lowercase: true, trim: true },
        status: {
            type: String,
            enum: RequestStatusValues,
            default: "pending",
            index: true,
        },
        expiresAt: { type: Date, required: true },
        createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
        createdByDisplay: { name: String, email: String },
    },
    { timestamps: true }
);

// Compound index for atomic pending-invite lookups by tenant + email
InviteSchema.index({ tenantId: 1, account: 1, status: 1 });
InviteSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const Invite: Model<InviteDoc> =
    models.Invite || model<InviteDoc>("Invite", InviteSchema);

export default Invite;

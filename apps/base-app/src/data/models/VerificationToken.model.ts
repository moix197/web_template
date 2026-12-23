import mongoose from "mongoose";
import type { InferSchemaType, Model } from "mongoose";

const verificationTokenSchema = new mongoose.Schema(
    {
        identifier: {
            type: String,
            required: true,
        },
        token: {
            type: String,
            required: true,
            unique: true,
        },
        // Keyed hash of the emailed code (lib/otpCodeHash.ts), never the code.
        otpCode: {
            type: String,
            default: null,
        },
        failedOtpAttempts: {
            type: Number,
            default: 0,
        },
        createdAt: {
            type: Date,
            required: true,
            default: Date.now,
            // Auto-delete after 24 hours
            expires: 86400, // 24 hours in seconds
        },
    },
    { timestamps: true }
);

// Index for faster lookups
verificationTokenSchema.index({ identifier: 1, token: 1 }, { unique: true });

const VerificationTokenModel: Model<InferSchemaType<typeof verificationTokenSchema>> =
    mongoose.models.VerificationToken ||
    mongoose.model("VerificationToken", verificationTokenSchema);

export default VerificationTokenModel;

import mongoose from "mongoose";
import type { InferSchemaType, Model } from "mongoose";

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
        },
        account: {
            type: String,
            required: true,
            unique: true, // Ensures email is unique
            // New writes are stored normalised (same as normalizeEmail).
            // Setters run on writes and on string query values, never on
            // reads of stored docs, so legacy mixed-case rows still load; they
            // are matched via a $regex filter (setters skip regexes), see
            // lib/userAccountResolver.ts.
            lowercase: true,
            trim: true,
            /*match: [/.+@.+\..+/, "Please enter a valid email address"],*/ // Email format validation
        },
        accountType: {
            type: String,
            required: true,
            default: "email",
        },
        image: {
            type: String,
        },
        role: {
            type: String,
            enum: ["owner", "admin", "editor", "user", "banned"], // Roles you might need
            required: true,
            default: "user",
        },
        lastSelectedTenantId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Tenant",
        },
        // The daily summary email; unset means yes. Only `lib/dailySummaryChoice.ts`
        // writes it, so it is in no form of the `users` config.
        dailySummaryEmail: {
            type: Boolean,
        },
    },
    { timestamps: true }
);

// Ensure unique constraint for packages by name
//userSchema.index({ name: 1 }, { unique: true });

userSchema.index({ role: 1 });
userSchema.index({ lastSelectedTenantId: 1 });

const UserModel: Model<InferSchemaType<typeof userSchema>> =
    mongoose.models.User || mongoose.model("User", userSchema);

export default UserModel;

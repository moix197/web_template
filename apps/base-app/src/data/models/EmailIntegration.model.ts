import { Schema, model, models, Types } from "mongoose";
import {
    encryptCredentials,
    decryptCredentials,
    isEncrypted,
    ConnectionStatusValues,
    IntegrationSyncStatusValues,
} from "@moix197/helpers";

const EmailIntegrationSchema = new Schema(
    {
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        provider: {
            type: String,
            enum: ["gmail"],
            required: true,
        },
        status: {
            type: String,
            enum: ConnectionStatusValues,
            default: "disconnected",
        },
        disconnectReason: {
            type: String,
            enum: ["token_revoked", "manual"],
            default: undefined,
        },
        email: { type: String, required: true },
        credentials: { type: Schema.Types.Mixed, default: {} },
        historyId: { type: String, default: null },
        watchExpiry: { type: Date, default: null },
        scopes: [{ type: String }],
        syncStatus: {
            type: String,
            enum: IntegrationSyncStatusValues,
            default: "ok",
        },
    },
    { timestamps: true, minimize: false }
);

EmailIntegrationSchema.index(
    { tenantId: 1, provider: 1, email: 1 },
    { unique: true }
);
EmailIntegrationSchema.index({ tenantId: 1, status: 1 });

// Encryption middleware for save operations
EmailIntegrationSchema.pre("save", function (next) {
    const doc = this;

    if (
        doc.credentials &&
        Object.keys(doc.credentials).length > 0 &&
        !isEncrypted(doc.credentials)
    ) {
        try {
            const masterKey = process.env.PAYMENT_ENCRYPTION_KEY;
            const salt = process.env.PAYMENT_ENCRYPTION_SALT;

            if (!masterKey || !salt) {
                throw new Error("Missing encryption keys in environment variables");
            }

            doc.credentials = encryptCredentials(
                doc.credentials,
                masterKey,
                salt,
                doc.tenantId.toString()
            );
        } catch (error) {
            console.error("Encryption failed:", error);
            return next(error as any);
        }
    }

    next();
});

// Encryption middleware for update operations
EmailIntegrationSchema.pre(
    ["updateOne", "findOneAndUpdate", "updateMany"],
    async function (next) {
        const update = this.getUpdate() as any;

        if (update && update.$set && update.$set.credentials) {
            const credentials = update.$set.credentials;
            if (
                credentials &&
                Object.keys(credentials).length > 0 &&
                !isEncrypted(credentials)
            ) {
                try {
                    const masterKey = process.env.PAYMENT_ENCRYPTION_KEY;
                    const salt = process.env.PAYMENT_ENCRYPTION_SALT;

                    if (!masterKey || !salt) {
                        throw new Error("Missing encryption keys in environment variables");
                    }

                    let tenantId: string;
                    if (update.$set.tenantId) {
                        tenantId = update.$set.tenantId.toString();
                    } else {
                        const filter = this.getFilter();
                        const existingDoc = await this.model
                            .findOne(filter)
                            .select("tenantId");

                        if (!existingDoc || !existingDoc.tenantId) {
                            throw new Error(
                                "Could not find document or tenantId for credential encryption"
                            );
                        }
                        tenantId = existingDoc.tenantId.toString();
                    }

                    update.$set.credentials = encryptCredentials(
                        credentials,
                        masterKey,
                        salt,
                        tenantId
                    );
                } catch (error) {
                    console.error("Encryption failed during update:", error);
                    return next(error as any);
                }
            }
        }

        // Case 2: Flattened credentials (e.g. "credentials.accessToken")
        const flattenedCreds: Record<string, any> = {};
        let hasAnyCredField = false;

        for (const key in (update?.$set ?? {})) {
            if (key.startsWith("credentials.")) {
                flattenedCreds[key.replace("credentials.", "")] = update.$set[key];
                hasAnyCredField = true;
            }
        }

        if (hasAnyCredField) {
            const filter = this.getFilter();
            const existingDoc = await this.model.findOne(filter).select("credentials tenantId");

            if (existingDoc) {
                let existingCreds = existingDoc.credentials;
                if (typeof existingCreds === "string" && isEncrypted(existingCreds)) {
                    const masterKey = process.env.PAYMENT_ENCRYPTION_KEY;
                    const salt = process.env.PAYMENT_ENCRYPTION_SALT;
                    if (masterKey && salt) {
                        existingCreds = decryptCredentials(existingCreds, masterKey, salt, existingDoc.tenantId.toString());
                    }
                }
                const merged = { ...(typeof existingCreds === "object" ? existingCreds : {}), ...flattenedCreds };

                for (const key in (update.$set ?? {})) {
                    if (key.startsWith("credentials.")) delete update.$set[key];
                }

                const masterKey = process.env.PAYMENT_ENCRYPTION_KEY;
                const salt = process.env.PAYMENT_ENCRYPTION_SALT;
                if (!masterKey || !salt) throw new Error("Missing encryption keys in environment variables");
                const tenantId = (existingDoc.tenantId ?? update.$set?.tenantId)?.toString();
                if (!tenantId) throw new Error("Could not find tenantId for credential encryption");
                update.$set.credentials = encryptCredentials(merged, masterKey, salt, tenantId);
            }
        }

        next();
    }
);

// Decryption middleware for find operations
EmailIntegrationSchema.post(
    ["find", "findOne", "findOneAndUpdate"],
    function (docs) {
        const decrypt = (doc: any) => {
            if (doc && doc.credentials && isEncrypted(doc.credentials)) {
                try {
                    const masterKey = process.env.PAYMENT_ENCRYPTION_KEY;
                    const salt = process.env.PAYMENT_ENCRYPTION_SALT;

                    if (masterKey && salt) {
                        doc.credentials = decryptCredentials(
                            doc.credentials,
                            masterKey,
                            salt,
                            doc.tenantId.toString()
                        );
                    }
                } catch (error) {
                    console.error("Decryption failed:", error);
                }
            }
        };

        if (Array.isArray(docs)) {
            docs.forEach(decrypt);
        } else if (docs) {
            decrypt(docs);
        }
    }
);

const EmailIntegrationModel =
    models.EmailIntegration || model("EmailIntegration", EmailIntegrationSchema);

export default EmailIntegrationModel;

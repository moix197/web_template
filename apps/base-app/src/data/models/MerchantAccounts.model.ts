// models/MerchantAccount.ts
import { Schema, model, models, Types } from "mongoose";
import {
    encryptCredentials,
    decryptCredentials,
    isEncrypted,
} from "@moix197/helpers";

const MerchantAccountSchema = new Schema(
    {
        tenantId: {
            type: Types.ObjectId,
            ref: "Tenant",
            required: true,
            index: true,
        },
        provider: {
            type: String,
            enum: ["mercadopago", "paypal"],
            required: true,
            index: true,
        },
        mode: { type: String, enum: ["live", "sandbox"], default: "sandbox" },
        // Store encrypted at rest - will be automatically encrypted/decrypted
        credentials: { type: Schema.Types.Mixed, default: {} },

        supportedCurrencies: [{ type: String }],
        defaultCurrency: { type: String, default: null },
        webhookSecret: { type: String, default: null },
        status: {
            type: String,
            enum: ["connected", "disconnected"],
            default: "disconnected",
        },

        meta: { type: Schema.Types.Mixed, default: {} },
    },
    { timestamps: true, minimize: false }
);

MerchantAccountSchema.index({ tenantId: 1, provider: 1 }, { unique: true });

// Encryption middleware for save operations
MerchantAccountSchema.pre("save", function (next) {
    const doc = this;

    // Only encrypt if credentials exist and are not already encrypted
    if (
        doc.credentials &&
        Object.keys(doc.credentials).length > 0 &&
        !isEncrypted(doc.credentials)
    ) {
        try {
            const masterKey = process.env.PAYMENT_ENCRYPTION_KEY;
            const salt = process.env.PAYMENT_ENCRYPTION_SALT;

            if (!masterKey || !salt) {
                throw new Error(
                    "Missing encryption keys in environment variables"
                );
            }

            // Encrypt credentials with tenant-specific key
            doc.credentials = encryptCredentials(
                doc.credentials,
                masterKey,
                salt,
                doc.tenantId.toString()
            );
            console.log(
                `Encrypted credentials for tenant ${doc.tenantId}, provider ${doc.provider}`
            );
        } catch (error) {
            console.error("Encryption failed:", error);
            return next(error);
        }
    }

    next();
});

// Encryption middleware for update operations (updateOne, findOneAndUpdate, etc.)
MerchantAccountSchema.pre(
    ["updateOne", "findOneAndUpdate", "updateMany"],
    async function (next) {
        const update = this.getUpdate();

        // Check if credentials are being updated
        if (update && update.$set && update.$set.credentials) {
            const credentials = update.$set.credentials;

            // Only encrypt if credentials exist and are not already encrypted
            if (
                credentials &&
                Object.keys(credentials).length > 0 &&
                !isEncrypted(credentials)
            ) {
                try {
                    const masterKey = process.env.PAYMENT_ENCRYPTION_KEY;
                    const salt = process.env.PAYMENT_ENCRYPTION_SALT;

                    if (!masterKey || !salt) {
                        throw new Error(
                            "Missing encryption keys in environment variables"
                        );
                    }

                    // Get tenantId by fetching the existing document
                    const filter = this.getFilter();
                    const existingDoc = await this.model
                        .findOne(filter)
                        .select("tenantId");

                    if (!existingDoc || !existingDoc.tenantId) {
                        throw new Error(
                            "Could not find document or tenantId for credential encryption"
                        );
                    }

                    // Encrypt credentials with tenant-specific key
                    update.$set.credentials = encryptCredentials(
                        credentials,
                        masterKey,
                        salt,
                        existingDoc.tenantId.toString()
                    );

                    console.log(
                        `Encrypted credentials for tenant ${existingDoc.tenantId} via update operation`
                    );
                } catch (error) {
                    console.error("Encryption failed during update:", error);
                    return next(error);
                }
            }
        }

        next();
    }
);

// Decryption middleware for find operations
MerchantAccountSchema.post(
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
                    // Keep encrypted data if decryption fails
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

const MerchantAccountModel =
    models.MerchantAccount || model("MerchantAccount", MerchantAccountSchema);

export default MerchantAccountModel;

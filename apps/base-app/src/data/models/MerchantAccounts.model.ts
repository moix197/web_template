// models/MerchantAccount.ts
import { Schema, model, models, Types } from "mongoose";
import {
    encryptCredentials,
    decryptCredentials,
    isEncrypted,
    ConnectionStatusValues,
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
        // Store encrypted at rest - will be automatically encrypted/decrypted.
        // `credentials` is intentionally an opaque Mixed object: every key is
        // encrypted as a unit by the hooks below, so adding a credential key
        // (e.g. MercadoPago: `mp_user_id`, `mp_access_token`, `mp_webhook_secret`;
        // PayPal: `pp_client_id`, `pp_client_secret`, `pp_merchant_id`) requires
        // NO schema change here — only the config form is updated.
        credentials: { type: Schema.Types.Mixed, default: {} },

        supportedCurrencies: [{ type: String }],
        defaultCurrency: { type: String, default: null },
        webhookSecret: { type: String, default: null },
        status: {
            type: String,
            enum: ConnectionStatusValues,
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
        } catch (error) {
            console.error("Encryption failed:", error);
            return next(error as any);
        }
    }

    next();
});

// Encryption middleware for update operations (updateOne, findOneAndUpdate, etc.)
MerchantAccountSchema.pre(
    ["updateOne", "findOneAndUpdate", "updateMany"],
    async function (next) {
        const update = this.getUpdate() as any;

        // Check for EITHER full credentials object OR flattened credential fields
        let hasCredentialUpdate = false;
        let credentialsToEncrypt: any = {};

        // Case 1: Full credentials object (update.$set.credentials)
        if (update && update.$set && update.$set.credentials) {
            const credentials = update.$set.credentials;
            if (
                credentials &&
                Object.keys(credentials).length > 0 &&
                !isEncrypted(credentials)
            ) {
                hasCredentialUpdate = true;
                credentialsToEncrypt = credentials;
            }
        }

        // Case 2: Flattened credentials (update.$set["credentials.pp_client_id"])
        if (!hasCredentialUpdate && update && update.$set) {
            const flattenedCreds: any = {};
            let hasAnyCredField = false;

            for (const key in update.$set) {
                if (key.startsWith("credentials.")) {
                    const credKey = key.replace("credentials.", "");
                    flattenedCreds[credKey] = update.$set[key];
                    hasAnyCredField = true;
                }
            }

            if (hasAnyCredField) {
                // Fetch existing credentials and merge
                const filter = this.getFilter();
                const existingDoc = await this.model
                    .findOne(filter)
                    .select("credentials tenantId");

                if (existingDoc) {
                    // Decrypt existing if encrypted
                    let existingCreds = existingDoc.credentials;
                    if (
                        typeof existingCreds === "string" &&
                        isEncrypted(existingCreds)
                    ) {
                        const masterKey = process.env.PAYMENT_ENCRYPTION_KEY;
                        const salt = process.env.PAYMENT_ENCRYPTION_SALT;
                        if (masterKey && salt) {
                            existingCreds = decryptCredentials(
                                existingCreds,
                                masterKey,
                                salt,
                                existingDoc.tenantId.toString()
                            );
                        }
                    }

                    // Merge with new values
                    credentialsToEncrypt = {
                        ...(typeof existingCreds === "object"
                            ? existingCreds
                            : {}),
                        ...flattenedCreds,
                    };
                    hasCredentialUpdate = true;

                    // Remove flattened keys from update
                    for (const key in update.$set) {
                        if (key.startsWith("credentials.")) {
                            delete update.$set[key];
                        }
                    }
                }
            }
        }

        // Encrypt if needed
        if (hasCredentialUpdate) {
            try {
                const masterKey = process.env.PAYMENT_ENCRYPTION_KEY;
                const salt = process.env.PAYMENT_ENCRYPTION_SALT;

                if (!masterKey || !salt) {
                    throw new Error(
                        "Missing encryption keys in environment variables"
                    );
                }

                // Get tenantId
                let tenantId: string;
                if (update.$set && update.$set.tenantId) {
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

                // Encrypt merged credentials
                const encrypted = encryptCredentials(
                    credentialsToEncrypt,
                    masterKey,
                    salt,
                    tenantId
                );

                // Set encrypted value (replaces all credential fields)
                update.$set.credentials = encrypted;
            } catch (error) {
                console.error("Encryption failed during update:", error);
                return next(error as any);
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

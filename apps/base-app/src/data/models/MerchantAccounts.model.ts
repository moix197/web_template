// models/MerchantAccount.ts
import { Schema, model, models, Types, type InferSchemaType, type Model } from "mongoose";
import {
    encryptCredentials,
    decryptCredentials,
    isEncrypted,
    ConnectionStatusValues,
    callToString,
    isRecord,
    readProperty,
} from "@moix197/helpers";
import { getPaymentEncryptionKeys } from "@moix197/helpers/src/server/appSecrets";
import {
    assertCredentialsDecrypted,
    prepareCredentialUpdate,
    readCredentialUpdateSet,
    readStoredCredentialRow,
    toError,
    toCredentialsObject,
} from "../../lib/mongooseCredentialHooks";

/** Every credential key of each provider (the update form's `credentials` fields). */
const PROVIDER_CREDENTIAL_KEYS = new Map<unknown, readonly string[]>([
    ["mercadopago", ["mp_user_id", "mp_access_token", "mp_webhook_secret"]],
    ["paypal", ["pp_client_id", "pp_client_secret", "pp_merchant_id"]],
]);

function isCompleteCredentialSet(provider: unknown, credentials: Record<string, unknown>): boolean {
    const keys = PROVIDER_CREDENTIAL_KEYS.get(provider);
    return keys !== undefined && keys.every((key) => Boolean(credentials[key]));
}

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
        // NO schema change here — only the config form and PROVIDER_CREDENTIAL_KEYS.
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
MerchantAccountSchema.pre("save", function () {
    // Only encrypt if credentials exist and are not already encrypted
    if (
        this.credentials &&
        Object.keys(this.credentials).length > 0 &&
        !isEncrypted(this.credentials)
    ) {
        try {
            const keys = getPaymentEncryptionKeys();
            const masterKey = keys?.key;
            const salt = keys?.salt;

            if (!masterKey || !salt) {
                throw new Error(
                    "Missing encryption keys in environment variables"
                );
            }

            // Encrypt credentials with tenant-specific key
            this.credentials = encryptCredentials(
                this.credentials,
                masterKey,
                salt,
                this.tenantId.toString()
            );
        } catch (error) {
            console.error("Encryption failed:", error);
            throw toError(error);
        }
    }
});

// Encryption middleware for update operations (updateOne, findOneAndUpdate, etc.)
MerchantAccountSchema.pre(
    ["updateOne", "findOneAndUpdate", "updateMany"],
    async function () {
        try {
            prepareCredentialUpdate(this.getUpdate(), this.getFilter());
        } catch (error) {
            throw toError(error);
        }
        // No update.$set (after lifting top-level credential keys): nothing below applies.
        const $set = readCredentialUpdateSet(this.getUpdate());
        if (!$set) return;

        // Check for EITHER full credentials object OR flattened credential fields
        let hasCredentialUpdate = false;
        let credentialsToEncrypt: object = {};

        // Case 1: Full credentials object (update.$set.credentials)
        if ($set.credentials) {
            const credentials = $set.credentials;
            if (
                credentials &&
                Object.keys(credentials).length > 0 &&
                !isEncrypted(credentials)
            ) {
                hasCredentialUpdate = true;
                credentialsToEncrypt = toCredentialsObject(credentials);
            }
        }

        // Case 2: Flattened credentials (update.$set["credentials.pp_client_id"])
        if (!hasCredentialUpdate) {
            const flattenedCreds: Record<string, unknown> = {};
            let hasAnyCredField = false;

            for (const key in $set) {
                if (key.startsWith("credentials.")) {
                    const credKey = key.replace("credentials.", "");
                    flattenedCreds[credKey] = $set[key];
                    hasAnyCredField = true;
                }
            }

            if (hasAnyCredField) {
                // Fetch existing credentials and merge
                const filter = this.getFilter();
                const existingDoc = await readStoredCredentialRow(this.model, filter, this.getOptions().session);

                if (existingDoc) {
                    // Decrypt existing if encrypted
                    let existingCreds = readProperty(existingDoc, "credentials");
                    if (
                        typeof existingCreds === "string" &&
                        isEncrypted(existingCreds)
                    ) {
                        const keys = getPaymentEncryptionKeys();
                        const masterKey = keys?.key;
                        const salt = keys?.salt;
                        if (masterKey && salt) {
                            const decrypted = decryptCredentials(
                                existingCreds,
                                masterKey,
                                salt,
                                callToString(readProperty(existingDoc, "tenantId"))
                            );
                            // Typing every credential again repairs the account in place: nothing old is lost.
                            if (!isCompleteCredentialSet(readProperty(existingDoc, "provider"), flattenedCreds)) {
                                assertCredentialsDecrypted(decrypted, "errors.merchantCredentialsUnreadable");
                            }
                            existingCreds = decrypted;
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
                    for (const key in $set) {
                        if (key.startsWith("credentials.")) {
                            delete $set[key];
                        }
                    }
                }
            }
        }

        // Encrypt if needed
        if (hasCredentialUpdate) {
            try {
                const keys = getPaymentEncryptionKeys();
                const masterKey = keys?.key;
                const salt = keys?.salt;

                if (!masterKey || !salt) {
                    throw new Error(
                        "Missing encryption keys in environment variables"
                    );
                }

                // Get tenantId
                let tenantId: string;
                if ($set.tenantId) {
                    tenantId = callToString($set.tenantId);
                } else {
                    const filter = this.getFilter();
                    const existingDoc: unknown = await this.model
                        .findOne(filter)
                        .select("tenantId");

                    const storedTenantId = readProperty(existingDoc, "tenantId");
                    if (!storedTenantId) {
                        throw new Error(
                            "Could not find document or tenantId for credential encryption"
                        );
                    }
                    tenantId = callToString(storedTenantId);
                }

                // Encrypt merged credentials
                const encrypted = encryptCredentials(
                    credentialsToEncrypt,
                    masterKey,
                    salt,
                    tenantId
                );

                // Set encrypted value (replaces all credential fields)
                $set.credentials = encrypted;
            } catch (error) {
                console.error("Encryption failed during update:", error);
                throw toError(error);
            }
        }
    }
);

// Decryption middleware for find operations
MerchantAccountSchema.post(
    ["find", "findOne", "findOneAndUpdate"],
    function (docs: unknown) {
        const decrypt = (doc: unknown) => {
            if (
                isRecord(doc) &&
                typeof doc.credentials === "string" &&
                isEncrypted(doc.credentials)
            ) {
                try {
                    const keys = getPaymentEncryptionKeys();
                    const masterKey = keys?.key;
                    const salt = keys?.salt;

                    if (masterKey && salt) {
                        doc.credentials = decryptCredentials(
                            doc.credentials,
                            masterKey,
                            salt,
                            callToString(doc.tenantId)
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

const MerchantAccountModel: Model<InferSchemaType<typeof MerchantAccountSchema>> =
    models.MerchantAccount || model("MerchantAccount", MerchantAccountSchema);

export default MerchantAccountModel;

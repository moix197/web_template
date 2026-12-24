import { Schema, model, models, Types, type InferSchemaType, type Model } from "mongoose";
import {
    encryptCredentials,
    decryptCredentials,
    isEncrypted,
    ConnectionStatusValues,
    IntegrationSyncStatusValues,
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
EmailIntegrationSchema.pre("save", function () {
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
                throw new Error("Missing encryption keys in environment variables");
            }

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

// Encryption middleware for update operations
EmailIntegrationSchema.pre(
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

        if ($set.credentials) {
            const credentials = $set.credentials;
            if (
                credentials &&
                Object.keys(credentials).length > 0 &&
                !isEncrypted(credentials)
            ) {
                try {
                    const keys = getPaymentEncryptionKeys();
                    const masterKey = keys?.key;
                    const salt = keys?.salt;

                    if (!masterKey || !salt) {
                        throw new Error("Missing encryption keys in environment variables");
                    }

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

                    $set.credentials = encryptCredentials(
                        toCredentialsObject(credentials),
                        masterKey,
                        salt,
                        tenantId
                    );
                } catch (error) {
                    console.error("Encryption failed during update:", error);
                    throw toError(error);
                }
            }
        }

        // Case 2: Flattened credentials (e.g. "credentials.accessToken")
        const flattenedCreds: Record<string, unknown> = {};
        let hasAnyCredField = false;

        for (const key in $set) {
            if (key.startsWith("credentials.")) {
                flattenedCreds[key.replace("credentials.", "")] = $set[key];
                hasAnyCredField = true;
            }
        }

        if (hasAnyCredField) {
            const filter = this.getFilter();
            const existingDoc = await readStoredCredentialRow(this.model, filter, this.getOptions().session);

            if (existingDoc) {
                const storedTenantId = readProperty(existingDoc, "tenantId");
                let existingCreds = readProperty(existingDoc, "credentials");
                if (typeof existingCreds === "string" && isEncrypted(existingCreds)) {
                    const keys = getPaymentEncryptionKeys();
                    const masterKey = keys?.key;
                    const salt = keys?.salt;
                    if (masterKey && salt) {
                        const decrypted = decryptCredentials(existingCreds, masterKey, salt, callToString(storedTenantId));
                        assertCredentialsDecrypted(decrypted, "errors.emailCredentialsUnreadable");
                        existingCreds = decrypted;
                    }
                }
                const merged = { ...(typeof existingCreds === "object" ? existingCreds : {}), ...flattenedCreds };

                for (const key in $set) {
                    if (key.startsWith("credentials.")) delete $set[key];
                }

                const keys = getPaymentEncryptionKeys();
                const masterKey = keys?.key;
                const salt = keys?.salt;
                if (!masterKey || !salt) throw new Error("Missing encryption keys in environment variables");
                const tenantSource = storedTenantId ?? $set.tenantId;
                const tenantId = tenantSource == null ? undefined : callToString(tenantSource);
                if (!tenantId) throw new Error("Could not find tenantId for credential encryption");
                $set.credentials = encryptCredentials(merged, masterKey, salt, tenantId);
            }
        }
    }
);

// Decryption middleware for find operations
EmailIntegrationSchema.post(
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

const EmailIntegrationModel: Model<InferSchemaType<typeof EmailIntegrationSchema>> =
    models.EmailIntegration || model("EmailIntegration", EmailIntegrationSchema);

export default EmailIntegrationModel;

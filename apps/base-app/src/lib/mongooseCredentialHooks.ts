// Typed reads for the credential-encryption middleware of the MerchantAccounts
// and EmailIntegration models (`this.getUpdate()` and thrown errors).
import { encryptCredentials, isEncrypted, isRecord } from "@moix197/helpers";
import { getPaymentEncryptionKeys } from "@moix197/helpers/src/server/appSecrets";
import { idToString, isObjectIdString } from "@moix197/helpers/src/objectId";
import { PUBLIC_HTTP_ERROR_BRAND } from "@moix197/next-server/src/api/handlers/publicHttpError";
import type { ClientSession, Model, QueryFilter } from "mongoose";

function isCredentialPath(key: string): boolean {
    return key === "credentials" || key.startsWith("credentials.");
}

/**
 * The `$set` object of a query middleware's update document, if it has one.
 * Top-level (operator-less) `credentials` / `credentials.*` keys are moved
 * into `$set` first (created if missing), so the encryption below sees every
 * credential write: Mongoose would otherwise cast them into `$set` after the
 * hook, i.e. store them in plaintext.
 */
export function readCredentialUpdateSet(update: unknown): Record<string, unknown> | undefined {
    if (!isRecord(update)) return undefined;
    const topLevelKeys = Object.keys(update).filter(isCredentialPath);
    if (topLevelKeys.length > 0) {
        const existing = update.$set;
        const set: Record<string, unknown> = isRecord(existing) ? existing : {};
        for (const key of topLevelKeys) {
            set[key] = update[key];
            delete update[key];
        }
        update.$set = set;
    }
    const set = update.$set;
    return isRecord(set) ? set : undefined;
}

/** Normalises a thrown value to an `Error`; these hooks only ever throw `Error`s. */
export function toError(error: unknown): Error {
    return error instanceof Error ? error : new Error(String(error));
}

/**
 * Credentials as `encryptCredentials` takes them: objects pass through as-is,
 * a (non-empty) string is boxed, which keeps its `Object.keys` and
 * `JSON.stringify` results. Callers only pass truthy values.
 */
export function toCredentialsObject(credentials: unknown): object {
    const boxed: object = Object(credentials);
    return boxed;
}

/**
 * The stored row an update targets, read past the model's find hooks: those
 * decrypt `credentials`, answering {} under a wrong key, which hides from the
 * merge that a ciphertext is about to be overwritten.
 */
export async function readStoredCredentialRow<T>(
    model: Model<T>,
    filter: QueryFilter<T>,
    session: ClientSession | null | undefined,
): Promise<unknown> {
    const query = model.findOne(filter);
    query.cast(model); // The driver does not cast id strings.
    const conditions: Record<string, unknown> = { ...query.getFilter() };
    return model.collection.findOne(conditions, {
        projection: { credentials: 1, tenantId: 1, provider: 1 },
        ...(session ? { session } : {}),
    });
}

type CredentialsUnreadableKey = "errors.merchantCredentialsUnreadable" | "errors.emailCredentialsUnreadable";

/**
 * Branded instead of a `UserFacingError`: mongoose keeps the first registered
 * model, maybe from another server bundle, whose classes fail `instanceof`.
 */
class CredentialsUnreadableError extends Error {
    readonly [PUBLIC_HTTP_ERROR_BRAND] = true as const;
    readonly expose = true;
    readonly statusCode = 409;

    constructor(readonly translationKey: CredentialsUnreadableKey) {
        super("Stored credentials can't be decrypted");
        this.name = "CredentialsUnreadableError";
    }
}

/**
 * `decryptCredentials` answers {} when the key is wrong: merging a single new
 * value into that would drop the other stored credentials. Throws instead.
 */
export function assertCredentialsDecrypted(
    decrypted: object,
    messageKey: CredentialsUnreadableKey,
): void {
    if (Object.keys(decrypted).length > 0) return;
    console.error("Stored credentials can't be decrypted: the encryption key changed (PAYMENT_ENCRYPTION_KEY/SALT or APP_SECRET)");
    throw new CredentialsUnreadableError(messageKey);
}

const CREDENTIAL_REFERENCE = /^\$?credentials(\.|$)/;

/** Whether any key or string inside `value` names the credentials path. */
function referencesCredentials(value: unknown): boolean {
    if (typeof value === "string") return CREDENTIAL_REFERENCE.test(value);
    if (Array.isArray(value)) return value.some(referencesCredentials);
    if (!isRecord(value)) return false;
    return Object.entries(value).some(([key, inner]) => CREDENTIAL_REFERENCE.test(key) || referencesCredentials(inner));
}

/** Encrypts with the payment encryption pair (explicit or APP_SECRET-derived) under the tenant's derived key. */
function encryptForTenant(credentials: object, tenantId: string): string {
    const keys = getPaymentEncryptionKeys();
    if (!keys) throw new Error("Missing encryption keys in environment variables");
    return encryptCredentials(credentials, keys.key, keys.salt, tenantId);
}

/** `$setOnInsert.credentials` encrypted in place, with the inserted row's tenant. */
function encryptSetOnInsertCredentials(update: Record<string, unknown>, filter: unknown): void {
    const onInsert = update.$setOnInsert;
    if (!isRecord(onInsert)) return;
    if (Object.keys(onInsert).some((key) => key.startsWith("credentials."))) {
        throw new Error("$setOnInsert cannot set single credential keys; set the whole credentials object");
    }
    const credentials = onInsert.credentials;
    if (!credentials || isEncrypted(credentials) || Object.keys(credentials).length === 0) return;
    const set = isRecord(update.$set) ? update.$set : {};
    const tenantSource = onInsert.tenantId ?? set.tenantId ?? (isRecord(filter) ? filter.tenantId : undefined);
    const tenantId = idToString(tenantSource);
    if (!isObjectIdString(tenantId)) throw new Error("Could not find tenantId for credential encryption");
    onInsert.credentials = encryptForTenant(toCredentialsObject(credentials), tenantId);
}

/**
 * Update shapes the `$set`-based encryption does not cover: `$setOnInsert`
 * credentials are encrypted here; a pipeline (array) update that touches
 * credentials is refused, since its values are computed server-side and
 * cannot be encrypted. Throws; call before `readCredentialUpdateSet`.
 */
export function prepareCredentialUpdate(update: unknown, filter: unknown): void {
    if (Array.isArray(update)) {
        if (referencesCredentials(update)) {
            throw new Error("Pipeline updates cannot write credentials (they cannot be encrypted); use $set");
        }
        return;
    }
    if (isRecord(update)) encryptSetOnInsertCredentials(update, filter);
}

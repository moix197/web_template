// Typed reads for the credential-encryption middleware of the MerchantAccounts
// and EmailIntegration models (`this.getUpdate()` and `next(error)`).
import { isRecord } from "@moix197/helpers";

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

/** What a middleware `next(error)` accepts; these hooks only ever throw `Error`s. */
export function toCallbackError(error: unknown): Error {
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

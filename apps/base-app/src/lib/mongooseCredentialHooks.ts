// Typed reads for the credential-encryption middleware of the MerchantAccounts
// and EmailIntegration models (`this.getUpdate()` and `next(error)`).
import { isRecord } from "@moix197/helpers";

/** The `$set` object of a query middleware's update document, if it has one. */
export function readUpdateSet(update: unknown): Record<string, unknown> | undefined {
    if (!isRecord(update)) return undefined;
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

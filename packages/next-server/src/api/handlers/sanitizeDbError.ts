import { serverT } from "@moix197/i18n/server";
import { UserFacingError } from "./UserFacingError";
import { isPublicHttpError } from "./publicHttpError";

// Parallel detection logic exists in resolveErrorStatus.ts (maps errors → HTTP status codes).
// When adding a new error type here, update resolveErrorStatus.ts as well.

const CONNECTION_PATTERNS = /ECONNREFUSED|ETIMEDOUT|topology/i;

/**
 * Converts a thrown error into a user-safe `{ err, message, statusCode }` object.
 *
 * Translation rules:
 * - `UserFacingError` with `.translationKey` → translated via `serverT(key, args, locale)`.
 * - `UserFacingError` without `.translationKey` (legacy string variant) → `.message` passed through unchanged.
 * - Known DB error patterns (E11000, ValidationError, CastError, connection) → translated fallback strings.
 * - Unknown error → translated generic fallback.
 *
 * The `locale` parameter is always passed explicitly (no ALS read inside this function),
 * so it can be used both inside and outside an ALS context without side-effects.
 *
 * @param error  - The caught error value
 * @param locale - The resolved locale for the current request (e.g. `"es"`, `"en"`)
 */
export function sanitizeDbError(
    error: unknown,
    locale: string,
): { err: true; message: string; statusCode: number; code?: string } {
    if (error instanceof UserFacingError) {
        if (error.translationKey) {
            return {
                err: true,
                message: serverT(error.translationKey, error.translationArgs, locale),
                statusCode: error.statusCode,
            };
        }
        // Legacy string variant — pass through the English message unchanged
        return {
            err: true,
            message: error.message,
            statusCode: error.statusCode,
        };
    }

    if (isPublicHttpError(error)) {
        return {
            err: true,
            message: error.translationKey ? serverT(error.translationKey, {}, locale) : error.message,
            statusCode: error.statusCode,
            ...(error.code ? { code: error.code } : {}),
        };
    }

    if (error && typeof error === "object") {
        const err = error as {
            code?: number;
            name?: string;
            message?: string;
            errors?: Record<string, unknown>;
        };

        if (err.code === 11000 || (err.message && /E11000/.test(err.message))) {
            return {
                err: true,
                message: serverT("errors.duplicateEntry", {}, locale),
                statusCode: 409,
            };
        }

        if (err.name === "ValidationError") {
            return {
                err: true,
                message: serverT("errors.validationError", {}, locale),
                statusCode: 400,
            };
        }

        if (err.name === "CastError") {
            return {
                err: true,
                message: serverT("errors.invalidId", {}, locale),
                statusCode: 400,
            };
        }

        if (err.message && CONNECTION_PATTERNS.test(err.message)) {
            return {
                err: true,
                message: serverT("errors.connectionError", {}, locale),
                statusCode: 503,
            };
        }
    }

    return {
        err: true,
        message: serverT("errors.unexpectedError", {}, locale),
        statusCode: 500,
    };
}

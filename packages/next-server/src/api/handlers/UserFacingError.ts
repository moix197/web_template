interface UserFacingErrorOptions {
    /** Translation key into `uiStrings`, e.g. `"errors.itemIdRequired"` */
    key: string;
    /** Optional interpolation variables for the translated string */
    args?: Record<string, unknown>;
    /** HTTP status code to return (defaults to 400) */
    statusCode?: number;
    /**
     * Optional stable machine-readable code, echoed as `code` in the
     * `{ err: true, message, code }` response so clients can branch on it
     * (e.g. `"session_invalid"` → sign out).
     */
    code?: string;
}

/**
 * Error class for user-facing API errors.
 *
 * Two constructor signatures are supported:
 *
 * **Key variant (preferred)** — pass a translation key so the message is
 * automatically localised by `sanitizeDbError`:
 * ```ts
 * throw new UserFacingError({ key: "errors.itemIdRequired", statusCode: 400 });
 * ```
 *
 * **Legacy string variant (deprecated)** — pass a plain English message:
 * ```ts
 * throw new UserFacingError("Item ID is required", 400);
 * ```
 * The legacy variant continues to work unchanged; it is kept for the
 * migration period while existing call sites are updated to use translation keys.
 * New call sites should always use the key variant.
 */
export class UserFacingError extends Error {
    statusCode: number;
    /**
     * Set by the key-variant constructor. `sanitizeDbError` checks this field
     * to decide whether to translate the error or pass through the raw `.message`.
     */
    translationKey?: string;
    /** Interpolation variables for the translation key, if any. */
    translationArgs?: Record<string, unknown>;
    /** Stable machine-readable code echoed in the error response, if any. */
    code?: string;

    constructor(options: UserFacingErrorOptions);
    /** @deprecated Use the `{ key, statusCode? }` object variant instead. */
    constructor(message: string, statusCode?: number);
    constructor(
        optionsOrMessage: UserFacingErrorOptions | string,
        statusCode?: number,
    ) {
        if (typeof optionsOrMessage === "object") {
            // Key variant
            super("");
            this.translationKey = optionsOrMessage.key;
            this.translationArgs = optionsOrMessage.args;
            this.statusCode = optionsOrMessage.statusCode ?? 400;
            this.code = optionsOrMessage.code;
        } else {
            // Legacy string variant
            super(optionsOrMessage);
            this.statusCode = statusCode ?? 400;
        }
        this.name = "UserFacingError";
    }
}

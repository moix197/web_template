interface UserFacingErrorOptions {
    /** Translation key into `uiStrings`, e.g. `"errors.itemIdRequired"` */
    key: string;
    /** Optional interpolation variables for the translated string */
    args?: Record<string, unknown>;
    /** HTTP status code to return (defaults to 400) */
    statusCode?: number;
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
        } else {
            // Legacy string variant
            super(optionsOrMessage);
            this.statusCode = statusCode ?? 400;
        }
        this.name = "UserFacingError";
    }
}

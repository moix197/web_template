import { PUBLIC_HTTP_ERROR_BRAND } from "./publicHttpErrorBrand";

/**
 * A signed-in user lacks the required role or permission. A branded
 * next-server "public HTTP error": answered as HTTP 403
 * `{ err, message, code: "forbidden" }`. Never the 401 `session_invalid`
 * contract, so a refusal does not sign the user out. With a `translationKey`
 * (`uiStrings`) the answer is in the person's language; without one the English
 * message is passed through unchanged.
 */
export class ForbiddenError extends Error {
    readonly [PUBLIC_HTTP_ERROR_BRAND] = true as const;
    readonly expose = true;
    readonly statusCode = 403;
    readonly code = "forbidden";

    constructor(message: string, readonly translationKey?: string) {
        super(message);
        this.name = "ForbiddenError";
    }
}

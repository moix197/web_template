/**
 * Duck-typed "public HTTP error" (the `http-errors` `expose` convention) for
 * packages that must not import next-server at runtime (it pulls Node-only
 * modules into client bundles), e.g. `@moix197/auth`'s SessionRejectedError.
 * `apiHandler` / `composeMiddleware` answer it with `statusCode` and
 * `{ err: true, message, code? }`, translating `translationKey` when present.
 */
export interface PublicHttpErrorLike {
    expose: true;
    statusCode: number;
    message: string;
    /** Stable machine-readable code echoed in the response body. */
    code?: string;
    /** `uiStrings` key used for the response message instead of `message`. */
    translationKey?: string;
}

export function isPublicHttpError(error: unknown): error is PublicHttpErrorLike {
    if (!error || typeof error !== "object") return false;
    const e = error as Partial<PublicHttpErrorLike>;
    return (
        e.expose === true &&
        typeof e.statusCode === "number" &&
        e.statusCode >= 400 &&
        e.statusCode < 600 &&
        (e.code === undefined || typeof e.code === "string")
    );
}

/**
 * Branded "public HTTP error" for packages that must not import next-server
 * at runtime (it pulls Node-only modules into client bundles), e.g.
 * `@moix197/auth`'s SessionRejectedError. `apiHandler` / `composeMiddleware`
 * answer it with `statusCode` and `{ err: true, message, code? }`,
 * translating `translationKey` when present.
 *
 * Only errors carrying `PUBLIC_HTTP_ERROR_BRAND` qualify: third-party errors
 * that follow the `http-errors` `expose` convention keep their message
 * internal. The brand is a registry symbol (`Symbol.for`), so it matches
 * across bundles and duplicated module copies; producers that cannot import
 * this module use `Symbol.for(PUBLIC_HTTP_ERROR_BRAND_KEY)` directly.
 */
export const PUBLIC_HTTP_ERROR_BRAND_KEY = "@moix197/next-server/publicHttpError";
export const PUBLIC_HTTP_ERROR_BRAND: unique symbol = Symbol.for(PUBLIC_HTTP_ERROR_BRAND_KEY);

export interface PublicHttpErrorLike {
    readonly [PUBLIC_HTTP_ERROR_BRAND]: true;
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
        e[PUBLIC_HTTP_ERROR_BRAND] === true &&
        e.expose === true &&
        typeof e.statusCode === "number" &&
        e.statusCode >= 400 &&
        e.statusCode < 600 &&
        (e.code === undefined || typeof e.code === "string")
    );
}

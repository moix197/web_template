// next-server's PUBLIC_HTTP_ERROR_BRAND (registry symbol, same key): the
// client-reachable auth modules must not import the next-server entry point,
// which pulls Node-only modules into client bundles.
export const PUBLIC_HTTP_ERROR_BRAND = Symbol.for("@moix197/next-server/publicHttpError");

export { apiHandler } from "./src/api/handlers/handler";
export { UserFacingError } from "./src/api/handlers/UserFacingError";
export { sanitizeDbError } from "./src/api/handlers/sanitizeDbError";
export { resolveErrorStatus } from "./src/api/handlers/resolveErrorStatus";
export { isPublicHttpError, PUBLIC_HTTP_ERROR_BRAND, PUBLIC_HTTP_ERROR_BRAND_KEY } from "./src/api/handlers/publicHttpError";
export type { PublicHttpErrorLike } from "./src/api/handlers/publicHttpError";
export { refreshLocaleFromUserPreferences } from "./src/api/handlers/refreshLocaleFromUserPreferences";

// Middleware framework
export {
    getRequestContext,
    tryGetRequestContext,
    runWithRequestContext,
} from "./src/middleware/context";
export { runMiddlewareChain } from "./src/middleware/runner";
export type { RunMiddlewareChainArgs } from "./src/middleware/runner";
export { composeMiddleware } from "./src/middleware/compose";
export type { ComposeMiddlewareArgs } from "./src/middleware/compose";
export { requestId } from "./src/middleware/builtin/requestId";
export { bodyParse, DEFAULT_JSON_MAX_BYTES, resolveJsonMaxBytes } from "./src/middleware/builtin/bodyParse";
export type {
    RequestContext,
    MiddlewareModule,
    RouteConfig,
    BodyParseConfig,
    AuthConfig,
    ObservabilityConfig,
    PermissionsResolver,
    TenantIdResolver,
    TenantRolesResolver,
} from "./src/middleware/types";

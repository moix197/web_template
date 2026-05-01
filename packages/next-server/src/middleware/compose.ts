import { NextResponse } from "next/server";
import { resolveErrorStatus } from "../api/handlers/resolveErrorStatus";
import { sanitizeDbError } from "../api/handlers/sanitizeDbError";
import { bodyParse } from "./builtin/bodyParse";
import { requestId } from "./builtin/requestId";
import { runMiddlewareChain } from "./runner";
import type {
    MiddlewareModule,
    RequestContext,
    RouteConfig,
} from "./types";

/**
 * Composes a per-route handler that runs inside the middleware chain
 * when `routeConfig` activates at least one module, and bypasses the
 * chain entirely otherwise.
 *
 * Why `dispatch` runs INSIDE the chain (not the other way around):
 * `dispatch` is typically the `apiHandler`-wrapped route handler, which
 * always returns a `Response` (success envelope on success, error
 * envelope on user-handler throws). When that `Response` is the runner's
 * handler result, `requestId.after` can stamp `X-Request-Id` on it
 * uniformly — no `apiHandler` modification needed. This is the
 * resolution for review finding M3 in Phase 2.
 *
 * Throws originating in `before` hooks (e.g., a future `authMiddleware`
 * rejecting an unauthorized request) bypass `apiHandler`'s try/catch
 * because `apiHandler` runs inside the chain handler. This composer
 * mirrors `apiHandler`'s envelope so those throws still produce the
 * standard `{ err: true, message }` response shape.
 */
export interface ComposeMiddlewareArgs {
    /**
     * Inner handler to run as the chain's terminal step. Typically the
     * return value of `apiHandler({ GET, POST, ... })` — guaranteed to
     * return a `Response`.
     */
    dispatch: (req: Request) => Promise<Response>;
    /** Per-route config. Omit or pass `{}` for zero-behavior-change. */
    routeConfig?: RouteConfig;
}

/**
 * Builds the wrapped Next.js route handler. The returned function has
 * the same `(req: Request) => Promise<Response>` shape as the result
 * of `apiHandler`, so it slots into Next.js's route export contract
 * unchanged.
 */
export function composeMiddleware({
    dispatch,
    routeConfig,
}: ComposeMiddlewareArgs): (req: Request) => Promise<Response> {
    return async (req: Request) => {
        // Kill switch — bypass the framework entirely. Even when a
        // `routeConfig` is provided, the chain does not run; the
        // `dispatch` runs as-if there were no framework. Single-env-var
        // emergency rollback without a redeploy.
        if (process.env.MIDDLEWARE_ENABLED === "false") {
            return dispatch(req);
        }

        const modules = buildModuleList(routeConfig);

        // Default zero-behavior-change path: no `routeConfig` keys
        // populated → no modules → no ALS scope, no chain runner.
        // The `dispatch` is invoked exactly as before.
        if (modules.length === 0) {
            return dispatch(req);
        }

        // Capture the per-request `RequestContext` reference so the
        // outer catch can stamp `X-Request-Id` when a `before` hook
        // throws (the runner's `after` pass — and thus `requestId.after`
        // — does not run on `before` throws). The capture module sits
        // first; subsequent modules mutate `ctx.requestId` in-place,
        // and the captured reference observes those mutations.
        let capturedCtx: RequestContext | undefined;
        const capture: MiddlewareModule = {
            name: "_capture",
            before(ctx) {
                capturedCtx = ctx;
            },
        };

        try {
            return (await runMiddlewareChain({
                modules: [capture, ...modules],
                configs: buildConfigs(routeConfig),
                handler: async (innerReq) => dispatch(innerReq),
                req,
            })) as Response;
        } catch (error) {
            console.error("[compose] chain error", error);
            const response = NextResponse.json(
                {
                    err: true,
                    message: sanitizeDbError(error),
                },
                { status: resolveErrorStatus(error) }
            );
            // X-Request-Id is normally stamped by `requestId.after`, but
            // the `after` pass does not run when a `before` hook throws.
            // Stamp from the captured ctx (common case) or fall back to a
            // fresh UUID so every error envelope carries a request id —
            // even if the runner fails to enter the ALS scope before
            // `_capture.before` ever ran.
            const headerVal = capturedCtx?.requestId ?? crypto.randomUUID();
            try {
                response.headers.set("X-Request-Id", headerVal);
            } catch {
                // headers may be immutable on some Response variants
            }
            return response;
        }
    };
}

/**
 * Decides which built-in and configured modules to run for this route.
 *
 * Returns `[]` when `routeConfig` is absent or has no populated keys —
 * the runner is then bypassed entirely, preserving exact pre-framework
 * behavior for un-migrated routes.
 *
 * Returns `[requestId, bodyParse, ...configured]` otherwise. The two
 * built-ins are prepended so every routed-via-framework request gets a
 * request id and a parsed body. Configured modules are appended in a
 * canonical order (auth → rateLimit → usageLimit → audit → observability)
 * — Phase 3 ships only the built-ins; the configured slots become live
 * as their modules land in later phases.
 */
function buildModuleList(routeConfig?: RouteConfig): MiddlewareModule<any>[] {
    if (!routeConfig) return [];

    const hasConfiguredModule =
        routeConfig.auth != null ||
        routeConfig.rateLimit != null ||
        routeConfig.usageLimit != null ||
        routeConfig.audit != null ||
        routeConfig.observability != null;

    if (!hasConfiguredModule) return [];

    return [requestId, bodyParse];
    // Phase 4+: append additional modules here as they ship, e.g.:
    //   if (routeConfig.auth)        modules.push(authMiddleware);
    //   if (routeConfig.rateLimit)   modules.push(rateLimitMiddleware);
    //   if (routeConfig.usageLimit)  modules.push(usageLimitMiddleware);
    //   if (routeConfig.audit)       modules.push(auditMiddleware);
    //   if (routeConfig.observability) modules.push(observabilityMiddleware);
}

/**
 * Maps `RouteConfig` to the per-module config record consumed by the
 * runner. Each module looks itself up by name, so this is a stable
 * 1:1 mapping.
 */
function buildConfigs(routeConfig?: RouteConfig): Record<string, unknown> {
    if (!routeConfig) return {};
    return {
        auth: routeConfig.auth,
        rateLimit: routeConfig.rateLimit,
        usageLimit: routeConfig.usageLimit,
        audit: routeConfig.audit,
        observability: routeConfig.observability,
    };
}

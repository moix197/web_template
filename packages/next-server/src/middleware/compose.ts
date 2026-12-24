import { NextResponse } from "next/server";
import { parseAcceptLanguage } from "@moix197/i18n/server";
import { resolveErrorStatus } from "../api/handlers/resolveErrorStatus";
import { sanitizeDbError } from "../api/handlers/sanitizeDbError";
import { toErrorBody } from "../api/handlers/toErrorBody";
import { bodyParse, capRequestBodyFor } from "./builtin/bodyParse";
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
    /**
     * Configured modules supplied by the host app, appended in
     * registration order after the built-ins (`requestId`, `bodyParse`).
     *
     * `next-server` cannot import concrete modules like `authMiddleware`
     * (that would invert the package dependency — auth lives in
     * `@moix197/auth`, not in this package). Instead, the host app
     * (`customApiHandler`) decides which configured modules to attach
     * based on `routeConfig` keys and passes them here.
     *
     * Each module's `cfg` is looked up by its `name` against
     * `routeConfig` (e.g. an `authMiddleware` named `"auth"` reads its
     * config from `routeConfig.auth`).
     */
    extraModules?: MiddlewareModule[];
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
    extraModules,
}: ComposeMiddlewareArgs): (req: Request) => Promise<Response> {
    return async (req: Request) => {
        // Kill switch — bypass the framework entirely. Even when a
        // `routeConfig` is provided, the chain does not run; the
        // `dispatch` runs as-if there were no framework. Single-env-var
        // emergency rollback without a redeploy.
        if (process.env.MIDDLEWARE_ENABLED === "false") {
            return dispatchWithCappedBody(dispatch, req, routeConfig);
        }

        const modules = buildModuleList(routeConfig, extraModules);

        // Default zero-behavior-change path: no `routeConfig` keys
        // populated → no modules → no ALS scope, no chain runner.
        // The `dispatch` is invoked exactly as before.
        if (modules.length === 0) {
            return dispatchWithCappedBody(dispatch, req, routeConfig);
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
            return await runMiddlewareChain<Response>({
                modules: [capture, ...modules],
                configs: buildConfigs(routeConfig),
                handler: async (innerReq) => dispatch(innerReq),
                req,
            });
        } catch (error) {
            console.error("[compose] chain error", error);
            const response = NextResponse.json(
                {
                    err: true,
                    ...toErrorBody(sanitizeDbError(error, headerLocale(req))),
                },
                { status: resolveErrorStatus(error) }
            );
            // Merge any extra headers carried by UserFacingError subclasses
            // (e.g. RateLimitError.headers) BEFORE stamping X-Request-Id so
            // the framework's request id is always the last writer and cannot
            // be overwritten by caller-supplied headers.
            if (error != null && typeof error === "object" && "headers" in error) {
                const extraHeaders: unknown = error.headers;
                try {
                    if (extraHeaders instanceof Headers) {
                        extraHeaders.forEach((value: string, key: string) => {
                            response.headers.set(key, value);
                        });
                    } else if (extraHeaders !== null && typeof extraHeaders === "object") {
                        // Unchecked: values are not verified as strings; Headers.set coerces them (errors swallowed below).
                        for (const [key, value] of Object.entries(extraHeaders as Record<string, string>)) {
                            response.headers.set(key, value);
                        }
                    }
                } catch {
                    // headers may be immutable on some Response variants
                }
            }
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

/** Errors raised outside `apiHandler` have no request locale in ALS yet: read the header as it does. */
function headerLocale(req: Request): string {
    return parseAcceptLanguage(req.headers.get("accept-language") ?? "");
}

/**
 * The chain-less paths (no populated routeConfig, kill switch) still cap the
 * body: the handler gets a capped request, a declared oversize is 413 here,
 * and a streamed overrun surfaces as 413 from `dispatch` (apiHandler maps the
 * branded `BodyTooLargeError`). The cap never depends on route config.
 */
async function dispatchWithCappedBody(
    dispatch: (req: Request) => Promise<Response>,
    req: Request,
    routeConfig: RouteConfig | undefined,
): Promise<Response> {
    let capped: Request;
    try {
        capped = capRequestBodyFor(req, routeConfig?.bodyParse);
    } catch (error) {
        return NextResponse.json(
            { err: true, ...toErrorBody(sanitizeDbError(error, headerLocale(req))) },
            { status: resolveErrorStatus(error) },
        );
    }
    return dispatch(capped);
}

/**
 * Decides which built-in and configured modules to run for this route.
 *
 * Returns `[]` when `routeConfig` is absent or has no populated keys —
 * the runner is then bypassed entirely, preserving exact pre-framework
 * behavior for un-migrated routes.
 *
 * Returns `[requestId, bodyParse, ...extraModules]` otherwise. The two
 * built-ins are prepended so every routed-via-framework request gets a
 * request id and a parsed body. Host-app-supplied configured modules
 * (`extraModules`) are appended in caller-registration order, which by
 * convention follows the canonical sequence:
 * auth → rateLimit → usageLimit → audit → observability.
 *
 * Activation rule (preserved from Phase 3): the chain runs whenever any
 * `routeConfig` key is populated, regardless of whether a module is
 * registered for it. This means a `routeConfig` with only future-Phase
 * keys (e.g. `rateLimit` before its module ships) still gets
 * `requestId`/`bodyParse` — but no behavior past those built-ins. The
 * trade-off keeps the existing Phase 3 contract stable while letting
 * downstream phases register their modules incrementally.
 */
function buildModuleList(
    routeConfig?: RouteConfig,
    extraModules?: MiddlewareModule[]
): MiddlewareModule[] {
    if (!routeConfig) return [];

    const hasConfiguredModule =
        routeConfig.auth != null ||
        routeConfig.rateLimit != null ||
        routeConfig.usageLimit != null ||
        routeConfig.audit != null ||
        routeConfig.observability != null;

    if (!hasConfiguredModule) return [];

    return [requestId, bodyParse, ...(extraModules ?? [])];
}

/**
 * Maps `RouteConfig` to the per-module config record consumed by the
 * runner. Each module looks itself up by name, so this is a stable
 * 1:1 mapping.
 */
function buildConfigs(routeConfig?: RouteConfig): Record<string, unknown> {
    if (!routeConfig) return {};
    return {
        bodyParse: routeConfig.bodyParse,
        auth: routeConfig.auth,
        rateLimit: routeConfig.rateLimit,
        usageLimit: routeConfig.usageLimit,
        audit: routeConfig.audit,
        observability: routeConfig.observability,
    };
}

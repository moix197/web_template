// lib/customApiHandler.ts
import {
    apiHandler,
    composeMiddleware,
    tryGetRequestContext,
} from "@moix197/next-server";
import type { RequestContext, RouteConfig } from "@moix197/next-server";
import { setupAuth } from "@/config/setupAuth";
import { setupFileExplorer } from "@/config/setupFileExplorer";
import { setupMailer } from "@/config/setupMailer";

/**
 * Route handlers may declare either signature:
 *   - `(req)`           — legacy; same as before the middleware framework
 *   - `(req, ctx)`      — new; receives the per-request `RequestContext`
 *
 * Arity is detected via `fn.length`. Handlers using the new signature on
 * routes that do not register a `routeConfig` (or run with the kill
 * switch) receive `undefined` for `ctx`, since no ALS scope is entered.
 *
 * Gotcha: `Function.length` excludes parameters with defaults or rest.
 * A handler declared as `(req, ctx = undefined)` reports length 1 and
 * is treated as legacy — `ctx` will never be passed despite being
 * declared. Either omit the default, destructure
 * (`(req, { userToken })` counts as 2), or read context via
 * `getRequestContext()` directly inside the handler body.
 */
type HandlerFunction = (
    req: Request,
    ctx?: RequestContext
) => Promise<any>;

interface Handlers {
    GET?: HandlerFunction;
    POST?: HandlerFunction;
    PUT?: HandlerFunction;
    DELETE?: HandlerFunction;
}

const HTTP_METHODS = ["GET", "POST", "PUT", "DELETE"] as const;

let configInitialized = false;

function ensureConfigSetup() {
    if (configInitialized) return;

    // Extra safety: never run during build
    if (process.env.NEXT_PHASE === "phase-production-build") {
        return;
    }

    setupFileExplorer();
    setupAuth();
    setupMailer();

    configInitialized = true;
}

/**
 * Wraps each user handler so that two-parameter signatures receive the
 * `RequestContext` from ALS. One-parameter handlers are passed through
 * unchanged. The wrapped shape stays `(req) => any`, which is what
 * `apiHandler` expects — keeping `apiHandler` untouched.
 */
function withCtxArity(handlers: Handlers): {
    GET?: (req: Request) => Promise<any>;
    POST?: (req: Request) => Promise<any>;
    PUT?: (req: Request) => Promise<any>;
    DELETE?: (req: Request) => Promise<any>;
} {
    const wrapped: Record<string, (req: Request) => Promise<any>> = {};
    for (const method of HTTP_METHODS) {
        const fn = handlers[method];
        if (!fn) continue;
        wrapped[method] =
            fn.length >= 2
                ? async (req: Request) => fn(req, tryGetRequestContext())
                : async (req: Request) => fn(req);
    }
    return wrapped;
}

/**
 * Wraps Next.js route handlers with the platform's response envelope
 * (`apiHandler`), per-app setup (`ensureConfigSetup`), and — when
 * `routeConfig` is provided — the unified middleware chain.
 *
 * Default behavior is zero-change: omitting `routeConfig` skips the
 * chain entirely so un-migrated routes behave exactly as before. When
 * `routeConfig` activates at least one module, the chain runs around
 * the `apiHandler` dispatch, populating `RequestContext` for the
 * handler to read via `getRequestContext()`.
 */
function customApiHandler(
    handlers: Handlers,
    routeConfig?: RouteConfig
) {
    const dispatch = apiHandler(withCtxArity(handlers));
    const composed = composeMiddleware({ dispatch, routeConfig });

    return async function (req: Request) {
        ensureConfigSetup();
        return composed(req);
    };
}

export { customApiHandler };

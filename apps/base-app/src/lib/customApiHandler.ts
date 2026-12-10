// lib/customApiHandler.ts
import {
    apiHandler,
    composeMiddleware,
    tryGetRequestContext,
    refreshLocaleFromUserPreferences,
} from "@moix197/next-server";
import type {
    AuthConfig,
    MiddlewareModule,
    RequestContext,
    RouteConfig,
} from "@moix197/next-server";
import { authMiddleware } from "@moix197/web_auth";
import {
    createObservabilityMiddleware,
    circuitBreaker,
} from "@moix197/observability/server";
import { addItemToDb, getDataFromDb } from "@moix197/db/server";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { basicConfigs } from "@/data/config/configs";
import { rateLimitMiddleware, resolveRateLimitPolicy } from "@moix197/rate-limit/server";
import { basicModels } from "@/data/models/models";
import { setupAuth } from "@/config/setupAuth";
import { setupFileExplorer } from "@/config/setupFileExplorer";
import { setupMailer } from "@/config/setupMailer";
import { setupDurableRateLimitStore } from "@/config/setupRateLimit";
import { ensureSystemBootstrap, systemNotInitializedResponse } from "@/lib/systemBootstrap";
import { setRequestLocale } from "@moix197/i18n/server";
import { isRecord } from "@moix197/helpers";
import { assertRouteDeployed, featureGateMiddleware } from "@/lib/industryFeatures";
import { getSessionSecret } from "@moix197/helpers/src/server/appSecrets";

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
) => Promise<unknown>;

/** What `apiHandler` (next-server) accepts back from a handler. */
type DispatchResult = Response | Record<string, unknown> | undefined;
type DispatchHandler = (req: Request) => Promise<DispatchResult>;

/**
 * `apiHandler` passes a `Response` through and spreads any other object
 * (`typeof result === "object"`); everything else becomes `{}`. Mapping
 * non-objects to `undefined` here gives the same response.
 */
function toDispatchResult(result: unknown): DispatchResult {
    return isRecord(result) ? result : undefined;
}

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
    setupDurableRateLimitStore();

    configInitialized = true;
}

/**
 * Attempts to refresh the ALS locale from the user's stored preference.
 * Best-effort: if either ID is missing, the helper throws, or returns null,
 * the function falls through silently — the Accept-Language locale remains
 * active. `setRequestLocale` is only called when a non-null locale is
 * returned, mutating the outer ALS store in place so both the handler body
 * and any catch block in `apiHandler` read the user's preferred locale.
 */
async function maybeRefreshLocale(ctx: RequestContext | undefined): Promise<void> {
    if (!ctx?.userTenantId || !ctx?.tenantId) return;
    try {
        const userLocale = await refreshLocaleFromUserPreferences(
            ctx.userTenantId,
            ctx.tenantId,
            getDataFromDb,
            basicModels,
        );
        if (userLocale) {
            setRequestLocale(userLocale);
        }
    } catch {
        // Best-effort: fall through to Accept-Language locale on any error
    }
}

/**
 * Wraps each user handler so that two-parameter signatures receive the
 * `RequestContext` from ALS. One-parameter handlers are passed through
 * unchanged. Before invoking the user handler, refreshes the ALS locale
 * from the user's stored preference (best-effort; no regression on failure).
 * The wrapped shape stays `(req) => DispatchResult`, which is what `apiHandler`
 * expects — keeping `apiHandler` untouched.
 */
function withCtxArity(handlers: Handlers): {
    GET?: DispatchHandler;
    POST?: DispatchHandler;
    PUT?: DispatchHandler;
    DELETE?: DispatchHandler;
} {
    const wrapped: Record<string, DispatchHandler> = {};
    for (const method of HTTP_METHODS) {
        const fn = handlers[method];
        if (!fn) continue;
        wrapped[method] = async (req: Request) => {
            // The kill switch skips the whole chain (auth middleware and
            // feature gate included); the deployment layer still applies.
            if (process.env.MIDDLEWARE_ENABLED === "false") assertRouteDeployed(req.url);
            const ctx = tryGetRequestContext();
            await maybeRefreshLocale(ctx);
            return toDispatchResult(await (fn.length >= 2 ? fn(req, ctx) : fn(req)));
        };
    }
    return wrapped;
}

/**
 * Applies app-layer defaults to the per-route `AuthConfig` so the
 * `@moix197/web_auth` package never has to read `process.env` or
 * import `basicModels` directly. The package stays pure; the
 * environment wiring lives at the app boundary.
 *
 * User-supplied values win — passing `secret` or `models` explicitly
 * (e.g. in a test rig) overrides the defaults.
 *
 * Why throw here: if no session secret resolves (`getSessionSecret()`:
 * AUTH_SECRET → NEXTAUTH_SECRET → derived from APP_SECRET) AND the caller
 * did not supply a secret, the guard ultimately receives `undefined` and
 * `getAuthToken` silently produces `null`, which surfaces downstream
 * as an opaque "missing system permissions" error. Failing loud at
 * the wiring boundary turns deployment misconfig into an obvious
 * startup failure on the first auth-protected request.
 *
 * Why inject `models: basicModels` unconditionally: legacy routes
 * (e.g. /api/update) historically omitted `models` from
 * `requireUserWithRole` and relied on the package-level
 * `config.basicModels` default wired by `setupAuth`. Both paths must
 * resolve to the same registry — never inject a different `models`
 * here, or membership checks for those routes will silently diverge.
 */
function withAuthDefaults(auth: AuthConfig): AuthConfig {
    const envSecret = getSessionSecret();
    // Defer the presence check to runtime: `withAuthDefaults` runs at module
    // load (via `export const POST = customApiHandler(...)`), which `next build`
    // triggers while collecting page data. The secret is never used
    // cryptographically at build — it is only read at REQUEST time by
    // `getAuthToken`. Throwing here would fail the production build on a
    // perfectly valid deploy that injects the secret at runtime, so we
    // skip the guard during the build phase (same guard `ensureConfigSetup`
    // uses). The throw still fires on the first auth-protected request at
    // runtime if the secret is genuinely missing.
    const isBuildPhase = process.env.NEXT_PHASE === "phase-production-build";
    if (!envSecret && !auth.secret && !isBuildPhase) {
        throw new Error(
            "no session secret (AUTH_SECRET/NEXTAUTH_SECRET/APP_SECRET) and no `secret` was supplied to routeConfig.auth"
        );
    }
    return {
        secret: envSecret,
        models: basicModels,
        ...auth,
    };
}

/**
 * Builds the per-route module list and merges per-module defaults into
 * `routeConfig`. The module list is appended after the built-ins
 * (`requestId`, `bodyParse`) inside `composeMiddleware`, in canonical
 * order: auth → featureGate → observability → rateLimit.
 *
 * `featureGateMiddleware` (`lib/industryFeatures.ts`) is registered on every
 * route, with or without `routeConfig`, right after auth so it can read the
 * resolved membership: 404 when the deployment lacks the route's feature, 403
 * when the workspace's industry does. It never reads permissions (owners hold `"*"`).
 *
 * Future phases (observability, etc.) extend this function with
 * additional `if (routeConfig.X)` blocks — each registers its module
 * and merges any app-layer defaults its module needs.
 *
 * Rate-limit policy resolution (via `resolveRateLimitPolicy`):
 *   - `rateLimit: false`             → opt-out; middleware is NOT registered
 *   - `rateLimit: <RateLimitPolicy>` → explicit policy used as-is
 *   - `rateLimit` absent / `undefined` → DEFAULT_RATE_LIMIT_POLICY injected
 *   - `routeConfig` absent entirely   → default policy applied via a minimal
 *                                       augmentedConfig (fail-open: memory store
 *                                       fallback + kill switch remain operative)
 *
 * NOTE: There is currently no route that should skip ALL middleware — the
 * early-return for `!routeConfig` was previously a no-op escape hatch. It
 * is retained as a comment-only preservation note. If a future route must
 * skip every module (e.g. a strict health-check endpoint), add `rateLimit:
 * false` to its `routeConfig` and extend this comment accordingly.
 */
function buildExtraModules(routeConfig?: RouteConfig): {
    extraModules: MiddlewareModule[];
    augmentedConfig: RouteConfig | undefined;
} {
    const extraModules: MiddlewareModule[] = [];

    // When routeConfig is absent entirely, construct a minimal config so
    // rateLimitMiddleware has a policy to read. Only the feature gate and
    // rate limit run: there is no auth/usageLimit/etc config to apply.
    if (!routeConfig) {
        const resolved = resolveRateLimitPolicy(undefined);
        const augmentedConfig: RouteConfig = {};
        extraModules.push(featureGateMiddleware);
        if (resolved !== false) {
            augmentedConfig.rateLimit = resolved;
            extraModules.push(rateLimitMiddleware);
        }
        return { extraModules, augmentedConfig };
    }

    const augmentedConfig: RouteConfig = { ...routeConfig };

    if (routeConfig.auth) {
        augmentedConfig.auth = withAuthDefaults(routeConfig.auth);
        extraModules.push(authMiddleware);
    }
    extraModules.push(featureGateMiddleware);

    if (routeConfig.observability) {
        const observabilityModule = createObservabilityMiddleware({
            writeActivityDeps: {
                getDataFromDb,
                addItemToDb,
                circuitBreaker,
                validateValues: validateValuesFromDataModelAndReturnOnlyValidOnes,
                models: basicModels,
                configs: basicConfigs,
            },
        });
        extraModules.push(observabilityModule);
    }

    const resolved = resolveRateLimitPolicy(routeConfig.rateLimit);
    if (resolved !== false) {
        augmentedConfig.rateLimit = resolved;
        extraModules.push(rateLimitMiddleware);
    }

    return { extraModules, augmentedConfig };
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
    const { extraModules, augmentedConfig } = buildExtraModules(routeConfig);
    const composed = composeMiddleware({
        dispatch,
        routeConfig: augmentedConfig,
        extraModules,
    });

    return async function (req: Request) {
        // Detail is logged by the gate; the client gets a generic 503
        try {
            await ensureSystemBootstrap();
        } catch {
            return systemNotInitializedResponse();
        }
        ensureConfigSetup();
        return composed(req);
    };
}

export { customApiHandler };

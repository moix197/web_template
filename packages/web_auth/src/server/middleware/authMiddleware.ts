import { requireUserWithRole } from "../guard";
// Dependency-free subpath: the package root pulls node:async_hooks, and this
// module is re-exported by the client-imported `@moix197/web_auth` barrel.
import { UserFacingError } from "@moix197/next-server/user-facing-error";
import type {
    AuthConfig,
    MiddlewareModule,
    RequestContext,
} from "@moix197/next-server";
import type { PopulateOption } from "../../types";

/**
 * Auth module — opt-in authentication for API routes registered via
 * `customApiHandler` with `routeConfig.auth`.
 *
 * Wraps `requireUserWithRole` (the canonical guard used by every
 * pre-migration route) without forking its logic. The module's only
 * responsibilities are:
 *   1. Resolve `requiredPermissions` and `tenantId` from the per-route
 *      `AuthConfig` — either via string shorthand
 *      ("body.category" / "query.tenantId") or a function resolver.
 *   2. Call `requireUserWithRole` with the same parameter shape the
 *      pre-migration `resolveAuth()` helpers used (always
 *      `category: "userTenants"`, default `populate: { path: "tenantId" }`).
 *   3. Project the auth result onto the per-request `RequestContext` so
 *      downstream modules and the route handler can read
 *      `userToken` / `userTenant` / `roles` / `tenantId` /
 *      `userTenantId` via `getRequestContext()` instead of receiving
 *      them through closure.
 *
 * Throws from `requireUserWithRole` (missing token, wrong role,
 * insufficient permissions) propagate naturally to the runner's error
 * pass and surface as the standard `{ err: true, message }` envelope.
 *
 * Dependency injection: `secret` and `models` are read from `cfg`. The
 * package itself never reads `process.env` — the host app
 * (`customApiHandler`) is responsible for wiring the session secret
 * (`getSessionSecret()`: AUTH_SECRET -> NEXTAUTH_SECRET -> derived from
 * APP_SECRET) and
 * `basicModels` defaults so the package stays pure and testable.
 */

const DEFAULT_POPULATE = { path: "tenantId" };

export const authMiddleware: MiddlewareModule<AuthConfig> = {
    name: "auth",
    async before(ctx, cfg) {
        if (!cfg) {
            // Defensive: composeMiddleware only registers this module
            // when routeConfig.auth is populated, so this should never
            // happen in practice. Throwing surfaces misconfiguration
            // rather than silently no-op-ing.
            throw new Error("authMiddleware requires AuthConfig");
        }

        const requiredPermissions = await resolvePermissions(ctx, cfg);
        const tenantId = await resolveTenantId(ctx, cfg);
        const allowedSystemRoles = cfg.systemRoles ?? [];
        const allowedTenantRoles = cfg.tenantRolesFrom
            ? cfg.tenantRolesFrom(ctx)
            : (cfg.tenantRoles ?? []);

        const result = await requireUserWithRole({
            req: ctx.req,
            // CLAUDE.md invariant: always "userTenants" regardless of
            // the route's actual category. The category being checked
            // for permissions is encoded in `requiredPermissions`
            // (e.g. "tasks:create"), not here.
            category: "userTenants",
            secret: cfg.secret,
            // Required so `userTenant.tenantId.industry` resolves —
            // every route's permission check depends on industry.
            // AuthConfig.populate is `unknown` (next-server TODO(phase-4));
            // it is the Mongoose populate spec, forwarded unchanged.
            populate: (cfg.populate ?? DEFAULT_POPULATE) as PopulateOption,
            models: cfg.models,
            action: cfg.action,
            allowedSystemRoles,
            allowedTenantRoles,
            requiredPermissions,
            // Pass `data: {}` (not `{ tenantId: undefined }`) when no
            // tenantId resolved — the guard distinguishes the two:
            // `data?.tenantId` is checked with `typeof tid !== "string"`.
            data: tenantId ? { tenantId } : {},
        });

        ctx.userToken = result.userToken;
        ctx.userTenant = result.userTenant;
        ctx.roles = result.roles;
        ctx.userTenantId =
            result.userTenant?._id != null
                ? String(result.userTenant._id)
                : undefined;
        // Prefer the populated tenantId from userTenant (canonical
        // post-lookup value); fall back to the resolved request-time
        // tenantId only when the membership lookup did not populate it.
        ctx.tenantId =
            result.userTenant?.tenantId?._id != null
                ? String(result.userTenant.tenantId._id)
                : tenantId;
        // `enforced` is informational only — stash on the per-module
        // state bag rather than promoting it to a top-level ctx field
        // until a real consumer needs it.
        ctx.state.set("auth.enforced", result.enforced);
    },
};

function resolvePermissions(
    ctx: RequestContext,
    cfg: AuthConfig
): string[] | Promise<string[]> {
    // Static list wins over resolver — useful for routes whose
    // permissions don't depend on request data.
    if (cfg.requiredPermissions !== undefined) {
        return cfg.requiredPermissions;
    }
    const resolver = cfg.permissionsFrom;
    if (resolver === undefined) return [];
    if (typeof resolver === "function") return resolver(ctx);
    if (resolver === "body.category") {
        const cat = (ctx.body as { category?: unknown } | null)?.category;
        return [`${requireCategory(cat)}:${cfg.action}`];
    }
    if (resolver === "query.category") {
        return [`${requireCategory(ctx.searchParams.get("category"))}:${cfg.action}`];
    }
    return [];
}

/**
 * The shorthand resolvers derive the permission from the category, so a
 * missing / non-string one would leave only the role checked: reject the
 * request (400) before the guard or the handler runs.
 */
function requireCategory(value: unknown): string {
    if (typeof value === "string" && value.trim()) return value;
    throw new UserFacingError({ key: "errors.invalidCategory", statusCode: 400 });
}

function resolveTenantId(
    ctx: RequestContext,
    cfg: AuthConfig
): string | undefined | Promise<string | undefined> {
    const resolver = cfg.tenantIdFrom;
    if (resolver === undefined) return undefined;
    if (typeof resolver === "function") return resolver(ctx);
    if (resolver === "body.tenantId") {
        const tid = (ctx.body as { tenantId?: unknown } | null)?.tenantId;
        return typeof tid === "string" && tid ? tid : undefined;
    }
    if (resolver === "query.tenantId") {
        const tid = ctx.searchParams.get("tenantId");
        return tid ?? undefined;
    }
    return undefined;
}

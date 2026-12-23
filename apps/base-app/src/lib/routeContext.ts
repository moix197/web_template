import type { RequestContext } from "@moix197/next-server";
import type { AuthenticatedUserTenant } from "@moix197/auth/src/types";
import { readProperty } from "@moix197/helpers/src/propertyAccess";

/**
 * The membership `authMiddleware` resolved for this request. Only for routes
 * whose `routeConfig.auth` sets tenant roles or permissions: there
 * `requireUserWithRole` either finds the active membership or throws, so the
 * error below is unreachable (it replaces the TypeError a bare read would hit).
 */
export function requireRouteUserTenant(
    ctx: Pick<RequestContext, "userTenant">,
): AuthenticatedUserTenant {
    const { userTenant } = ctx;
    if (!userTenant) {
        throw new Error("No workspace membership resolved for this request.");
    }
    return userTenant;
}

/** `ctx.tenantId` of that verified membership; unreachable error, as above. */
export function requireRouteTenantId(ctx: Pick<RequestContext, "tenantId">): string {
    const { tenantId } = ctx;
    if (!tenantId) {
        throw new Error("No workspace resolved for this request.");
    }
    return tenantId;
}

/**
 * `tenantIdFrom` of the routes whose body names the workspace in
 * `activeTenant._id`. Raw body: anything but a string is no tenant, which the
 * guard refuses with the same error as an id that is not an ObjectId.
 */
export function activeTenantIdFromBody(ctx: Pick<RequestContext, "body">): string | undefined {
    const id = readProperty(readProperty(ctx.body, "activeTenant"), "_id");
    return typeof id === "string" ? id : undefined;
}

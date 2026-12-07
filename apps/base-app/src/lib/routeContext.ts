import type { RequestContext } from "@moix197/next-server";
import type { AuthenticatedUserTenant } from "@moix197/auth/src/types";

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

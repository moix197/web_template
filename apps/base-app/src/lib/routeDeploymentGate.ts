import { NextResponse } from "next/server";
import { resolveErrorStatus, sanitizeDbError } from "@moix197/next-server";
import { getRequestLocale } from "@moix197/i18n/server";
import { assertRouteDeployed } from "@/lib/industryFeatures";

/**
 * The feature gate's deployment layer for routes outside `customApiHandler`
 * (README decision 3): the error response (404 when no industry of the
 * deployment has the route's feature), or null when the route is deployed.
 */
export function refuseUndeployedRoute(req: Request): NextResponse | null {
    try {
        assertRouteDeployed(req.url);
        return null;
    } catch (error) {
        const { message, code } = sanitizeDbError(error, getRequestLocale());
        return NextResponse.json({ err: true, message, ...(code ? { code } : {}) }, { status: resolveErrorStatus(error) });
    }
}

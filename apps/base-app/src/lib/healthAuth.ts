import { NextResponse } from "next/server";
import { timingSafeEqual } from "@moix197/helpers";
import { getInternalSecret } from "@moix197/helpers/src/server/appSecrets";

/**
 * Detailed health endpoints expose dependency/queue internals, so they require
 * `Authorization: Bearer ${HEALTH_SECRET}` (derived from APP_SECRET when unset).
 * Fails closed when neither is configured.
 */
export function isHealthRequestAuthorized(authHeader: string | null, secret: string | undefined): boolean {
    if (!secret || !authHeader) return false;
    return timingSafeEqual(authHeader, `Bearer ${secret}`);
}

export function rejectUnauthorizedHealthRequest(req: Request): NextResponse | null {
    if (isHealthRequestAuthorized(req.headers.get("authorization"), getInternalSecret("HEALTH_SECRET"))) return null;
    return NextResponse.json({ err: true, message: "Unauthorized" }, { status: 401 });
}

import { NextResponse } from "next/server";
import { timingSafeEqual } from "@moix197/helpers";

/**
 * Detailed health endpoints expose dependency/queue internals, so they require
 * `Authorization: Bearer ${HEALTH_SECRET}`. Fails closed when HEALTH_SECRET is unset.
 */
export function isHealthRequestAuthorized(authHeader: string | null, secret: string | undefined): boolean {
    if (!secret || !authHeader) return false;
    return timingSafeEqual(authHeader, `Bearer ${secret}`);
}

export function rejectUnauthorizedHealthRequest(req: Request): NextResponse | null {
    if (isHealthRequestAuthorized(req.headers.get("authorization"), process.env.HEALTH_SECRET)) return null;
    return NextResponse.json({ err: true, message: "Unauthorized" }, { status: 401 });
}

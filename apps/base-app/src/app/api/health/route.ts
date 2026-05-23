import { NextResponse } from "next/server";
import crypto from "crypto";
import { getState } from "@moix197/observability/server";

/**
 * Health check endpoint for Docker healthcheck.
 * Always returns HTTP 200 — circuit breaker state is informational only.
 * No auth required; no routeConfig.
 */
export async function GET() {
    let circuitBreaker: {
        state: string;
        failureCount: number;
        lastTransitionAt: number | null;
    };

    try {
        circuitBreaker = getState();
    } catch {
        circuitBreaker = { state: "unknown", failureCount: 0, lastTransitionAt: null };
    }

    const uptimeMs = Math.floor(process.uptime() * 1000);
    const version = process.env.npm_package_version ?? "unknown";
    const requestId = crypto.randomUUID();

    const statusMap: Record<string, "healthy" | "degraded" | "unhealthy"> = {
        closed: "healthy",
        "half-open": "degraded",
        open: "unhealthy",
        unknown: "unhealthy",
    };
    const status: "healthy" | "degraded" | "unhealthy" =
        statusMap[circuitBreaker.state] ?? "unhealthy";

    return NextResponse.json(
        { status, version, uptimeMs, circuitBreaker, requestId },
        { status: 200 }
    );
}

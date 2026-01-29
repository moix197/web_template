import { NextResponse } from "next/server";

/**
 * Health check endpoint for Docker healthcheck
 * Returns 200 OK if the app is running
 */
export async function GET() {
    return NextResponse.json(
        {
            status: "healthy",
            timestamp: new Date().toISOString(),
            service: "base-app",
        },
        { status: 200 }
    );
}

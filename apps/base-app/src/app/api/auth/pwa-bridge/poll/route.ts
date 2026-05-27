/**
 * GET /api/auth/pwa-bridge/poll?loginSessionId=<uuid>
 *
 * Polls the status of a PWA bridge session.
 * This endpoint is unauthenticated — the caller has no session yet.
 *
 * Returns:
 *   200 { status: "pending" | "accepted" }  — session exists
 *   404 { err: true, message: "..." }        — session not found (treat as expired)
 *
 * Cache-Control: no-store is set on every response so CDN/proxy layers
 * never cache a "pending" response and incorrectly serve it to a later
 * poll that should see "accepted".
 *
 * Phase 2 note: when status is "accepted", this endpoint will also emit
 * a Set-Cookie header with the stored sessionToken, then mark the doc as
 * consumed (preventing replay). That logic is intentionally absent here —
 * Phase 1 only establishes the infrastructure.
 */
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { UserFacingError } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { connectToDatabase, getDataFromDb, addItemToDb, updateItemFromDb } from "@moix197/db/server";
import { getBridgeSession } from "@/lib/pwaBridgeSession";
import { NextResponse } from "next/server";

async function handlePoll(req: Request) {
    const { searchParams } = new URL(req.url);
    const loginSessionId = searchParams.get("loginSessionId");

    if (!loginSessionId || typeof loginSessionId !== "string") {
        throw new UserFacingError("loginSessionId query parameter is required", 400);
    }

    await connectToDatabase();

    const doc = await getBridgeSession(loginSessionId, basicModels, {
        addItemToDb,
        getDataFromDb,
        updateItemFromDb,
    });

    if (!doc) {
        throw new UserFacingError("Session not found or expired", 404);
    }

    // Return only the status — never expose sessionToken to the polling client.
    return { status: doc.status };
}

export const GET = apiHandler({ GET: handlePoll });

import { NextResponse } from "next/server";
import { getDataFromDb } from "@moix197/db/server";
import { basicModels } from "@/data/models/models";
import {
    findInvalidRealtimeSessions,
    isRealtimeServerAuthorized,
    parseRealtimeSessionBatch,
} from "@moix197/web_auth/src/server/realtimeSessions";

/**
 * Server-to-server: the realtime server's periodic session re-check (Docker
 * mode). Auth: `x-ws-secret: WS_SECRET` (constant-time). Body
 * `{ sessions: [{ userId, userTenantId, tenantId }] }` (max 100); answers the
 * memberships to disconnect. Any non-200 answer means "no verdict": the
 * realtime server keeps its sockets and retries. Unused (401) without WS_SECRET.
 */
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
    if (!isRealtimeServerAuthorized(req.headers.get("x-ws-secret"), process.env.WS_SECRET)) {
        return NextResponse.json({ err: true, message: "Unauthorized" }, { status: 401 });
    }

    const sessions = parseRealtimeSessionBatch(await req.json().catch(() => null));
    if (!sessions) {
        return NextResponse.json({ err: true, message: "Bad request" }, { status: 400 });
    }

    try {
        const invalidUserTenantIds = await findInvalidRealtimeSessions(sessions, { models: basicModels, getDataFromDb });
        return NextResponse.json({ err: false, result: { invalidUserTenantIds } });
    } catch (error) {
        console.error("[RealtimeSessions] re-check failed:", (error as Error)?.message);
        return NextResponse.json({ err: true, message: "Unavailable" }, { status: 503 });
    }
}

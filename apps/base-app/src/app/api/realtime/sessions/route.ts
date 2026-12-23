import { NextResponse } from "next/server";
import { getDataFromDb } from "@moix197/db/server";
import { basicModels } from "@/data/models/models";
import {
    findInvalidRealtimeSessions,
    isRealtimeServerAuthorized,
    parseRealtimeSessionBatch,
} from "@moix197/web_auth/src/server/realtimeSessions";
import { getInternalSecret } from "@moix197/helpers/src/server/appSecrets";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import { BodyTooLargeError, bodyTooLargeResponse, readBoundedText } from "@/lib/boundedRequestBody";

// At most 100 sessions of three ObjectIds: a few KB. Not behind the middleware
// chain, so the body is capped here.
const SESSIONS_MAX_BODY_BYTES = 64 * 1024;

/** The parsed JSON body (null when malformed), or a 413 response past the cap. */
async function readSessionsBody(req: Request): Promise<unknown> {
    try {
        return JSON.parse(await readBoundedText(req, SESSIONS_MAX_BODY_BYTES));
    } catch (error) {
        if (error instanceof BodyTooLargeError) return bodyTooLargeResponse();
        return null;
    }
}

/**
 * Server-to-server: the realtime server's periodic session re-check (Docker
 * mode). Auth: `x-ws-secret: WS_SECRET` (explicit or derived from APP_SECRET; constant-time). Body
 * `{ sessions: [{ userId, userTenantId, tenantId }] }` (max 100); answers the
 * memberships to disconnect. Any non-200 answer means "no verdict": the
 * realtime server keeps its sockets and retries. Unused (401) without WS_SECRET/APP_SECRET.
 */
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
    if (!isRealtimeServerAuthorized(req.headers.get("x-ws-secret"), getInternalSecret("WS_SECRET"))) {
        return NextResponse.json({ err: true, message: "Unauthorized" }, { status: 401 });
    }

    const body = await readSessionsBody(req);
    if (body instanceof Response) return body;
    const sessions = parseRealtimeSessionBatch(body);
    if (!sessions) {
        return NextResponse.json({ err: true, message: "Bad request" }, { status: 400 });
    }

    try {
        const invalidUserTenantIds = await findInvalidRealtimeSessions(sessions, { models: basicModels, getDataFromDb });
        return NextResponse.json({ err: false, result: { invalidUserTenantIds } });
    } catch (error) {
        console.error("[RealtimeSessions] re-check failed:", readProperty(error, "message"));
        return NextResponse.json({ err: true, message: "Unavailable" }, { status: 503 });
    }
}

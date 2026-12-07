/**
 * GET /api/auth/pwa-bridge/poll?loginSessionId=<uuid>
 *
 * Polls the status of a PWA bridge session.
 * This endpoint is unauthenticated — the caller has no session yet.
 *
 * Returns:
 *   200 { status: "pending" | "accepted" }  — session exists
 *   404 { err: true, message: "..." }        — session not found or consumed
 *
 * When status is "accepted" AND provider is "google":
 *   - Emits a Set-Cookie header with the stored sessionToken so the PWA
 *     receives its session on the same response that signals completion.
 *   - Immediately marks the doc as consumed (status → "revoked") so a
 *     second poll for the same loginSessionId returns 404. This closes
 *     the replay window.
 *
 * When provider is "gmail", no Set-Cookie is emitted (Gmail connect is
 * not a login — only the completion signal matters).
 *
 * Cache-Control: no-store is set on every response so CDN/proxy layers
 * never cache a "pending" response and incorrectly serve it to a later
 * poll that should see "accepted".
 */
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { serverT, parseAcceptLanguage } from "@moix197/i18n/server";
import { UserFacingError } from "@moix197/next-server";
import { basicModels } from "@/data/models/models";
import { connectToDatabase, getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import { getBridgeSession } from "@/lib/pwaBridgeSession";
import { RequestStatusValues } from "@moix197/helpers";
import { NextResponse } from "next/server";

const STATUS_ACCEPTED = RequestStatusValues[1]; // "accepted"
const STATUS_REVOKED = RequestStatusValues[5];  // "revoked"

/**
 * Determine the correct session cookie name for the current environment.
 * Production (HTTPS): `__Secure-authjs.session-token`
 * Dev (HTTP): `authjs.session-token`
 */
function getSessionCookieName(): string {
    const isSecure =
        process.env.NEXTAUTH_URL?.startsWith("https") ||
        process.env.AUTH_URL?.startsWith("https") ||
        process.env.NODE_ENV === "production";
    return isSecure
        ? "__Secure-authjs.session-token"
        : "authjs.session-token";
}

async function handlePoll(req: Request) {
    const { searchParams } = new URL(req.url);
    const loginSessionId = searchParams.get("loginSessionId");

    if (!loginSessionId || typeof loginSessionId !== "string") {
        throw new UserFacingError({ key: "errors.loginSessionIdRequired", statusCode: 400 });
    }

    await connectToDatabase();

    const doc = await getBridgeSession(loginSessionId, basicModels, { getDataFromDb });

    const noStore = { "Cache-Control": "no-store" };

    if (!doc) {
        return NextResponse.json(
            { err: true, message: serverT("errors.pwaBridgeSessionExpired", {}, parseAcceptLanguage(req.headers.get("Accept-Language") ?? "")) },
            { status: 404, headers: noStore },
        );
    }

    // Session is accepted — emit cookie (for google only) and consume the doc.
    // Guard on status only: Gmail sessions have an empty sessionToken ("") which
    // is falsy, so gating on `&& doc.sessionToken` would skip revocation entirely.
    if (doc.status === STATUS_ACCEPTED) {
        const headers: Record<string, string> = { "Cache-Control": "no-store" };

        const response = NextResponse.json({ status: doc.status }, { headers });

        // Only set the session cookie for Google OAuth (login flow) AND only when
        // a real sessionToken was stored. Gmail connect is not a login — it only
        // signals completion via status; no cookie is needed.
        if (doc.provider === "google" && doc.sessionToken) {
            const cookieName = getSessionCookieName();
            const isSecure = cookieName.startsWith("__Secure-");

            const cookieParts = [
                `${cookieName}=${doc.sessionToken}`,
                "Path=/",
                "HttpOnly",
                "SameSite=Lax",
            ];

            if (isSecure) {
                cookieParts.push("Secure");
            }

            response.headers.set("Set-Cookie", cookieParts.join("; "));
        }

        // Mark the doc as consumed so a second poll returns 404.
        // This closes the replay window between two racing tab polls.
        await updateItemFromDb({
            id: doc._id.toString(),
            category: "pwaLoginSessions",
            data: { status: STATUS_REVOKED },
            models: basicModels,
        });

        return response;
    }

    // Return only the status — never expose sessionToken to the polling client.
    return NextResponse.json({ status: doc.status }, { headers: noStore });
}

export const GET = apiHandler({ GET: handlePoll });

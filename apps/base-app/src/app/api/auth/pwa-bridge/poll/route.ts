/**
 * POST /api/auth/pwa-bridge/poll   body: { loginSessionId, pollSecret }
 *
 * Polled by the PWA that created a Google sign-in bridge. Unauthenticated:
 * the poll secret (returned only by `create`, compared in constant time
 * against its stored hash) is the credential. POST so the secret never
 * lands in URLs / access logs.
 *
 * Returns (Cache-Control: no-store):
 *   200 { status: "pending" }   — the user has not confirmed yet
 *   200 { status: "accepted" }  — Set-Cookie carries a NEW session minted
 *                                 for this PWA (one-shot: the doc is
 *                                 consumed atomically, so a replay or a
 *                                 racing second poll gets 404)
 *   404 { err, message }        — unknown id, wrong secret, expired,
 *                                 revoked or already consumed (same answer)
 *
 * The browser's own session is never exported: `complete` stored only the
 * profile claims of a sign-in made inside this bridge flow.
 */
import { NextResponse } from "next/server";
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { durableIpRateLimit, noIpSiteWideLimit } from "@/lib/durableIpRateLimit";
import { serverT, parseAcceptLanguage } from "@moix197/i18n/server";
import { verifySessionUser } from "@moix197/auth";
import { basicModels } from "@/data/models/models";
import { checkIfItemExistsOnDb, connectToDatabase } from "@moix197/db/server";
import { isRecord } from "@moix197/helpers";
import {
    consumeBridgeSession,
    getBridgeSessionForPollSecret,
    isAcceptedBridge,
    isLivePendingBridge,
} from "@/lib/pwaBridgeSession";
import { parseLoginSessionId, parsePollSecret } from "@/lib/pwaBridgeSecrets";
import { mintBridgeSessionCookie } from "@/lib/pwaBridgeLogin";

const NO_STORE = { "Cache-Control": "no-store" };

function notFound(req: Request): NextResponse {
    const locale = parseAcceptLanguage(req.headers.get("Accept-Language") ?? "");
    return NextResponse.json(
        { err: true, message: serverT("errors.pwaBridgeSessionExpired", {}, locale) },
        { status: 404, headers: NO_STORE },
    );
}

async function readPollBody(req: Request) {
    const body: unknown = await req.json().catch(() => null);
    if (!isRecord(body)) return null;
    const loginSessionId = parseLoginSessionId(body.loginSessionId);
    const pollSecret = parsePollSecret(body.pollSecret);
    return loginSessionId && pollSecret ? { loginSessionId, pollSecret } : null;
}

/** Consume the accepted bridge once and mint the PWA's own session cookie. */
async function redeemSession(req: Request, loginSessionId: string, pollSecret: string) {
    const consumed = await consumeBridgeSession({ loginSessionId, provider: "google", pollSecret }, basicModels);
    const claims = consumed?.sessionClaims;
    if (!claims) return notFound(req);

    // Re-check the user now (ban / deletion since the sign-in); fails closed.
    const verified = await verifySessionUser({
        token: { id: claims.userId },
        models: basicModels,
        checkIfItemExistsOnDb,
    }).catch(() => null);
    if (!verified) return notFound(req);

    const cookie = await mintBridgeSessionCookie(claims, verified.role, req.url);
    const response = NextResponse.json({ status: "accepted" }, { headers: NO_STORE });
    response.cookies.set(cookie.name, cookie.value, {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: cookie.secure,
        maxAge: cookie.maxAge,
    });
    return response;
}

async function handlePoll(req: Request) {
    const input = await readPollBody(req);
    if (!input) return notFound(req);

    await connectToDatabase();
    const doc = await getBridgeSessionForPollSecret(input.loginSessionId, input.pollSecret, basicModels);
    if (!doc || doc.provider !== "google") return notFound(req);

    if (isLivePendingBridge(doc, "google")) {
        return NextResponse.json({ status: "pending" }, { headers: NO_STORE });
    }
    if (isAcceptedBridge(doc)) {
        return redeemSession(req, input.loginSessionId, input.pollSecret);
    }
    return notFound(req);
}

// The app polls every 2 s (30/min): 120/min per IP leaves room for 4 apps
// polling at once behind one NAT; no client IP: one 600/min site-wide bucket.
export const POST = apiHandler(
    { POST: handlePoll },
    {
        rateLimit: durableIpRateLimit("auth-pwa-bridge-poll", 120, {
            noIpLimit: noIpSiteWideLimit("RATE_LIMIT_NO_IP_PWA_BRIDGE_POLL", 600),
        }),
    },
);

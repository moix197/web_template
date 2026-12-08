/**
 * GET /api/auth/pwa-bridge/context?loginSessionId=<uuid>
 *
 * Read-only state for the system-browser confirm page
 * (`/auth/pwa-bridge-start`). No side effects: it never starts or completes
 * anything, so opening a bridge link cannot do harm by itself.
 *
 * Returns (no-store):
 *   { status: "unavailable" }                               unknown / expired / used
 *   { status: "pending", provider: "google", needsSignIn: true }
 *       no session, or one that predates the bridge: the user must sign in
 *       again inside this flow before anything can be confirmed
 *   { status: "pending", provider: "google", needsSignIn: false, email }
 *   { status: "pending", provider: "gmail", email }
 *       only for the browser holding the confirm cookie the Gmail callback set
 */
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { durableIpRateLimit, noIpSiteWideLimit } from "@/lib/durableIpRateLimit";
import { getVerifiedSessionUser } from "@moix197/auth";
import { checkIfItemExistsOnDb, connectToDatabase } from "@moix197/db/server";
import { basicModels } from "@/data/models/models";
import type { PwaLoginSessionDoc } from "@/data/models/PwaLoginSession.model";
import { getBridgeSession, isLivePendingBridge } from "@/lib/pwaBridgeSession";
import { bridgeSecretMatches, parseLoginSessionId } from "@/lib/pwaBridgeSecrets";
import { isFreshBridgeSignIn, sessionClaimsFromToken } from "@/lib/pwaBridgeLogin";
import { PWA_BRIDGE_CONFIRM_COOKIE } from "@/lib/gmailOAuthState";

const NO_STORE = { "Cache-Control": "no-store" };

function respond(body: Record<string, unknown>): NextResponse {
    return NextResponse.json(body, { headers: NO_STORE });
}

async function googleContext(req: Request, doc: PwaLoginSessionDoc): Promise<NextResponse> {
    const token = await getVerifiedSessionUser({ req, models: basicModels, checkIfItemExistsOnDb }).catch(() => null);
    const claims = token ? sessionClaimsFromToken(token) : null;
    if (!claims || !isFreshBridgeSignIn(claims, doc.createdAt)) {
        return respond({ status: "pending", provider: "google", needsSignIn: true });
    }
    return respond({ status: "pending", provider: "google", needsSignIn: false, email: claims.email ?? claims.account ?? "" });
}

async function gmailContext(doc: PwaLoginSessionDoc): Promise<NextResponse> {
    const confirmNonce = (await cookies()).get(PWA_BRIDGE_CONFIRM_COOKIE)?.value;
    if (!confirmNonce || !bridgeSecretMatches(confirmNonce, doc.confirmNonceHash)) {
        return respond({ status: "unavailable" });
    }
    return respond({ status: "pending", provider: "gmail", email: doc.gmailEmail ?? "" });
}

async function handleContext(req: Request) {
    const loginSessionId = parseLoginSessionId(new URL(req.url).searchParams.get("loginSessionId"));
    if (!loginSessionId) return respond({ status: "unavailable" });

    await connectToDatabase();
    const doc = await getBridgeSession(loginSessionId, basicModels);
    if (isLivePendingBridge(doc, "google")) return googleContext(req, doc);
    if (isLivePendingBridge(doc, "gmail")) return gmailContext(doc);
    return respond({ status: "unavailable" });
}

// Read once per confirm-page load (plus once per wrong code): 30/min per IP;
// no client IP: one 300/min site-wide bucket.
export const GET = apiHandler(
    { GET: handleContext },
    {
        rateLimit: durableIpRateLimit("auth-pwa-bridge-context", 30, {
            noIpLimit: noIpSiteWideLimit("RATE_LIMIT_NO_IP_PWA_BRIDGE_CONTEXT", 300),
        }),
    },
);

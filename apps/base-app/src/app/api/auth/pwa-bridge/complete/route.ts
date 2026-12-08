/**
 * POST /api/auth/pwa-bridge/complete   body: { loginSessionId, pairingCode }
 *
 * The user's explicit confirmation in the system browser (button on
 * `/auth/pwa-bridge-start`). Never a GET side effect. Same-origin only
 * (`Origin` / `Sec-Fetch-Site`), so another site cannot submit it.
 *
 * Binding, all required:
 * - `pairingCode`: typed by the user from the app that created the bridge
 *   (hash compared in constant time; 5 wrong codes revoke the bridge). A
 *   link from someone else cannot supply it.
 * - google: a session whose sign-in (`authTime`) happened AFTER the bridge
 *   was created, i.e. inside this flow. An existing browser session is never
 *   exported; nothing of the browser cookie is stored — only profile claims,
 *   from which `poll` mints a NEW session for the poll-secret holder.
 * - gmail: the confirm cookie the Gmail callback set on this browser.
 *
 * pending → accepted is one atomic `findOneAndUpdateInDb` (status, provider,
 * expiry, code hash, attempt cap in the filter): a revoked, expired or
 * already accepted bridge never transitions again.
 *
 * 200 { status: "accepted" | "reauth_required" | "invalid_code" | "expired" }
 */
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { durableIpRateLimit, noIpSiteWideLimit } from "@/lib/durableIpRateLimit";
import { UserFacingError } from "@moix197/next-server";
import { getVerifiedSessionUser } from "@moix197/auth";
import { checkIfItemExistsOnDb, connectToDatabase } from "@moix197/db/server";
import { isRecord } from "@moix197/helpers";
import { basicModels } from "@/data/models/models";
import type { PwaLoginSessionDoc } from "@/data/models/PwaLoginSession.model";
import {
    acceptBridgeSession,
    getBridgeSession,
    isLivePendingBridge,
    verifyPairingCode,
} from "@/lib/pwaBridgeSession";
import { bridgeSecretMatches, normalizePairingCode, parseLoginSessionId } from "@/lib/pwaBridgeSecrets";
import { isFreshBridgeSignIn, sessionClaimsFromToken } from "@/lib/pwaBridgeLogin";
import { isSameOriginRequest } from "@/lib/sameOriginRequest";
import { PWA_BRIDGE_CONFIRM_COOKIE, PWA_BRIDGE_CONFIRM_COOKIE_PATH } from "@/lib/gmailOAuthState";

type CompleteStatus = "accepted" | "reauth_required" | "invalid_code" | "expired";

function respond(status: CompleteStatus): NextResponse {
    return NextResponse.json({ status }, { headers: { "Cache-Control": "no-store" } });
}

async function readCompleteBody(req: Request) {
    const body: unknown = await req.json().catch(() => null);
    if (!isRecord(body)) return null;
    const loginSessionId = parseLoginSessionId(body.loginSessionId);
    const pairingCode = normalizePairingCode(body.pairingCode);
    return loginSessionId && pairingCode ? { loginSessionId, pairingCode } : null;
}

async function completeGoogle(req: Request, doc: PwaLoginSessionDoc, pairingCode: string) {
    const token = await getVerifiedSessionUser({ req, models: basicModels, checkIfItemExistsOnDb }).catch(() => null);
    const claims = token ? sessionClaimsFromToken(token) : null;
    if (!claims || !isFreshBridgeSignIn(claims, doc.createdAt)) return respond("reauth_required");

    if (!(await verifyPairingCode(doc, pairingCode, basicModels))) return respond("invalid_code");
    const accepted = await acceptBridgeSession(doc, "google", { sessionClaims: claims }, basicModels);
    return respond(accepted ? "accepted" : "expired");
}

async function completeGmail(doc: PwaLoginSessionDoc, pairingCode: string) {
    const confirmNonce = (await cookies()).get(PWA_BRIDGE_CONFIRM_COOKIE)?.value;
    if (!confirmNonce || !bridgeSecretMatches(confirmNonce, doc.confirmNonceHash)) return respond("expired");

    if (!(await verifyPairingCode(doc, pairingCode, basicModels))) return respond("invalid_code");
    const accepted = await acceptBridgeSession(doc, "gmail", {}, basicModels);
    const res = respond(accepted ? "accepted" : "expired");
    if (accepted) res.cookies.delete({ name: PWA_BRIDGE_CONFIRM_COOKIE, path: PWA_BRIDGE_CONFIRM_COOKIE_PATH });
    return res;
}

async function handleComplete(req: Request) {
    if (!isSameOriginRequest(req)) {
        throw new UserFacingError({ key: "errors.crossSiteRequestRejected", statusCode: 403 });
    }
    const input = await readCompleteBody(req);
    if (!input) throw new UserFacingError({ key: "errors.pwaBridgeInvalidRequest", statusCode: 400 });

    await connectToDatabase();
    const doc = await getBridgeSession(input.loginSessionId, basicModels);
    if (isLivePendingBridge(doc, "google")) return completeGoogle(req, doc, input.pairingCode);
    if (isLivePendingBridge(doc, "gmail")) return completeGmail(doc, input.pairingCode);
    return respond("expired");
}

export const POST = apiHandler(
    { POST: handleComplete },
    {
        rateLimit: durableIpRateLimit("auth-pwa-bridge-complete", 20, {
            noIpLimit: noIpSiteWideLimit("RATE_LIMIT_NO_IP_PWA_BRIDGE_COMPLETE", 120),
        }),
    },
);

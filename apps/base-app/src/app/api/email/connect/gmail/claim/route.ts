/**
 * POST /api/email/connect/gmail/claim?tenantId=<id>   body: { loginSessionId, pollSecret }
 *
 * Polled by the installed app (PWA) after it started a Gmail connect through
 * the system-browser bridge. The integration becomes "connected" ONLY here:
 * - the caller is the authenticated user + userTenant that started the
 *   connect (recorded on the bridge) and holds its poll secret;
 * - the bridge was accepted in the browser that ran the OAuth callback,
 *   with the pairing code the app displayed.
 * The claim is one-shot (atomic accepted → revoked, tokens wiped from the
 * bridge). Unclaimed tokens are dropped with the bridge by its TTL index.
 *
 * 200 { status: "pending" | "accepted" }   404 when there is nothing to claim.
 */
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { durableIpRateLimit, noIpSiteWideLimit } from "@/lib/durableIpRateLimit";
import { getRequestContext, UserFacingError } from "@moix197/next-server";
import { connectToDatabase } from "@moix197/db/server";
import { isRecord } from "@moix197/helpers";
import { requireRouteUserTenant } from "@/lib/routeContext";
import { setupEmailIntegrations } from "@/config/setupEmailIntegrations";
import { basicModels } from "@/data/models/models";
import type { PwaLoginSessionDoc } from "@/data/models/PwaLoginSession.model";
import {
    consumeBridgeSession,
    getBridgeSessionForPollSecret,
    isAcceptedBridge,
    isLivePendingBridge,
} from "@/lib/pwaBridgeSession";
import { parseLoginSessionId, parsePollSecret } from "@/lib/pwaBridgeSecrets";
import { decryptGmailBridgeTokens } from "@/lib/gmailBridgeTokens";
import { activateGmailIntegration } from "@/lib/gmailIntegrationActivation";

interface BridgeOwner {
    gmailUserId: string;
    gmailTenantId: string;
    gmailUserTenantId: string;
}

function nothingToClaim(): never {
    throw new UserFacingError({ key: "errors.pwaBridgeSessionExpired", statusCode: 404 });
}

async function readClaimBody(req: Request) {
    const body: unknown = await req.json().catch(() => null);
    if (!isRecord(body)) return null;
    const loginSessionId = parseLoginSessionId(body.loginSessionId);
    const pollSecret = parsePollSecret(body.pollSecret);
    return loginSessionId && pollSecret ? { loginSessionId, pollSecret } : null;
}

function isStartedBy(doc: PwaLoginSessionDoc, owner: BridgeOwner): boolean {
    return (
        doc.provider === "gmail" &&
        doc.gmailUserId === owner.gmailUserId &&
        doc.gmailTenantId === owner.gmailTenantId &&
        doc.gmailUserTenantId === owner.gmailUserTenantId
    );
}

async function claimTokens(loginSessionId: string, pollSecret: string, owner: BridgeOwner) {
    const consumed = await consumeBridgeSession(
        { loginSessionId, provider: "gmail", pollSecret, ownerFilter: { ...owner } },
        basicModels,
    );
    const tokens = decryptGmailBridgeTokens(consumed?.gmailCredentials, {
        tenantId: owner.gmailTenantId,
        loginSessionId,
    });
    if (!consumed?.gmailEmail || !tokens) nothingToClaim();

    await activateGmailIntegration({ tenantId: owner.gmailTenantId, email: consumed.gmailEmail, tokens });
    return { status: "accepted" };
}

async function handleClaim(req: Request) {
    setupEmailIntegrations();
    const ctx = getRequestContext();
    const userTenant = requireRouteUserTenant(ctx);
    const owner: BridgeOwner = {
        gmailUserId: String(ctx.userToken?.id ?? ""),
        gmailTenantId: userTenant.tenantId._id.toString(),
        gmailUserTenantId: userTenant._id.toString(),
    };
    const input = await readClaimBody(req);
    if (!input || !owner.gmailUserId) nothingToClaim();

    await connectToDatabase();
    const doc = await getBridgeSessionForPollSecret(input.loginSessionId, input.pollSecret, basicModels);
    if (!doc || !isStartedBy(doc, owner)) nothingToClaim();

    if (isLivePendingBridge(doc, "gmail")) return { status: "pending" };
    if (isAcceptedBridge(doc)) return claimTokens(input.loginSessionId, input.pollSecret, owner);
    nothingToClaim();
}

export const POST = apiHandler(
    { POST: handleClaim },
    {
        auth: {
            action: "create",
            systemRoles: ["owner", "user"],
            requiredPermissions: ["emailIntegrations:create"],
            tenantIdFrom: "query.tenantId",
        },
        // The app polls every 2 s (30/min): 120/min per IP leaves room for 4
        // apps behind one NAT; no client IP: one 600/min site-wide bucket.
        rateLimit: durableIpRateLimit("email-gmail-bridge-claim", 120, {
            noIpLimit: noIpSiteWideLimit("RATE_LIMIT_NO_IP_GMAIL_BRIDGE_CLAIM", 600),
        }),
    },
);

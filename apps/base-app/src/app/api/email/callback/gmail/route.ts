import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { setupEmailIntegrations } from "@/config/setupEmailIntegrations";
import { setupMailer } from "@/config/setupMailer";
import { basicModels } from "@/data/models/models";
import { exchangeCodeForTokens, getConnectedEmail } from "@moix197/email-integrations/server";
import type { OAuthTokens } from "@moix197/email-integrations";
import { captureGmailBridgeTokens, isPendingBridgeSession } from "@/lib/pwaBridgeSession";
import { requireUserWithRole } from "@moix197/web_auth";
import { getInternalSecret, getSessionSecret } from "@moix197/helpers/src/server/appSecrets";
import { setupAuth } from "@/config/setupAuth";
import {
    GMAIL_OAUTH_NONCE_COOKIE,
    GMAIL_OAUTH_NONCE_COOKIE_PATH,
    PWA_BRIDGE_CONFIRM_COOKIE,
    getPwaBridgeConfirmCookieOptions,
    verifyGmailOAuthState,
    type GmailOAuthState,
} from "@/lib/gmailOAuthState";
import { activateGmailIntegration } from "@/lib/gmailIntegrationActivation";
import { encryptGmailBridgeTokens } from "@/lib/gmailBridgeTokens";
import { assertRouteDeployed } from "@/lib/industryFeatures";
import { resolveErrorStatus, sanitizeDbError } from "@moix197/next-server";
import { getRequestLocale } from "@moix197/i18n/server";

// Membership of the logged-in user in the state's tenant (same guard as the connect route)
async function getSessionUserTenantId(req: Request, tenantId: string): Promise<string | null> {
    const { userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: ["emailIntegrations:create"],
        models: basicModels,
        action: "create",
        category: "userTenants",
        data: { tenantId },
        secret: getSessionSecret(),
        populate: { path: "tenantId" },
    });
    return userTenant?._id?.toString() ?? null;
}

function redirectAndClearNonce(req: Request, outcome: "success" | "error"): NextResponse {
    const res = NextResponse.redirect(new URL(`/dashboard?emailConnect=${outcome}`, req.url));
    res.cookies.delete({ name: GMAIL_OAUTH_NONCE_COOKIE, path: GMAIL_OAUTH_NONCE_COOKIE_PATH });
    return res;
}

/**
 * PWA bridge: nothing is activated here. The tokens are parked (encrypted)
 * on the bridge, this browser gets the confirm cookie and is sent to the
 * confirm page, where the user must type the pairing code shown in the app;
 * then the user who started the connect claims them from the app.
 */
async function parkBridgeTokens(
    req: Request,
    state: GmailOAuthState & { loginSessionId: string },
    tokens: OAuthTokens,
    email: string,
): Promise<NextResponse> {
    const confirmNonce = crypto.randomBytes(32).toString("hex");
    const captured = await captureGmailBridgeTokens(
        {
            loginSessionId: state.loginSessionId,
            tenantId: state.tenantId,
            userTenantId: state.userTenantId,
            email,
            encryptedCredentials: encryptGmailBridgeTokens(tokens, { tenantId: state.tenantId, loginSessionId: state.loginSessionId }),
            confirmNonce,
        },
        basicModels,
    );
    if (!captured) throw new Error("PWA bridge session is not pending");

    const confirmUrl = `/auth/pwa-bridge-start?loginSessionId=${encodeURIComponent(state.loginSessionId)}`;
    const res = NextResponse.redirect(new URL(confirmUrl, req.url));
    res.cookies.set(PWA_BRIDGE_CONFIRM_COOKIE, confirmNonce, getPwaBridgeConfirmCookieOptions());
    return res;
}

/** The feature gate's deployment layer (this route is outside customApiHandler): 404 without gmail. */
function refuseUndeployedRoute(req: Request): NextResponse | null {
    try {
        assertRouteDeployed(req.url);
        return null;
    } catch (error) {
        const { message, code } = sanitizeDbError(error, getRequestLocale());
        return NextResponse.json({ err: true, message, ...(code ? { code } : {}) }, { status: resolveErrorStatus(error) });
    }
}

export async function GET(req: Request): Promise<NextResponse> {
    const refused = refuseUndeployedRoute(req);
    if (refused) return refused;

    // Ensure config is loaded (this route is not wrapped in customApiHandler)
    setupAuth();
    setupEmailIntegrations();
    setupMailer();

    const url = new URL(req.url);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const error = url.searchParams.get("error");

    if (error || !code || !state) {
        return redirectAndClearNonce(req, "error");
    }

    try {
        const cookieNonce = (await cookies()).get(GMAIL_OAUTH_NONCE_COOKIE)?.value;
        const verified = await verifyGmailOAuthState(state, cookieNonce, {
            stateSecret: getInternalSecret("EMAIL_INTEGRATION_STATE_SECRET"),
            getSessionUserTenantId: (stateTenantId) => getSessionUserTenantId(req, stateTenantId),
            isPendingGmailBridgeSession: (sessionId) =>
                isPendingBridgeSession(sessionId, "gmail", basicModels),
        });

        // Exchange code for tokens
        const tokens = await exchangeCodeForTokens(code);

        // Get the Gmail address
        const email = await getConnectedEmail(tokens.accessToken);

        if (verified.loginSessionId) {
            return await parkBridgeTokens(req, { ...verified, loginSessionId: verified.loginSessionId }, tokens, email);
        }

        await activateGmailIntegration({ tenantId: verified.tenantId, email, tokens });
        return redirectAndClearNonce(req, "success");
    } catch (err) {
        console.error("[Gmail callback] Error:", err);
        return redirectAndClearNonce(req, "error");
    }
}

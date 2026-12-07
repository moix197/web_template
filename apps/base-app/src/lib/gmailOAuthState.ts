import jwt from "jsonwebtoken";
import { timingSafeEqual } from "@moix197/helpers";

// Binds the OAuth `state` to the browser that started the connect flow
export const GMAIL_OAUTH_NONCE_COOKIE = "gmail_oauth_nonce";
export const GMAIL_OAUTH_NONCE_COOKIE_PATH = "/api/email/callback/gmail";
export const GMAIL_OAUTH_STATE_TTL_SECONDS = 600;

export interface GmailOAuthState {
    tenantId: string;
    userTenantId: string;
    nonce: string;
    /** Set when the flow was started from the installed PWA (system-browser bridge). */
    loginSessionId?: string;
}

export interface VerifyGmailOAuthStateDeps {
    stateSecret: string | undefined;
    // Returns the logged-in user's userTenant id for `tenantId`, or null when not a member
    getSessionUserTenantId: (tenantId: string) => Promise<string | null>;
    // PWA bridge flows: true only for an unexpired, still-pending gmail bridge session
    isPendingGmailBridgeSession: (loginSessionId: string) => Promise<boolean>;
}

export function getGmailOAuthNonceCookieOptions() {
    return {
        httpOnly: true,
        secure: process.env.NODE_ENV !== "development",
        sameSite: "lax" as const,
        path: GMAIL_OAUTH_NONCE_COOKIE_PATH,
        maxAge: GMAIL_OAUTH_STATE_TTL_SECONDS,
    };
}

function decodeState(state: string, stateSecret: string): GmailOAuthState {
    const payload = jwt.verify(state, stateSecret) as Partial<GmailOAuthState>;
    const { tenantId, userTenantId, nonce, loginSessionId } = payload;
    if (!tenantId || !userTenantId || !nonce) throw new Error("Malformed OAuth state");
    if (loginSessionId !== undefined && typeof loginSessionId !== "string") {
        throw new Error("Malformed OAuth state");
    }
    return { tenantId, userTenantId, nonce, ...(loginSessionId ? { loginSessionId } : {}) };
}

/**
 * Verifies the Gmail OAuth callback `state`: valid JWT, nonce equal to the
 * httpOnly cookie set when the flow started, and the current session user
 * owns the userTenant the state was issued for. Throws on any mismatch.
 *
 * PWA bridge flows (state carries `loginSessionId`) finish in the system
 * browser, which has neither the PWA's nonce cookie nor necessarily its
 * session. They instead require the server-created bridge session to still be
 * pending and unexpired (5-minute TTL, consumed on completion).
 */
export async function verifyGmailOAuthState(
    state: string,
    cookieNonce: string | undefined,
    deps: VerifyGmailOAuthStateDeps
): Promise<GmailOAuthState> {
    if (!deps.stateSecret) throw new Error("State secret not configured");

    const payload = decodeState(state, deps.stateSecret);

    if (payload.loginSessionId) {
        if (!(await deps.isPendingGmailBridgeSession(payload.loginSessionId))) {
            throw new Error("PWA bridge session is not pending");
        }
        return payload;
    }

    if (!cookieNonce || !timingSafeEqual(cookieNonce, payload.nonce)) {
        throw new Error("OAuth state nonce mismatch");
    }

    const sessionUserTenantId = await deps.getSessionUserTenantId(payload.tenantId);
    if (!sessionUserTenantId || sessionUserTenantId !== payload.userTenantId) {
        throw new Error("OAuth state does not belong to the current user");
    }

    return payload;
}

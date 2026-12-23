import jwt from "jsonwebtoken";
import { readProperty, timingSafeEqual } from "@moix197/helpers";

// Binds the OAuth `state` to the browser that started the connect flow
export const GMAIL_OAUTH_NONCE_COOKIE = "gmail_oauth_nonce";
export const GMAIL_OAUTH_NONCE_COOKIE_PATH = "/api/email/callback/gmail";
export const GMAIL_OAUTH_STATE_TTL_SECONDS = 600;

/**
 * PWA bridge: set by the Gmail callback on the system browser that consented.
 * Only that browser can then confirm (with the pairing code), so an attacker
 * who started the bridge cannot confirm a victim's consent from elsewhere.
 */
export const PWA_BRIDGE_CONFIRM_COOKIE = "pwa_bridge_confirm";
export const PWA_BRIDGE_CONFIRM_COOKIE_PATH = "/api/auth/pwa-bridge";
const PWA_BRIDGE_CONFIRM_TTL_SECONDS = 300;

export function getPwaBridgeConfirmCookieOptions() {
    return {
        httpOnly: true,
        secure: process.env.NODE_ENV !== "development",
        sameSite: "lax" as const,
        path: PWA_BRIDGE_CONFIRM_COOKIE_PATH,
        maxAge: PWA_BRIDGE_CONFIRM_TTL_SECONDS,
    };
}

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

/** A required claim of the signed state: a non-empty string. */
function readStateString(payload: unknown, key: keyof GmailOAuthState): string {
    const value = readProperty(payload, key);
    if (typeof value !== "string" || !value) throw new Error("Malformed OAuth state");
    return value;
}

function decodeState(state: string, stateSecret: string): GmailOAuthState {
    const payload: unknown = jwt.verify(state, stateSecret);
    const tenantId = readStateString(payload, "tenantId");
    const userTenantId = readStateString(payload, "userTenantId");
    const nonce = readStateString(payload, "nonce");
    const loginSessionId = readProperty(payload, "loginSessionId");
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
 * session. They require the server-created bridge session to still be
 * pending, unexpired and not yet used, and the caller must NOT activate
 * anything: the tokens are parked on the bridge until the user types the
 * pairing code in this browser and the user who started the connect claims
 * them from the app (see `captureGmailBridgeTokens`).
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

/**
 * GET /api/email/callback/gmail — regression for the Gmail-connect CSRF via
 * the PWA bridge: an attacker started `connect/gmail?pwa=1` in their own
 * tenant and sent the authUrl to a victim; the callback accepted the state
 * without nonce/session and linked the victim's Gmail to the attacker's
 * tenant. In bridge mode the callback must now NEVER activate the
 * integration: tokens are parked (encrypted) on the bridge, the browser gets
 * a confirm cookie and goes to the pairing-code confirm page.
 * The normal (non-PWA) connect is unchanged: nonce + session, then activate.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import jwt from "jsonwebtoken";

const mocks = vi.hoisted(() => ({
    cookieJar: new Map<string, string>(),
    requireUserWithRole: vi.fn(),
    exchangeCodeForTokens: vi.fn(),
    getConnectedEmail: vi.fn(),
    activateGmailIntegration: vi.fn(),
    captureGmailBridgeTokens: vi.fn(),
    isPendingBridgeSession: vi.fn(),
}));

vi.mock("next/headers", () => ({
    cookies: async () => ({ get: (name: string) => (mocks.cookieJar.has(name) ? { value: mocks.cookieJar.get(name) } : undefined) }),
}));
vi.mock("@/config/setupEmailIntegrations", () => ({ setupEmailIntegrations: vi.fn() }));
vi.mock("@/config/setupMailer", () => ({ setupMailer: vi.fn() }));
vi.mock("@/config/setupAuth", () => ({ setupAuth: vi.fn() }));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@moix197/web_auth", () => ({ requireUserWithRole: mocks.requireUserWithRole }));
vi.mock("@moix197/email-integrations/server", () => ({
    exchangeCodeForTokens: mocks.exchangeCodeForTokens,
    getConnectedEmail: mocks.getConnectedEmail,
}));
vi.mock("@/lib/gmailIntegrationActivation", () => ({ activateGmailIntegration: mocks.activateGmailIntegration }));
vi.mock("@/lib/gmailBridgeTokens", () => ({ encryptGmailBridgeTokens: () => "iv:tag:encrypted" }));
vi.mock("@/lib/pwaBridgeSession", () => ({
    captureGmailBridgeTokens: mocks.captureGmailBridgeTokens,
    isPendingBridgeSession: mocks.isPendingBridgeSession,
}));

import { GET } from "../app/api/email/callback/gmail/route";

const SECRET = "test-state-secret";
const TENANT_ID = "64b000000000000000000001";
const USER_TENANT_ID = "64b000000000000000000002";
const LOGIN_SESSION_ID = "0b8f8a3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const TOKENS = { accessToken: "at", refreshToken: "rt", tokenExpiry: 1 };

function makeState(extra: Record<string, unknown> = {}) {
    return jwt.sign({ tenantId: TENANT_ID, userTenantId: USER_TENANT_ID, nonce: "nonce-1", ...extra }, SECRET, { expiresIn: 600 });
}

function callback(state: string) {
    return GET(new Request(`http://localhost/api/email/callback/gmail?code=auth-code&state=${state}`));
}

function location(res: Response) {
    const url = new URL(res.headers.get("location") ?? "");
    return url.pathname + url.search;
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.cookieJar.clear();
    process.env.EMAIL_INTEGRATION_STATE_SECRET = SECRET;
    mocks.exchangeCodeForTokens.mockResolvedValue(TOKENS);
    mocks.getConnectedEmail.mockResolvedValue("victim@gmail.com");
    mocks.isPendingBridgeSession.mockResolvedValue(true);
    mocks.captureGmailBridgeTokens.mockResolvedValue(true);
    mocks.requireUserWithRole.mockResolvedValue({ userTenant: { _id: USER_TENANT_ID } });
});

describe("Gmail callback, PWA bridge mode", () => {
    it("parks the tokens and sends the browser to the confirm page: nothing is activated", async () => {
        const res = await callback(makeState({ loginSessionId: LOGIN_SESSION_ID }));

        expect(mocks.activateGmailIntegration).not.toHaveBeenCalled();
        expect(mocks.captureGmailBridgeTokens).toHaveBeenCalledWith(
            expect.objectContaining({
                loginSessionId: LOGIN_SESSION_ID,
                tenantId: TENANT_ID,
                userTenantId: USER_TENANT_ID,
                email: "victim@gmail.com",
                encryptedCredentials: "iv:tag:encrypted",
                confirmNonce: expect.stringMatching(/^[a-f0-9]{64}$/),
            }),
            {},
        );
        expect(location(res)).toBe(`/auth/pwa-bridge-start?loginSessionId=${LOGIN_SESSION_ID}`);
        expect(res.headers.get("set-cookie")).toMatch(/pwa_bridge_confirm=[a-f0-9]{64}.*HttpOnly/i);
    });

    it("errors (and activates nothing) when the bridge was already used or expired", async () => {
        mocks.captureGmailBridgeTokens.mockResolvedValue(false);

        const res = await callback(makeState({ loginSessionId: LOGIN_SESSION_ID }));

        expect(location(res)).toBe("/dashboard?emailConnect=error");
        expect(mocks.activateGmailIntegration).not.toHaveBeenCalled();
    });

    it("rejects a state whose bridge is not pending before exchanging the code", async () => {
        mocks.isPendingBridgeSession.mockResolvedValue(false);

        const res = await callback(makeState({ loginSessionId: LOGIN_SESSION_ID }));

        expect(location(res)).toBe("/dashboard?emailConnect=error");
        expect(mocks.exchangeCodeForTokens).not.toHaveBeenCalled();
    });
});

describe("Gmail callback, normal browser connect (unchanged)", () => {
    it("activates the integration with nonce cookie + matching session", async () => {
        mocks.cookieJar.set("gmail_oauth_nonce", "nonce-1");

        const res = await callback(makeState());

        expect(location(res)).toBe("/dashboard?emailConnect=success");
        expect(mocks.activateGmailIntegration).toHaveBeenCalledWith({ tenantId: TENANT_ID, email: "victim@gmail.com", tokens: TOKENS });
        expect(mocks.captureGmailBridgeTokens).not.toHaveBeenCalled();
    });

    it("refuses without the nonce cookie", async () => {
        const res = await callback(makeState());

        expect(location(res)).toBe("/dashboard?emailConnect=error");
        expect(mocks.activateGmailIntegration).not.toHaveBeenCalled();
    });
});

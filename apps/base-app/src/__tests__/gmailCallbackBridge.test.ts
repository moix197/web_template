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
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import jwt from "jsonwebtoken";

const mocks = vi.hoisted(() => ({
    cookieJar: new Map<string, string>(),
    requireUserWithRole: vi.fn(),
    exchangeCodeForTokens: vi.fn(),
    getConnectedEmail: vi.fn(),
    activateGmailIntegration: vi.fn(),
    captureGmailBridgeTokens: vi.fn(),
    isPendingBridgeSession: vi.fn(),
    createBridgeSession: vi.fn(),
}));

vi.mock("next/headers", () => ({
    cookies: async () => ({
        get: (name: string) => (mocks.cookieJar.has(name) ? { value: mocks.cookieJar.get(name) } : undefined),
        set: (name: string, value: string) => mocks.cookieJar.set(name, value),
    }),
}));
// The connect route's handler, unwrapped (auth is covered elsewhere)
vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: { GET: (req: Request) => unknown }) => handlers.GET,
}));
vi.mock("@moix197/next-server", () => ({
    getRequestContext: () => ({
        userToken: { id: "64b000000000000000000009" },
        userTenant: { _id: "64b000000000000000000002", tenantId: { _id: "64b000000000000000000001" } },
    }),
}));
vi.mock("@/lib/routeContext", () => ({
    requireRouteUserTenant: (ctx: { userTenant: unknown }) => ctx.userTenant,
}));
vi.mock("@/config/setupEmailIntegrations", () => ({ setupEmailIntegrations: vi.fn() }));
vi.mock("@/config/setupMailer", () => ({ setupMailer: vi.fn() }));
vi.mock("@/config/setupAuth", () => ({ setupAuth: vi.fn() }));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@moix197/web_auth", () => ({ requireUserWithRole: mocks.requireUserWithRole }));
vi.mock("@moix197/email-integrations/server", () => ({
    exchangeCodeForTokens: mocks.exchangeCodeForTokens,
    getConnectedEmail: mocks.getConnectedEmail,
    generateAuthUrl: (state: string) => `https://accounts.google.com/o/oauth2/auth?state=${state}`,
}));
vi.mock("@/lib/gmailIntegrationActivation", () => ({ activateGmailIntegration: mocks.activateGmailIntegration }));
vi.mock("@/lib/gmailBridgeTokens", () => ({ encryptGmailBridgeTokens: () => "iv:tag:encrypted" }));
vi.mock("@/lib/pwaBridgeSession", () => ({
    captureGmailBridgeTokens: mocks.captureGmailBridgeTokens,
    isPendingBridgeSession: mocks.isPendingBridgeSession,
    createBridgeSession: mocks.createBridgeSession,
}));

import { GET } from "../app/api/email/callback/gmail/route";
import { GET as connectGmail } from "../app/api/email/connect/gmail/route";

const SECRET = "test-state-secret";
const V = "0123456789abcdef0123456789abcdef";
const DERIVED_STATE_SECRET = "2d6b46e136cf25b1acaab8eb1a35eb25308cbcfa74760eeb36cde14241b49593";
const TENANT_ID = "64b000000000000000000001";
const USER_TENANT_ID = "64b000000000000000000002";
const LOGIN_SESSION_ID = "0b8f8a3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const TOKENS = { accessToken: "at", refreshToken: "rt", tokenExpiry: 1 };

function makeState(extra: Record<string, unknown> = {}, secret = SECRET) {
    return jwt.sign({ tenantId: TENANT_ID, userTenantId: USER_TENANT_ID, nonce: "nonce-1", ...extra }, secret, { expiresIn: 600 });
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
    vi.stubEnv("EMAIL_INTEGRATION_STATE_SECRET", SECRET);
    vi.stubEnv("APP_SECRET", "");
    mocks.exchangeCodeForTokens.mockResolvedValue(TOKENS);
    mocks.getConnectedEmail.mockResolvedValue("victim@gmail.com");
    mocks.isPendingBridgeSession.mockResolvedValue(true);
    mocks.captureGmailBridgeTokens.mockResolvedValue(true);
    mocks.requireUserWithRole.mockResolvedValue({ userTenant: { _id: USER_TENANT_ID } });
});

afterEach(() => {
    vi.unstubAllEnvs();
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

describe("Gmail OAuth state secret resolution", () => {
    beforeEach(() => {
        mocks.cookieJar.set("gmail_oauth_nonce", "nonce-1");
    });

    it("verifies a state signed with the secret derived from APP_SECRET", async () => {
        vi.stubEnv("EMAIL_INTEGRATION_STATE_SECRET", "");
        vi.stubEnv("APP_SECRET", V);

        const res = await callback(makeState({}, DERIVED_STATE_SECRET));

        expect(location(res)).toBe("/dashboard?emailConnect=success");
        expect(mocks.activateGmailIntegration).toHaveBeenCalledTimes(1);
    });

    it("an explicit secret wins: a state signed with it before the change still verifies", async () => {
        vi.stubEnv("APP_SECRET", V);

        expect(location(await callback(makeState()))).toBe("/dashboard?emailConnect=success");
        expect(location(await callback(makeState({}, DERIVED_STATE_SECRET)))).toBe("/dashboard?emailConnect=error");
        expect(mocks.activateGmailIntegration).toHaveBeenCalledTimes(1);
    });

    it("fails closed when neither the secret nor APP_SECRET is set", async () => {
        vi.stubEnv("EMAIL_INTEGRATION_STATE_SECRET", "");

        const res = await callback(makeState());

        expect(location(res)).toBe("/dashboard?emailConnect=error");
        expect(mocks.exchangeCodeForTokens).not.toHaveBeenCalled();
        expect(console.error).toHaveBeenCalledWith(
            "[Gmail callback] Error:",
            expect.objectContaining({ message: "State secret not configured" }),
        );
    });

    it("connect refuses to sign a state when nothing is set", async () => {
        vi.stubEnv("EMAIL_INTEGRATION_STATE_SECRET", "");

        await expect(connectGmail(new Request("http://localhost/api/email/connect/gmail"))).rejects.toThrow(
            "EMAIL_INTEGRATION_STATE_SECRET not set",
        );
    });

    it("round-trips connect -> callback with only APP_SECRET set", async () => {
        vi.stubEnv("EMAIL_INTEGRATION_STATE_SECRET", "");
        vi.stubEnv("APP_SECRET", V);
        mocks.cookieJar.clear();

        // The unwrapped handler returns its payload, not the Response apiHandler would build
        const connected = (await connectGmail(new Request("http://localhost/api/email/connect/gmail"))) as unknown as {
            data: { authUrl: string };
        };
        const state = new URL(connected.data.authUrl).searchParams.get("state") ?? "";

        expect(jwt.verify(state, DERIVED_STATE_SECRET)).toEqual(expect.objectContaining({ tenantId: TENANT_ID }));
        expect(location(await callback(state))).toBe("/dashboard?emailConnect=success");
        expect(mocks.activateGmailIntegration).toHaveBeenCalledWith({ tenantId: TENANT_ID, email: "victim@gmail.com", tokens: TOKENS });
    });
});

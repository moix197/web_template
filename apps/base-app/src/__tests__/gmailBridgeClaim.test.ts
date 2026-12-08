/**
 * POST /api/email/connect/gmail/claim — the only place a PWA-bridge Gmail
 * connect becomes "connected": the caller must be the user + userTenant
 * recorded on the bridge, hold its poll secret, and the bridge must have
 * been accepted (pairing code typed in the consenting browser). One-shot.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createHash } from "node:crypto";

const mocks = vi.hoisted(() => ({
    ctx: {} as Record<string, unknown>,
    getDataFromDb: vi.fn(),
    findOneAndUpdateInDb: vi.fn(),
    decryptGmailBridgeTokens: vi.fn(),
    activateGmailIntegration: vi.fn(),
}));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: { POST: (req: Request) => unknown }) => handlers.POST,
}));
vi.mock("@moix197/next-server", () => ({
    getRequestContext: () => mocks.ctx,
    UserFacingError: class UserFacingError extends Error {
        constructor(public readonly params: { key: string; statusCode?: number }) {
            super(params.key);
        }
    },
}));
vi.mock("@moix197/db/server", () => ({
    connectToDatabase: vi.fn(),
    addItemToDb: vi.fn(),
    incrementItemFieldInDb: vi.fn(),
    getDataFromDb: mocks.getDataFromDb,
    findOneAndUpdateInDb: mocks.findOneAndUpdateInDb,
}));
vi.mock("@/config/setupEmailIntegrations", () => ({ setupEmailIntegrations: vi.fn() }));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@/lib/gmailBridgeTokens", () => ({ decryptGmailBridgeTokens: mocks.decryptGmailBridgeTokens }));
vi.mock("@/lib/gmailIntegrationActivation", () => ({ activateGmailIntegration: mocks.activateGmailIntegration }));

import * as claimRoute from "../app/api/email/connect/gmail/claim/route";

const POST = claimRoute.POST as unknown as (req: Request) => Promise<{ status: string }>;

const TENANT_ID = "64b000000000000000000001";
const USER_TENANT_ID = "64b000000000000000000002";
const USER_ID = "64b000000000000000000003";
const LOGIN_SESSION_ID = "0b8f8a3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const POLL_SECRET = "e".repeat(64);
const TOKENS = { accessToken: "at", refreshToken: "rt", tokenExpiry: 1 };

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

function makeDoc(overrides: Record<string, unknown> = {}) {
    return {
        _id: { toString: () => "64b0000000000000000000aa" },
        loginSessionId: LOGIN_SESSION_ID,
        provider: "gmail",
        status: "accepted",
        pollSecretHash: sha256(POLL_SECRET),
        gmailUserId: USER_ID,
        gmailTenantId: TENANT_ID,
        gmailUserTenantId: USER_TENANT_ID,
        gmailEmail: "me@gmail.com",
        gmailCredentials: "iv:tag:encrypted",
        expiresAt: new Date(Date.now() + 240_000),
        createdAt: new Date(Date.now() - 60_000),
        ...overrides,
    };
}

function setCaller(userTenantId = USER_TENANT_ID, userId = USER_ID) {
    mocks.ctx = { userToken: { id: userId }, userTenant: { _id: userTenantId, tenantId: { _id: TENANT_ID } } };
}

function makeRequest(body: Record<string, unknown> = {}) {
    return new Request(`http://localhost/api/email/connect/gmail/claim?tenantId=${TENANT_ID}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ loginSessionId: LOGIN_SESSION_ID, pollSecret: POLL_SECRET, ...body }),
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    setCaller();
    mocks.getDataFromDb.mockResolvedValue([makeDoc()]);
    mocks.findOneAndUpdateInDb.mockResolvedValue(makeDoc());
    mocks.decryptGmailBridgeTokens.mockReturnValue(TOKENS);
});

describe("POST /api/email/connect/gmail/claim", () => {
    it("activates the integration for the user that started the connect, consuming the bridge once", async () => {
        expect(await POST(makeRequest())).toEqual({ status: "accepted" });

        expect(mocks.findOneAndUpdateInDb).toHaveBeenCalledWith(expect.objectContaining({
            filter: expect.objectContaining({
                status: "accepted",
                provider: "gmail",
                pollSecretHash: sha256(POLL_SECRET),
                gmailUserId: USER_ID,
                gmailTenantId: TENANT_ID,
                gmailUserTenantId: USER_TENANT_ID,
            }),
            update: expect.objectContaining({ status: "revoked", gmailCredentials: "" }),
        }));
        expect(mocks.decryptGmailBridgeTokens).toHaveBeenCalledWith("iv:tag:encrypted", { tenantId: TENANT_ID, loginSessionId: LOGIN_SESSION_ID });
        expect(mocks.activateGmailIntegration).toHaveBeenCalledWith({ tenantId: TENANT_ID, email: "me@gmail.com", tokens: TOKENS });
    });

    it("answers pending while the browser has not confirmed, activating nothing", async () => {
        mocks.getDataFromDb.mockResolvedValue([makeDoc({ status: "pending" })]);

        expect(await POST(makeRequest())).toEqual({ status: "pending" });
        expect(mocks.findOneAndUpdateInDb).not.toHaveBeenCalled();
        expect(mocks.activateGmailIntegration).not.toHaveBeenCalled();
    });

    it.each([
        ["another userTenant", () => setCaller("64b0000000000000000000ff")],
        ["another user", () => setCaller(USER_TENANT_ID, "64b0000000000000000000ee")],
    ])("refuses %s even with the poll secret", async (_label, arrange) => {
        arrange();
        await expect(POST(makeRequest())).rejects.toThrow("errors.pwaBridgeSessionExpired");
        expect(mocks.activateGmailIntegration).not.toHaveBeenCalled();
    });

    it("refuses a wrong poll secret", async () => {
        await expect(POST(makeRequest({ pollSecret: "f".repeat(64) }))).rejects.toThrow("errors.pwaBridgeSessionExpired");
        expect(mocks.findOneAndUpdateInDb).not.toHaveBeenCalled();
    });

    it("activates nothing when a racing claim already consumed the bridge", async () => {
        mocks.findOneAndUpdateInDb.mockResolvedValue(null);
        await expect(POST(makeRequest())).rejects.toThrow("errors.pwaBridgeSessionExpired");
        expect(mocks.activateGmailIntegration).not.toHaveBeenCalled();
    });

    it("refuses an expired or revoked bridge", async () => {
        mocks.getDataFromDb.mockResolvedValue([makeDoc({ expiresAt: new Date(Date.now() - 1) })]);
        await expect(POST(makeRequest())).rejects.toThrow("errors.pwaBridgeSessionExpired");
        mocks.getDataFromDb.mockResolvedValue([makeDoc({ status: "revoked" })]);
        await expect(POST(makeRequest())).rejects.toThrow("errors.pwaBridgeSessionExpired");
        expect(mocks.activateGmailIntegration).not.toHaveBeenCalled();
    });
});

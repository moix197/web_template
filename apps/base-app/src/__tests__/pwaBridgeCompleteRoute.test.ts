/**
 * POST /api/auth/pwa-bridge/complete — regression for the one-click account
 * takeover: an attacker created a bridge and sent a signed-in victim the
 * complete link; the victim's existing session cookie was stored for the
 * attacker's poll. Now:
 * - no GET handler exists (a link can never complete anything);
 * - cross-site POSTs are rejected;
 * - a session that predates the bridge (or has no sign-in time) is never
 *   used: the user must sign in again inside the flow;
 * - the user must type the pairing code shown by the app that started it;
 * - only profile claims are stored, never the browser cookie;
 * - revoked / expired / accepted bridges never transition again.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createHash } from "node:crypto";

const mocks = vi.hoisted(() => ({
    getVerifiedSessionUser: vi.fn(),
    getDataFromDb: vi.fn(),
    findOneAndUpdateInDb: vi.fn(),
    incrementItemFieldInDb: vi.fn(),
    cookieJar: new Map<string, string>(),
}));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: { POST: (req: Request) => unknown }) => handlers.POST,
}));
vi.mock("@moix197/next-server", () => ({
    UserFacingError: class UserFacingError extends Error {
        constructor(public readonly params: { key: string; statusCode?: number }) {
            super(params.key);
        }
    },
}));
vi.mock("@moix197/auth", () => ({
    getVerifiedSessionUser: mocks.getVerifiedSessionUser,
    encodeSessionToken: vi.fn(),
    resolveSessionMaxAgeSeconds: () => 604800,
}));
vi.mock("@moix197/db/server", () => ({
    connectToDatabase: vi.fn(),
    checkIfItemExistsOnDb: vi.fn(),
    addItemToDb: vi.fn(),
    getDataFromDb: mocks.getDataFromDb,
    findOneAndUpdateInDb: mocks.findOneAndUpdateInDb,
    incrementItemFieldInDb: mocks.incrementItemFieldInDb,
}));
vi.mock("next/headers", () => ({
    cookies: async () => ({ get: (name: string) => (mocks.cookieJar.has(name) ? { value: mocks.cookieJar.get(name) } : undefined) }),
}));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));

import * as completeRoute from "../app/api/auth/pwa-bridge/complete/route";

const POST = completeRoute.POST as unknown as (req: Request) => Promise<Response>;

const USER_ID = "64b7f0c2a1b2c3d4e5f60720";
const LOGIN_SESSION_ID = "0b8f8a3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const PAIRING_CODE = "ABCD2345";
const CREATED_AT = Date.now() - 60_000;
const ORIGIN = "http://localhost";
const VICTIM_COOKIE = "victim-raw-session-cookie";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

function makeDoc(overrides: Record<string, unknown> = {}) {
    return {
        _id: { toString: () => "64b0000000000000000000aa" },
        loginSessionId: LOGIN_SESSION_ID,
        provider: "google",
        status: "pending",
        pollSecretHash: sha256("p".repeat(64)),
        pairingCodeHash: sha256(PAIRING_CODE),
        codeAttempts: 0,
        expiresAt: new Date(Date.now() + 240_000),
        createdAt: new Date(CREATED_AT),
        ...overrides,
    };
}

function makeToken(overrides: Record<string, unknown> = {}) {
    return { id: USER_ID, email: "victim@gmail.com", name: "Victim", role: "user", authTime: CREATED_AT + 5_000, ...overrides };
}

function makeRequest(body: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
    return new Request(`${ORIGIN}/api/auth/pwa-bridge/complete`, {
        method: "POST",
        headers: {
            "content-type": "application/json",
            origin: ORIGIN,
            "sec-fetch-site": "same-origin",
            cookie: `authjs.session-token=${VICTIM_COOKIE}`,
            ...headers,
        },
        body: JSON.stringify({ loginSessionId: LOGIN_SESSION_ID, pairingCode: PAIRING_CODE, ...body }),
    });
}

async function statusOf(res: Response) {
    return ((await res.json()) as { status: string }).status;
}

beforeEach(() => {
    vi.clearAllMocks();
    mocks.cookieJar.clear();
    mocks.getDataFromDb.mockResolvedValue([makeDoc()]);
    mocks.getVerifiedSessionUser.mockResolvedValue(makeToken());
    mocks.findOneAndUpdateInDb.mockResolvedValue(makeDoc());
    mocks.incrementItemFieldInDb.mockResolvedValue(makeDoc({ codeAttempts: 1 }));
});

describe("POST /api/auth/pwa-bridge/complete", () => {
    it("exposes no GET handler: opening a link has no side effect", () => {
        expect("GET" in completeRoute).toBe(false);
    });

    it("accepts a sign-in made inside the flow with the right code, storing claims and never the cookie", async () => {
        const res = await POST(makeRequest({ pairingCode: "abcd-2345" }));

        expect(await statusOf(res)).toBe("accepted");
        expect(mocks.findOneAndUpdateInDb).toHaveBeenCalledTimes(1);
        const { filter, update } = mocks.findOneAndUpdateInDb.mock.calls[0]![0];
        expect(filter).toEqual(expect.objectContaining({ status: "pending", provider: "google", expiresAt: { $gt: expect.any(Date) } }));
        expect(update).toEqual(expect.objectContaining({
            status: "accepted",
            sessionClaims: expect.objectContaining({ userId: USER_ID, authTime: CREATED_AT + 5_000 }),
        }));
        expect(JSON.stringify(mocks.findOneAndUpdateInDb.mock.calls)).not.toContain(VICTIM_COOKIE);
    });

    it.each([
        ["predates the bridge (victim already signed in)", makeToken({ authTime: CREATED_AT - 1 })],
        ["has no sign-in time (legacy cookie)", makeToken({ authTime: undefined })],
        ["is missing / banned / deleted", null],
    ])("requires a fresh sign-in when the session %s", async (_label, token) => {
        mocks.getVerifiedSessionUser.mockResolvedValue(token);

        const res = await POST(makeRequest());

        expect(await statusOf(res)).toBe("reauth_required");
        expect(mocks.findOneAndUpdateInDb).not.toHaveBeenCalled();
        expect(mocks.incrementItemFieldInDb).not.toHaveBeenCalled();
    });

    it("rejects a wrong pairing code (attacker-initiated bridge: the victim cannot know it)", async () => {
        const res = await POST(makeRequest({ pairingCode: "ZZZZ9999" }));

        expect(await statusOf(res)).toBe("invalid_code");
        expect(mocks.incrementItemFieldInDb).toHaveBeenCalledTimes(1);
        expect(mocks.findOneAndUpdateInDb).not.toHaveBeenCalled();
    });

    it.each([
        ["revoked", makeDoc({ status: "revoked" })],
        ["accepted", makeDoc({ status: "accepted" })],
        ["expired", makeDoc({ expiresAt: new Date(Date.now() - 1) })],
    ])("never transitions a %s bridge", async (_label, doc) => {
        mocks.getDataFromDb.mockResolvedValue([doc]);

        const res = await POST(makeRequest());

        expect(await statusOf(res)).toBe("expired");
        expect(mocks.findOneAndUpdateInDb).not.toHaveBeenCalled();
    });

    it("reports expired when the atomic transition loses a race", async () => {
        mocks.findOneAndUpdateInDb.mockResolvedValue(null);
        expect(await statusOf(await POST(makeRequest()))).toBe("expired");
    });

    it.each([
        ["a foreign Origin", { origin: "https://evil.example", "sec-fetch-site": "cross-site" }],
        ["no Origin", { origin: "" }],
        ["Sec-Fetch-Site: same-site", { "sec-fetch-site": "same-site" }],
    ])("rejects %s before touching the bridge", async (_label, headers) => {
        await expect(POST(makeRequest({}, headers))).rejects.toThrow("errors.crossSiteRequestRejected");
        expect(mocks.getDataFromDb).not.toHaveBeenCalled();
    });

    it("rejects a malformed id or code", async () => {
        await expect(POST(makeRequest({ loginSessionId: { $ne: null } }))).rejects.toThrow("errors.pwaBridgeInvalidRequest");
        await expect(POST(makeRequest({ pairingCode: "short" }))).rejects.toThrow("errors.pwaBridgeInvalidRequest");
    });

    describe("gmail bridge", () => {
        const gmailDoc = () => makeDoc({ provider: "gmail", confirmNonceHash: sha256("confirm-nonce"), gmailEmail: "victim@gmail.com" });

        it("requires the confirm cookie of the browser that ran the OAuth callback", async () => {
            mocks.getDataFromDb.mockResolvedValue([gmailDoc()]);

            const res = await POST(makeRequest());

            expect(await statusOf(res)).toBe("expired");
            expect(mocks.findOneAndUpdateInDb).not.toHaveBeenCalled();
        });

        it("accepts with the confirm cookie and the right code (activation is left to the claim)", async () => {
            mocks.getDataFromDb.mockResolvedValue([gmailDoc()]);
            mocks.cookieJar.set("pwa_bridge_confirm", "confirm-nonce");

            const res = await POST(makeRequest());

            expect(await statusOf(res)).toBe("accepted");
            expect(mocks.findOneAndUpdateInDb.mock.calls[0]![0].filter).toEqual(expect.objectContaining({ provider: "gmail", status: "pending" }));
        });
    });
});

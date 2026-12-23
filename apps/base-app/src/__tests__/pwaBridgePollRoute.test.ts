/**
 * POST /api/auth/pwa-bridge/poll — only the poll-secret holder (the client
 * that created the bridge) can receive the result; the session it gets is
 * freshly minted (never a copied browser cookie) and the doc is consumed
 * once (replay / racing second poll → 404).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createHash } from "node:crypto";

const mocks = vi.hoisted(() => ({
    getDataFromDb: vi.fn(),
    findOneAndUpdateInDb: vi.fn(),
    verifySessionUser: vi.fn(),
    encodeSessionToken: vi.fn(),
}));

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: { POST: (req: Request) => unknown }) => handlers.POST,
}));
vi.mock("@moix197/i18n/server", () => ({ serverT: (key: string) => key, parseAcceptLanguage: () => "en" }));
vi.mock("@moix197/auth", async () => ({
    verifySessionUser: mocks.verifySessionUser,
    encodeSessionToken: mocks.encodeSessionToken,
    resolveSessionMaxAgeSeconds: () => 604800,
    // Real Auth.js-parity rule (pure, env-only): the regression cases below exercise it.
    usesSecureSessionCookie: (await vi.importActual<typeof import("@moix197/auth/src/server/sessionCookie")>(
        "@moix197/auth/src/server/sessionCookie"
    )).usesSecureSessionCookie,
}));
vi.mock("@moix197/db/server", () => ({
    connectToDatabase: vi.fn(),
    checkIfItemExistsOnDb: vi.fn(),
    addItemToDb: vi.fn(),
    incrementItemFieldInDb: vi.fn(),
    getDataFromDb: mocks.getDataFromDb,
    findOneAndUpdateInDb: mocks.findOneAndUpdateInDb,
}));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));

import * as pollRoute from "../app/api/auth/pwa-bridge/poll/route";

const POST = pollRoute.POST as unknown as (req: Request) => Promise<Response>;

const USER_ID = "64b7f0c2a1b2c3d4e5f60720";
const LOGIN_SESSION_ID = "0b8f8a3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const POLL_SECRET = "c".repeat(64);
const CLAIMS = { userId: USER_ID, email: "user@gmail.com", authTime: Date.now() - 1_000 };

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

function makeDoc(overrides: Record<string, unknown> = {}) {
    return {
        _id: { toString: () => "64b0000000000000000000aa" },
        loginSessionId: LOGIN_SESSION_ID,
        provider: "google",
        status: "pending",
        pollSecretHash: sha256(POLL_SECRET),
        pairingCodeHash: "",
        codeAttempts: 0,
        expiresAt: new Date(Date.now() + 240_000),
        createdAt: new Date(Date.now() - 60_000),
        ...overrides,
    };
}

function makeRequest(body: Record<string, unknown> = {}, origin = "http://localhost") {
    return new Request(`${origin}/api/auth/pwa-bridge/poll`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ loginSessionId: LOGIN_SESSION_ID, pollSecret: POLL_SECRET, ...body }),
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    mocks.getDataFromDb.mockResolvedValue([makeDoc()]);
    mocks.verifySessionUser.mockResolvedValue({ id: USER_ID, role: "user" });
    mocks.encodeSessionToken.mockResolvedValue({ name: "authjs.session-token", value: "minted-jwe" });
});

describe("POST /api/auth/pwa-bridge/poll", () => {
    it("has no GET handler (the secret never travels in a URL)", () => {
        expect("GET" in pollRoute).toBe(false);
    });

    it("answers pending to the poll-secret holder", async () => {
        const res = await POST(makeRequest());
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ status: "pending" });
        expect(res.headers.get("set-cookie")).toBeNull();
    });

    it("404s (and reveals nothing) without the right poll secret", async () => {
        mocks.getDataFromDb.mockResolvedValue([makeDoc({ status: "accepted", sessionClaims: CLAIMS })]);

        const wrong = await POST(makeRequest({ pollSecret: "d".repeat(64) }));
        const missing = await POST(makeRequest({ pollSecret: undefined }));

        expect(wrong.status).toBe(404);
        expect(missing.status).toBe(404);
        expect(mocks.findOneAndUpdateInDb).not.toHaveBeenCalled();
        expect(mocks.encodeSessionToken).not.toHaveBeenCalled();
    });

    it("consumes an accepted bridge once and sets a NEW session minted from the stored claims", async () => {
        mocks.getDataFromDb.mockResolvedValue([makeDoc({ status: "accepted", sessionClaims: CLAIMS })]);
        mocks.findOneAndUpdateInDb
            .mockResolvedValueOnce(makeDoc({ status: "accepted", sessionClaims: CLAIMS }))
            .mockResolvedValue(null);

        const first = await POST(makeRequest());
        const second = await POST(makeRequest());

        expect(first.status).toBe(200);
        expect(first.headers.get("set-cookie")).toContain("authjs.session-token=minted-jwe");
        expect(first.headers.get("set-cookie")).toMatch(/HttpOnly/i);
        expect(mocks.encodeSessionToken).toHaveBeenCalledWith(expect.objectContaining({
            token: expect.objectContaining({ id: USER_ID, role: "user", authTime: CLAIMS.authTime }),
        }));
        expect(mocks.findOneAndUpdateInDb.mock.calls[0]![0]).toEqual(expect.objectContaining({
            filter: expect.objectContaining({ status: "accepted", pollSecretHash: sha256(POLL_SECRET) }),
            update: expect.objectContaining({ status: "revoked", sessionClaims: null }),
        }));
        // Replay / racing second poll: nothing left
        expect(second.status).toBe(404);
        expect(mocks.encodeSessionToken).toHaveBeenCalledTimes(1);
    });

    // Regression: NODE_ENV=production alone made the minted cookie `__Secure-`
    // even over http; Auth.js decides by (AUTH_URL ?? NEXTAUTH_URL ?? request URL).
    describe("secure cookie choice follows Auth.js (not NODE_ENV)", () => {
        const redeem = async (origin: string) => {
            mocks.getDataFromDb.mockResolvedValue([makeDoc({ status: "accepted", sessionClaims: CLAIMS })]);
            mocks.findOneAndUpdateInDb.mockResolvedValue(makeDoc({ status: "accepted", sessionClaims: CLAIMS }));
            const res = await POST(makeRequest({}, origin));
            expect(res.status).toBe(200);
            return mocks.encodeSessionToken.mock.calls[0]![0].secureCookie as boolean;
        };
        afterEach(() => vi.unstubAllEnvs());

        it.each([
            ["production, AUTH_URL http", "http://app.local:3000", undefined, "http://app.local:3000", false],
            ["AUTH_URL https", "https://app.example.com", undefined, "http://internal:3000", true],
            ["AUTH_URL http wins over NEXTAUTH_URL https", "http://app.local", "https://app.example.com", "https://x", false],
            ["NEXTAUTH_URL https only", undefined, "https://app.example.com", "http://internal:3000", true],
            ["no env URL, https request", undefined, undefined, "https://app.vercel.app", true],
            ["no env URL, http request", undefined, undefined, "http://localhost:3000", false],
        ])("%s", async (_label, authUrl: string | undefined, nextAuthUrl: string | undefined, origin, expected) => {
            vi.stubEnv("NODE_ENV", "production");
            vi.stubEnv("AUTH_URL", authUrl);
            vi.stubEnv("NEXTAUTH_URL", nextAuthUrl);
            expect(await redeem(origin)).toBe(expected);
        });
    });

    it("mints nothing when the user was banned or deleted since the sign-in", async () => {
        mocks.getDataFromDb.mockResolvedValue([makeDoc({ status: "accepted", sessionClaims: CLAIMS })]);
        mocks.findOneAndUpdateInDb.mockResolvedValue(makeDoc({ status: "accepted", sessionClaims: CLAIMS }));
        mocks.verifySessionUser.mockRejectedValue(new Error("rejected"));

        const res = await POST(makeRequest());

        expect(res.status).toBe(404);
        expect(mocks.encodeSessionToken).not.toHaveBeenCalled();
    });

    it.each([
        ["revoked", makeDoc({ status: "revoked" })],
        ["expired", makeDoc({ status: "accepted", sessionClaims: CLAIMS, expiresAt: new Date(Date.now() - 1) })],
        ["a gmail bridge", makeDoc({ provider: "gmail", status: "accepted" })],
    ])("404s for %s", async (_label, doc) => {
        mocks.getDataFromDb.mockResolvedValue([doc]);
        expect((await POST(makeRequest())).status).toBe(404);
        expect(mocks.findOneAndUpdateInDb).not.toHaveBeenCalled();
    });
});

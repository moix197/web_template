/**
 * GET /api/auth/pwa-bridge/context — read-only state for the confirm page.
 * A browser with a pre-existing session is asked to sign in again (never
 * shown as ready to confirm); the Gmail address is revealed only to the
 * browser holding the callback's confirm cookie. No writes, ever.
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
    customApiHandler: (handlers: { GET: (req: Request) => unknown }) => handlers.GET,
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

import { GET as rawGet } from "../app/api/auth/pwa-bridge/context/route";

const GET = rawGet as unknown as (req: Request) => Promise<Response>;

const LOGIN_SESSION_ID = "0b8f8a3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const CREATED_AT = Date.now() - 60_000;
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

function makeDoc(overrides: Record<string, unknown> = {}) {
    return {
        _id: { toString: () => "64b0000000000000000000aa" },
        loginSessionId: LOGIN_SESSION_ID,
        provider: "google",
        status: "pending",
        expiresAt: new Date(Date.now() + 240_000),
        createdAt: new Date(CREATED_AT),
        ...overrides,
    };
}

async function contextFor(loginSessionId = LOGIN_SESSION_ID) {
    const res = await GET(new Request(`http://localhost/api/auth/pwa-bridge/context?loginSessionId=${loginSessionId}`));
    return res.json();
}

beforeEach(() => {
    vi.clearAllMocks();
    mocks.cookieJar.clear();
    mocks.getDataFromDb.mockResolvedValue([makeDoc()]);
    mocks.getVerifiedSessionUser.mockResolvedValue({ id: "64b7f0c2a1b2c3d4e5f60720", email: "me@gmail.com", authTime: CREATED_AT + 1 });
});

describe("GET /api/auth/pwa-bridge/context", () => {
    it("asks for a fresh sign-in when the browser session predates the bridge", async () => {
        mocks.getVerifiedSessionUser.mockResolvedValue({ id: "64b7f0c2a1b2c3d4e5f60720", email: "me@gmail.com", authTime: CREATED_AT - 1 });
        expect(await contextFor()).toEqual({ status: "pending", provider: "google", needsSignIn: true });
    });

    it("shows the signed-in email after a sign-in made inside the flow", async () => {
        expect(await contextFor()).toEqual({ status: "pending", provider: "google", needsSignIn: false, email: "me@gmail.com" });
    });

    it("reveals the Gmail address only to the browser holding the confirm cookie", async () => {
        mocks.getDataFromDb.mockResolvedValue([makeDoc({ provider: "gmail", gmailEmail: "me@gmail.com", confirmNonceHash: sha256("n1") })]);
        expect(await contextFor()).toEqual({ status: "unavailable" });

        mocks.cookieJar.set("pwa_bridge_confirm", "n1");
        expect(await contextFor()).toEqual({ status: "pending", provider: "gmail", email: "me@gmail.com" });
    });

    it("is unavailable for malformed, unknown, accepted or expired bridges and never writes", async () => {
        expect(await contextFor("not-a-uuid")).toEqual({ status: "unavailable" });
        mocks.getDataFromDb.mockResolvedValue([]);
        expect(await contextFor()).toEqual({ status: "unavailable" });
        mocks.getDataFromDb.mockResolvedValue([makeDoc({ status: "accepted" })]);
        expect(await contextFor()).toEqual({ status: "unavailable" });
        mocks.getDataFromDb.mockResolvedValue([makeDoc({ expiresAt: new Date(Date.now() - 1) })]);
        expect(await contextFor()).toEqual({ status: "unavailable" });
        expect(mocks.findOneAndUpdateInDb).not.toHaveBeenCalled();
        expect(mocks.incrementItemFieldInDb).not.toHaveBeenCalled();
    });
});

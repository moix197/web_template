/**
 * GET /api/auth/pwa-bridge/complete must DB-verify the session user before
 * handing the session cookie to the PWA: a banned or deleted user with a
 * still-valid cookie gets `auth_failed` and no bridge doc is written.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
    getToken: vi.fn(),
    checkIfItemExistsOnDb: vi.fn(),
    connectToDatabase: vi.fn(),
    completeBridgeSession: vi.fn(),
}));

vi.mock("next-auth/jwt", () => ({ getToken: mocks.getToken }));
// Real verification logic; avoid the package barrel (pulls React client code).
vi.mock("@moix197/auth", async () => {
    const sessionUser = await import("@moix197/auth/src/server/sessionUser");
    return { getVerifiedSessionUser: sessionUser.getVerifiedSessionUser };
});
vi.mock("@moix197/db/server", () => ({
    checkIfItemExistsOnDb: mocks.checkIfItemExistsOnDb,
    connectToDatabase: mocks.connectToDatabase,
}));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@/lib/pwaBridgeSession", () => ({
    completeBridgeSession: mocks.completeBridgeSession,
}));

import { GET } from "../app/api/auth/pwa-bridge/complete/route";

const USER_ID = "64b7f0c2a1b2c3d4e5f60720";
const LOGIN_SESSION_ID = "0b8f8a3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";

function makeUser(overrides: Record<string, unknown> = {}) {
    return { _id: USER_ID, account: "member@example.com", role: "user", ...overrides };
}

function makeRequest() {
    return new Request(
        `http://localhost/api/auth/pwa-bridge/complete?loginSessionId=${LOGIN_SESSION_ID}`,
        { headers: { cookie: "authjs.session-token=raw-cookie" } },
    );
}

function redirectTarget(res: Response) {
    return new URL(res.headers.get("location") ?? "").pathname + new URL(res.headers.get("location") ?? "").search;
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.getToken.mockResolvedValue({ id: USER_ID, role: "user" });
    mocks.checkIfItemExistsOnDb.mockResolvedValue(makeUser());
});

describe("GET /api/auth/pwa-bridge/complete session verification", () => {
    it("stores the cookie for a verified user (happy path)", async () => {
        const res = await GET(makeRequest());

        expect(redirectTarget(res)).toBe("/auth/pwa-bridge-done");
        expect(mocks.checkIfItemExistsOnDb).toHaveBeenCalledWith(
            expect.objectContaining({ category: "users", data: { _id: USER_ID } }),
        );
        expect(mocks.completeBridgeSession).toHaveBeenCalledWith(LOGIN_SESSION_ID, "raw-cookie", {});
    });

    it.each([
        ["banned", makeUser({ role: "banned" })],
        ["deleted", null],
    ])("rejects a %s user holding a still-valid cookie", async (_label, user) => {
        mocks.checkIfItemExistsOnDb.mockResolvedValue(user);

        const res = await GET(makeRequest());

        expect(redirectTarget(res)).toBe("/auth/pwa-bridge-done?error=auth_failed");
        expect(mocks.completeBridgeSession).not.toHaveBeenCalled();
    });

    it("fails closed when the user lookup throws", async () => {
        mocks.checkIfItemExistsOnDb.mockRejectedValue(new Error("db down"));

        const res = await GET(makeRequest());

        expect(redirectTarget(res)).toBe("/auth/pwa-bridge-done?error=auth_failed");
        expect(mocks.completeBridgeSession).not.toHaveBeenCalled();
    });
});

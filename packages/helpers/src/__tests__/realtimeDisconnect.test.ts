import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { disconnectRealtimeUser } from "../realtimeDisconnect";
import { isSessionInvalidResponse, SESSION_INVALID_CODE } from "../sessionInvalid";

const USER_ID = "64b7f0c2a1b2c3d4e5f6071a";
const USER_TENANT_ID = "64b7f0c2a1b2c3d4e5f60719";
const TENANT_ID = "64b7f0c2a1b2c3d4e5f60718";
const SECRET = "s".repeat(32);

describe("disconnectRealtimeUser", () => {
    let fetchSpy: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        vi.stubEnv("REALTIME_URL", "http://rt.local");
        vi.stubEnv("WS_SECRET", SECRET);
        vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "socketio");
        fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200 });
        vi.stubGlobal("fetch", fetchSpy);
        vi.spyOn(console, "warn").mockImplementation(() => {});
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("posts a user target to /disconnect with the shared secret", async () => {
        await expect(disconnectRealtimeUser({ userId: USER_ID })).resolves.toBe(true);

        expect(fetchSpy).toHaveBeenCalledWith(
            "http://rt.local/disconnect",
            expect.objectContaining({
                method: "POST",
                headers: expect.objectContaining({ "x-ws-secret": SECRET }),
                body: JSON.stringify({ userId: USER_ID }),
            }),
        );
    });

    it("posts only the membership id for a userTenant target", async () => {
        await disconnectRealtimeUser({ userTenantId: USER_TENANT_ID });
        expect(fetchSpy.mock.calls[0]![1].body).toBe(JSON.stringify({ userTenantId: USER_TENANT_ID }));
    });

    it("posts only the tenant id for a deleted-tenant target", async () => {
        await expect(disconnectRealtimeUser({ tenantId: TENANT_ID })).resolves.toBe(true);
        expect(fetchSpy.mock.calls[0]![1].body).toBe(JSON.stringify({ tenantId: TENANT_ID }));
    });

    it("is a no-op when realtime is disabled (Vercel mode)", async () => {
        vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "none");
        await expect(disconnectRealtimeUser({ userId: USER_ID })).resolves.toBe(false);

        vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "socketio");
        vi.stubEnv("REALTIME_URL", "");
        await expect(disconnectRealtimeUser({ userId: USER_ID })).resolves.toBe(false);

        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("refuses a non-ObjectId target without calling the server", async () => {
        await expect(
            disconnectRealtimeUser({ userId: { $ne: null } as unknown as string }),
        ).resolves.toBe(false);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("never throws when the realtime server is down or rejects", async () => {
        fetchSpy.mockRejectedValueOnce(new Error("ECONNREFUSED"));
        await expect(disconnectRealtimeUser({ userId: USER_ID })).resolves.toBe(false);

        fetchSpy.mockResolvedValueOnce({ ok: false, status: 401 });
        await expect(disconnectRealtimeUser({ userId: USER_ID })).resolves.toBe(false);
    });
});

describe("disconnectRealtimeUser WS_SECRET resolution", () => {
    const V = "0123456789abcdef0123456789abcdef";
    const DERIVED_WS = "c6ccad410b921b46fabc6657eac58ea1a4e18818318268f52154171729d0dae7";
    let fetchSpy: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        vi.stubEnv("REALTIME_URL", "http://rt.local");
        vi.stubEnv("WS_SECRET", "");
        vi.stubEnv("APP_SECRET", "");
        vi.stubEnv("NEXT_PUBLIC_REALTIME_DRIVER", "socketio");
        fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200 });
        vi.stubGlobal("fetch", fetchSpy);
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    const sentSecret = () => fetchSpy.mock.calls[0]![1].headers["x-ws-secret"];

    it("APP_SECRET only → sends the derived WS_SECRET", async () => {
        vi.stubEnv("APP_SECRET", V);
        await expect(disconnectRealtimeUser({ userId: USER_ID })).resolves.toBe(true);
        expect(sentSecret()).toBe(DERIVED_WS);
    });

    it("explicit WS_SECRET is sent unchanged, even with APP_SECRET set", async () => {
        vi.stubEnv("WS_SECRET", SECRET);
        vi.stubEnv("APP_SECRET", V);
        await disconnectRealtimeUser({ userId: USER_ID });
        expect(sentSecret()).toBe(SECRET);
    });

    it("neither set → no fetch", async () => {
        await expect(disconnectRealtimeUser({ userId: USER_ID })).resolves.toBe(false);
        expect(fetchSpy).not.toHaveBeenCalled();
    });
});

describe("isSessionInvalidResponse", () => {
    it("matches only a 401 carrying the session_invalid code", () => {
        expect(isSessionInvalidResponse(401, { err: true, code: SESSION_INVALID_CODE })).toBe(true);
        expect(isSessionInvalidResponse(401, { err: true, message: "x" })).toBe(false);
        expect(isSessionInvalidResponse(403, { err: true, code: SESSION_INVALID_CODE })).toBe(false);
        expect(isSessionInvalidResponse(401, null)).toBe(false);
    });
});

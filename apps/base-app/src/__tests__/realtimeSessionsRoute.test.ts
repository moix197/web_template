import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const SECRET = "w".repeat(32);
const V = "0123456789abcdef0123456789abcdef";
const DERIVED_WS = "c6ccad410b921b46fabc6657eac58ea1a4e18818318268f52154171729d0dae7";
const TENANT = "64b000000000000000000001";
const SESSION = { userId: "64b0000000000000000000a1", userTenantId: "64b0000000000000000000b1", tenantId: TENANT };

const m = vi.hoisted(() => ({ getDataFromDb: vi.fn() }));

vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@moix197/db/server", () => ({ getDataFromDb: m.getDataFromDb }));

import { POST } from "../app/api/realtime/sessions/route";

function makeRequest(body: unknown, headers: Record<string, string> = { "x-ws-secret": SECRET }) {
    return new Request("http://app.local/api/realtime/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body),
    });
}

describe("POST /api/realtime/sessions", () => {
    beforeEach(() => {
        vi.stubEnv("WS_SECRET", SECRET);
        m.getDataFromDb.mockReset();
        vi.spyOn(console, "error").mockImplementation(() => {});
    });
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    it.each([
        ["missing secret", {}],
        ["wrong secret", { "x-ws-secret": "x".repeat(32) }],
    ])("rejects %s without touching the DB", async (_label, headers) => {
        const res = await POST(makeRequest({ sessions: [SESSION] }, headers));
        expect(res.status).toBe(401);
        expect(m.getDataFromDb).not.toHaveBeenCalled();
    });

    it("rejects every request when WS_SECRET and APP_SECRET are unset (Vercel mode)", async () => {
        vi.stubEnv("WS_SECRET", "");
        vi.stubEnv("APP_SECRET", "");
        const res = await POST(makeRequest({ sessions: [SESSION] }, { "x-ws-secret": "" }));
        expect(res.status).toBe(401);
        const derivedRes = await POST(makeRequest({ sessions: [SESSION] }, { "x-ws-secret": DERIVED_WS }));
        expect(derivedRes.status).toBe(401);
    });

    it("accepts the WS_SECRET derived from APP_SECRET when WS_SECRET is unset", async () => {
        vi.stubEnv("WS_SECRET", "");
        vi.stubEnv("APP_SECRET", V);
        m.getDataFromDb.mockResolvedValue([]);
        const res = await POST(makeRequest({ sessions: [SESSION] }, { "x-ws-secret": DERIVED_WS }));
        expect(res.status).toBe(200);
    });

    it("an explicit WS_SECRET is never overridden by APP_SECRET", async () => {
        vi.stubEnv("APP_SECRET", V);
        const res = await POST(makeRequest({ sessions: [SESSION] }, { "x-ws-secret": DERIVED_WS }));
        expect(res.status).toBe(401);
    });

    it.each([["bad JSON", "{nope"], ["bad ids", { sessions: [{ ...SESSION, tenantId: "x" }] }]])(
        "rejects %s with 400",
        async (_label, body) => {
            const res = await POST(makeRequest(body));
            expect(res.status).toBe(400);
            expect(m.getDataFromDb).not.toHaveBeenCalled();
        },
    );

    it("answers 413 for a body past its 64 KiB cap without touching the DB", async () => {
        const res = await POST(makeRequest({ sessions: [SESSION], pad: "x".repeat(70 * 1024) }));
        expect(res.status).toBe(413);
        expect(m.getDataFromDb).not.toHaveBeenCalled();
    });

    it("answers the memberships to disconnect", async () => {
        m.getDataFromDb.mockImplementation(async ({ category }: { category: string }) =>
            category === "users" ? [{ _id: SESSION.userId, role: "banned" }] : category === "tenants" ? [{ _id: TENANT }] : [],
        );
        const res = await POST(makeRequest({ sessions: [SESSION] }));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ err: false, result: { invalidUserTenantIds: [SESSION.userTenantId] } });
    });

    it("answers 503 (no verdict) when the DB fails", async () => {
        m.getDataFromDb.mockRejectedValue(new Error("db down"));
        const res = await POST(makeRequest({ sessions: [SESSION] }));
        expect(res.status).toBe(503);
    });
});

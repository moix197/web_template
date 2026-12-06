import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { buckets, consumeRateLimit, sendVerificationEmail, deleteMany, addItemToDb } = vi.hoisted(() => {
    // In-memory stand-in for the Mongo limiter: counts hits per key
    const buckets = new Map<string, number>();
    const consumeRateLimit = vi.fn(async ({ key, limit }: { key: string; limit: number }) => {
        const count = (buckets.get(key) ?? 0) + 1;
        buckets.set(key, count);
        return { allowed: count <= limit, count, remaining: Math.max(0, limit - count), resetAt: new Date() };
    });
    return { buckets, consumeRateLimit, sendVerificationEmail: vi.fn(), deleteMany: vi.fn(), addItemToDb: vi.fn() };
});

vi.mock("@/lib/customApiHandler", async () => {
    const { apiHandler } = await import("@moix197/next-ui");
    return { customApiHandler: apiHandler };
});
vi.mock("@/data/models/models", () => ({ basicModels: { verificationTokens: { deleteMany } } }));
vi.mock("@/data/models/RateLimitBucket.model", () => ({ default: {} }));
vi.mock("@moix197/mailer", () => ({ sendVerificationEmail }));
vi.mock("@moix197/db/server", () => ({
    connectToDatabase: vi.fn(),
    addItemToDb,
    consumeRateLimit,
}));

import { POST } from "../app/api/auth/send-magic-link/route";
import { getClientIp } from "../lib/rateLimit";

const GENERIC_RESPONSE = { err: false, message: "Magic link sent to your email" };

function makeRequest({ email = "victim@example.com", ip = "203.0.113.7" }: { email?: unknown; ip?: string | null } = {}) {
    return new Request("http://localhost/api/auth/send-magic-link", {
        method: "POST",
        headers: { "content-type": "application/json", ...(ip ? { "x-forwarded-for": `${ip}, 10.0.0.1` } : {}) },
        body: JSON.stringify({ email }),
    });
}

async function send(options?: Parameters<typeof makeRequest>[0]) {
    const res = await POST(makeRequest(options));
    return { status: res.status, body: await res.json() };
}

describe("POST /api/auth/send-magic-link rate limiting", () => {
    beforeEach(() => {
        buckets.clear();
        vi.clearAllMocks();
        vi.stubEnv("SYSTEM_TENANT_ID", "64b000000000000000000001");
        vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    it("sends the link when under both limits", async () => {
        const { status, body } = await send();

        expect(status).toBe(200);
        expect(body).toEqual(expect.objectContaining(GENERIC_RESPONSE));
        expect(deleteMany).toHaveBeenCalledWith({ identifier: "victim@example.com" });
        expect(addItemToDb).toHaveBeenCalledTimes(1);
        expect(sendVerificationEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "victim@example.com" }));
    });

    it("stops mailing and replacing pending links after 3 requests per normalized email, with the same response", async () => {
        for (const [i, email] of ["victim@example.com", "VICTIM@example.com", " victim@Example.com"].entries()) {
            await send({ email: email.trim(), ip: `203.0.113.${i + 1}` });
        }
        expect(sendVerificationEmail).toHaveBeenCalledTimes(3);
        vi.clearAllMocks();

        const { status, body } = await send({ email: "Victim@Example.com", ip: "198.51.100.9" });

        expect(status).toBe(200);
        expect(body).toEqual(expect.objectContaining(GENERIC_RESPONSE));
        expect(sendVerificationEmail).not.toHaveBeenCalled();
        expect(deleteMany).not.toHaveBeenCalled();
        expect(addItemToDb).not.toHaveBeenCalled();
    });

    it("blocks an IP after 10 requests and doesn't count those against the email", async () => {
        for (let i = 0; i < 10; i++) await send({ email: `user${i}@example.com` });
        vi.clearAllMocks();

        const { body } = await send({ email: "fresh@example.com" });

        expect(body).toEqual(expect.objectContaining(GENERIC_RESPONSE));
        expect(sendVerificationEmail).not.toHaveBeenCalled();
        expect(consumeRateLimit).toHaveBeenCalledTimes(1);
        expect(consumeRateLimit).toHaveBeenCalledWith(expect.objectContaining({ key: "magic-link:ip:203.0.113.7" }));
    });

    it("skips the IP limit (not a shared bucket) when the client IP is unknown, keeping the email limit", async () => {
        for (let i = 0; i < 15; i++) await send({ email: `user${i}@example.com`, ip: null });

        expect(sendVerificationEmail).toHaveBeenCalledTimes(15);
        const keys = consumeRateLimit.mock.calls.map(([params]) => params.key);
        expect(keys.every((key) => key.startsWith("magic-link:email:"))).toBe(true);

        for (let i = 0; i < 3; i++) await send({ ip: null });
        expect(sendVerificationEmail).toHaveBeenCalledTimes(18);
        await send({ ip: null });
        expect(sendVerificationEmail).toHaveBeenCalledTimes(18);
    });

    it("reads limits and window from env", async () => {
        vi.stubEnv("MAGIC_LINK_RATE_LIMIT_PER_EMAIL", "1");
        vi.stubEnv("MAGIC_LINK_RATE_LIMIT_WINDOW_MS", "60000");

        await send();
        await send();

        expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
        expect(consumeRateLimit).toHaveBeenCalledWith(expect.objectContaining({ limit: 1, windowMs: 60000 }));
    });

    it("never stores the raw email in the limiter key", async () => {
        await send();
        const keys = consumeRateLimit.mock.calls.map(([params]) => params.key);
        expect(keys.some((key) => key.startsWith("magic-link:email:"))).toBe(true);
        expect(keys.join()).not.toContain("victim");
    });

    it("rejects invalid input before consuming any limit", async () => {
        const { status } = await send({ email: "not-an-email" });
        expect(status).toBe(400);
        expect(consumeRateLimit).not.toHaveBeenCalled();
        expect(sendVerificationEmail).not.toHaveBeenCalled();
    });
});

describe("getClientIp", () => {
    const withHeaders = (headers: Record<string, string>) => new Request("http://localhost/", { headers });

    it("uses the first x-forwarded-for entry", () => {
        expect(getClientIp(withHeaders({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    });

    it("falls back to x-real-ip", () => {
        expect(getClientIp(withHeaders({ "x-real-ip": "2001:db8::1" }))).toBe("2001:db8::1");
    });

    it("ignores non-IP values", () => {
        expect(getClientIp(withHeaders({ "x-forwarded-for": "evil<script>", "x-real-ip": "203.0.113.9" }))).toBe("203.0.113.9");
    });

    it("returns null when nothing is valid and warns once per instance", async () => {
        vi.resetModules();
        const { getClientIp: freshGetClientIp } = await import("../lib/rateLimit");
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

        expect(freshGetClientIp(withHeaders({}))).toBeNull();
        expect(freshGetClientIp(withHeaders({ "x-forwarded-for": "not-an-ip" }))).toBeNull();

        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("X-Forwarded-For"));
        warn.mockRestore();
    });
});

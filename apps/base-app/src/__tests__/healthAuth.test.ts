import { describe, it, expect, vi, afterEach } from "vitest";
import { isHealthRequestAuthorized, rejectUnauthorizedHealthRequest } from "../lib/healthAuth";

function makeRequest(authorization?: string) {
    return new Request("http://localhost/api/health/detailed", {
        headers: authorization ? { authorization } : {},
    });
}

describe("isHealthRequestAuthorized", () => {
    it("accepts the exact bearer secret", () => {
        expect(isHealthRequestAuthorized("Bearer s3cret", "s3cret")).toBe(true);
    });

    it("rejects a wrong secret", () => {
        expect(isHealthRequestAuthorized("Bearer wrong", "s3cret")).toBe(false);
    });

    it("rejects a missing header", () => {
        expect(isHealthRequestAuthorized(null, "s3cret")).toBe(false);
    });

    it("rejects the raw secret without the Bearer prefix", () => {
        expect(isHealthRequestAuthorized("s3cret", "s3cret")).toBe(false);
    });

    it("fails closed when HEALTH_SECRET is unset or empty", () => {
        expect(isHealthRequestAuthorized("Bearer ", "")).toBe(false);
        expect(isHealthRequestAuthorized("Bearer undefined", undefined)).toBe(false);
    });
});

describe("rejectUnauthorizedHealthRequest", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("returns null (allowed) for a valid bearer token", () => {
        vi.stubEnv("HEALTH_SECRET", "s3cret");
        expect(rejectUnauthorizedHealthRequest(makeRequest("Bearer s3cret"))).toBeNull();
    });

    it("returns 401 for a missing token", async () => {
        vi.stubEnv("HEALTH_SECRET", "s3cret");
        const res = rejectUnauthorizedHealthRequest(makeRequest());
        expect(res?.status).toBe(401);
        expect(await res?.json()).toEqual(expect.objectContaining({ err: true }));
    });

    it("returns 401 when HEALTH_SECRET is not configured, even with a token", () => {
        vi.stubEnv("HEALTH_SECRET", "");
        expect(rejectUnauthorizedHealthRequest(makeRequest("Bearer "))?.status).toBe(401);
    });
});

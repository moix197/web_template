import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { extractIp } from "../extractIp.js";

function makeReq(headers: Record<string, string>, ip?: string) {
  return {
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    ip,
  } as unknown as import("next/server").NextRequest;
}

describe("extractIp", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("RATE_LIMIT_TRUSTED_PROXY=true", () => {
    beforeEach(() => {
      vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "true");
    });

    it("returns the first entry from x-forwarded-for (comma-separated)", () => {
      const req = makeReq({ "x-forwarded-for": "203.0.113.1, 10.0.0.1" });
      expect(extractIp(req)).toBe("203.0.113.1");
    });

    it("trims whitespace from the first x-forwarded-for entry", () => {
      const req = makeReq({ "x-forwarded-for": "  203.0.113.1  , 10.0.0.1" });
      expect(extractIp(req)).toBe("203.0.113.1");
    });

    it("falls back to x-real-ip when x-forwarded-for is absent", () => {
      const req = makeReq({ "x-real-ip": "198.51.100.5" });
      expect(extractIp(req)).toBe("198.51.100.5");
    });

    it("falls back to req.ip when both forwarded headers are absent", () => {
      const req = makeReq({}, "1.2.3.4");
      expect(extractIp(req)).toBe("1.2.3.4");
    });

    it("returns 'unknown' when all sources are absent", () => {
      const req = makeReq({});
      expect(extractIp(req)).toBe("unknown");
    });
  });

  describe("RATE_LIMIT_TRUSTED_PROXY not set (default — skip forwarded headers)", () => {
    beforeEach(() => {
      vi.unstubAllEnvs(); // ensure unset
    });

    it("does NOT use x-forwarded-for — falls through to req.ip", () => {
      const req = makeReq({ "x-forwarded-for": "203.0.113.1, 10.0.0.1" }, "192.0.2.1");
      expect(extractIp(req)).toBe("192.0.2.1");
    });

    it("does NOT use x-forwarded-for — returns 'unknown' when req.ip absent", () => {
      const req = makeReq({ "x-forwarded-for": "203.0.113.1" });
      expect(extractIp(req)).toBe("unknown");
    });

    it("does NOT use x-real-ip", () => {
      const req = makeReq({ "x-real-ip": "198.51.100.5" }, "10.0.0.9");
      expect(extractIp(req)).toBe("10.0.0.9");
    });
  });

  describe("RATE_LIMIT_TRUSTED_PROXY='false' (explicit string false)", () => {
    beforeEach(() => {
      vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "false");
    });

    it("does NOT use x-forwarded-for", () => {
      const req = makeReq({ "x-forwarded-for": "203.0.113.1" }, "10.0.0.1");
      expect(extractIp(req)).toBe("10.0.0.1");
    });

    it("returns 'unknown' when req.ip also absent", () => {
      const req = makeReq({ "x-forwarded-for": "203.0.113.1" });
      expect(extractIp(req)).toBe("unknown");
    });
  });
});

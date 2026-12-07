import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  clientIpKey,
  extractIp,
  ipRateLimitKey,
  isPrivateOrLoopbackIp,
  normalizeIp,
  resolveTrustedProxyHops,
} from "../extractIp";

function makeReq(headers: Record<string, string>, ip?: string) {
  return {
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    ip,
  } as unknown as import("next/server").NextRequest;
}

describe("extractIp", () => {
  beforeEach(() => {
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("RATE_LIMIT_TRUSTED_PROXY=true (one proxy hop)", () => {
    beforeEach(() => {
      vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "true");
    });

    it("uses the rightmost x-forwarded-for entry (the one the proxy appended)", () => {
      const req = makeReq({ "x-forwarded-for": "203.0.113.1, 198.51.100.7" });
      expect(extractIp(req)).toBe("198.51.100.7");
    });

    // Regression: the leftmost entry is client-supplied when the proxy appends.
    it("ignores client-spoofed leftmost entries", () => {
      const spoofs = ["1.1.1.1", "2.2.2.2", "3.3.3.3"].map((fake) =>
        extractIp(makeReq({ "x-forwarded-for": `${fake}, 198.51.100.7` })),
      );
      expect(new Set(spoofs)).toEqual(new Set(["198.51.100.7"]));
    });

    it("uses a single overwritten x-forwarded-for value", () => {
      expect(extractIp(makeReq({ "x-forwarded-for": "  203.0.113.1  " }))).toBe("203.0.113.1");
    });

    it("returns null when the proxy-written entry is not an IP", () => {
      expect(extractIp(makeReq({ "x-forwarded-for": "203.0.113.1, evil<script>" }))).toBeNull();
    });

    it("falls back to x-real-ip when x-forwarded-for is absent", () => {
      expect(extractIp(makeReq({ "x-real-ip": "198.51.100.5" }))).toBe("198.51.100.5");
    });

    it("falls back to req.ip when both forwarded headers are absent", () => {
      expect(extractIp(makeReq({}, "1.2.3.4"))).toBe("1.2.3.4");
    });

    it("returns null when all sources are absent", () => {
      expect(extractIp(makeReq({}))).toBeNull();
    });
  });

  describe("RATE_LIMIT_TRUSTED_PROXY=2 (CDN + proxy)", () => {
    it("uses the second entry from the right", () => {
      vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "2");
      const req = makeReq({ "x-forwarded-for": "6.6.6.6, 203.0.113.9, 10.0.0.2" });
      expect(extractIp(req)).toBe("203.0.113.9");
    });

    // Regression: fewer entries than hops used to fall back to the leftmost, client-supplied entry.
    it("returns null (no trusted IP) when there are fewer entries than hops", () => {
      vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "2");
      expect(extractIp(makeReq({ "x-forwarded-for": "203.0.113.9" }))).toBeNull();
    });
  });

  describe("RATE_LIMIT_TRUSTED_PROXY unset (default — forwarded headers ignored)", () => {
    it("does NOT use x-forwarded-for — falls through to req.ip", () => {
      const req = makeReq({ "x-forwarded-for": "203.0.113.1, 10.0.0.1" }, "192.0.2.1");
      expect(extractIp(req)).toBe("192.0.2.1");
    });

    it("returns null when req.ip is absent", () => {
      expect(extractIp(makeReq({ "x-forwarded-for": "203.0.113.1" }))).toBeNull();
    });

    it("does NOT use x-real-ip", () => {
      expect(extractIp(makeReq({ "x-real-ip": "198.51.100.5" }, "10.0.0.9"))).toBe("10.0.0.9");
    });

    it("treats 'false' and '0' as untrusted", () => {
      for (const value of ["false", "0"]) {
        vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", value);
        expect(extractIp(makeReq({ "x-forwarded-for": "203.0.113.1" }))).toBeNull();
      }
    });
  });

  describe("VERCEL set", () => {
    beforeEach(() => {
      vi.stubEnv("VERCEL", "1");
    });

    it("uses Vercel's x-real-ip without RATE_LIMIT_TRUSTED_PROXY", () => {
      const req = makeReq({ "x-real-ip": "203.0.113.4", "x-forwarded-for": "6.6.6.6" });
      expect(extractIp(req)).toBe("203.0.113.4");
    });

    it("falls back to the x-forwarded-for value Vercel writes", () => {
      expect(extractIp(makeReq({ "x-forwarded-for": "203.0.113.4" }))).toBe("203.0.113.4");
    });
  });
});

describe("normalizeIp", () => {
  it.each([
    ["203.0.113.1", "203.0.113.1"],
    ["203.0.113.1:8080", "203.0.113.1"],
    ["2001:DB8:0:0::1", "2001:db8::1"],
    ["[2001:db8::1]:443", "2001:db8::1"],
    ["::ffff:203.0.113.1", "203.0.113.1"],
    ["::FFFF:cb00:7101", "203.0.113.1"],
    ["fe80::1%eth0", "fe80::1"],
  ])("normalizes %s to %s", (raw, expected) => {
    expect(normalizeIp(raw)).toBe(expected);
  });

  it.each(["", "unknown", "evil<script>", "999.1.1.1", "1.2.3", "a".repeat(5000)])(
    "rejects %s",
    (raw) => {
      expect(normalizeIp(raw)).toBeNull();
    },
  );
});

describe("resolveTrustedProxyHops", () => {
  it.each([
    [undefined, 0],
    ["", 0],
    ["false", 0],
    ["yes", 0],
    ["-1", 0],
    ["true", 1],
    ["TRUE", 1],
    ["1", 1],
    ["3", 3],
  ])("%s → %d", (raw, expected) => {
    expect(resolveTrustedProxyHops(raw)).toBe(expected);
  });
});

describe("ipRateLimitKey / clientIpKey", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("keeps IPv4 addresses as is", () => {
    expect(ipRateLimitKey("203.0.113.7")).toBe("203.0.113.7");
  });

  // Regression: IPv6 clients were keyed per /128, so one /64 had 2^64 buckets.
  it("keys IPv6 by its /64 prefix", () => {
    expect(ipRateLimitKey("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe("2001:db8:1:2::/64");
    expect(ipRateLimitKey("2001:db8:1:2::1")).toBe("2001:db8:1:2::/64");
    expect(ipRateLimitKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(ipRateLimitKey("::1")).toBe("0:0:0:0::/64");
  });

  it("clientIpKey reduces the extracted IPv6 to /64 while extractIp keeps the full address", () => {
    vi.stubEnv("VERCEL", "1");
    const req = makeReq({ "x-real-ip": "2001:DB8:1:2:0:0:0:9" });
    expect(extractIp(req)).toBe("2001:db8:1:2::9");
    expect(clientIpKey(req)).toBe("2001:db8:1:2::/64");
    expect(clientIpKey(makeReq({}))).toBeNull();
  });
});

describe("isPrivateOrLoopbackIp", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.20.0.5", "192.168.1.1", "::1", "fd00::1", "fe80::1"])(
    "flags %s", (ip) => expect(isPrivateOrLoopbackIp(ip)).toBe(true));

  it.each(["203.0.113.7", "8.8.8.8", "2001:db8::1", "not-an-ip"])(
    "does not flag %s", (ip) => expect(isPrivateOrLoopbackIp(ip)).toBe(false));
});

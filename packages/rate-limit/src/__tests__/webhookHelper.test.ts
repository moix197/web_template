import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { WEBHOOK_CONFIGS, rateLimitWebhook } from "../webhookHelper";

// Mock rateLimit so tests are pure key-derivation checks with no store/Redis.
vi.mock("../rateLimit.js", () => ({
  rateLimit: vi.fn().mockResolvedValue({ allowed: true, limit: 300, remaining: 299, resetAt: 0, retryAfter: 0 }),
}));

import { rateLimit } from "../rateLimit";
import type { RateLimitDeps, RateLimitStore, WebhookSource } from "../types";

/** A value whose type is only known at runtime (e.g. read from config); the test exercises the runtime guard. */
function fromRuntime<T>(value: unknown): T {
  return value as T;
}

function makeReq(headers: Record<string, string>, ip?: string) {
  return {
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    ip,
    url: "https://example.com/api/webhooks/test",
  } as unknown as import("next/server").NextRequest;
}

const mockRateLimit = vi.mocked(rateLimit);

describe("WEBHOOK_CONFIGS — key derivation", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe("paypal", () => {
    it("uses paypal-transmission-id when present", () => {
      const req = makeReq({ "paypal-transmission-id": "txn-abc123" });
      expect(WEBHOOK_CONFIGS.paypal.deriveKey(req)).toBe("txn-abc123");
    });

    it("falls back to first 16 chars of paypal-auth-signature when transmission-id absent", () => {
      const sig = "abcdef1234567890ABCDEF1234567890abcdef1234567890ABCDEF1234567890";
      const req = makeReq({ "paypal-auth-signature": sig });
      expect(WEBHOOK_CONFIGS.paypal.deriveKey(req)).toBe("abcdef1234567890");
    });

    it("returns deterministic fallback 'paypal:no-id' when both headers absent", () => {
      const req = makeReq({});
      expect(WEBHOOK_CONFIGS.paypal.deriveKey(req)).toBe("paypal:no-id");
    });

    it("prefers transmission-id even when auth-signature is also present", () => {
      const req = makeReq({
        "paypal-transmission-id": "prefer-me",
        "paypal-auth-signature": "abcdef1234567890xyz",
      });
      expect(WEBHOOK_CONFIGS.paypal.deriveKey(req)).toBe("prefer-me");
    });
  });

  describe("mercadopago", () => {
    it("keys by extractIp — returns req.ip when proxy not trusted", () => {
      vi.unstubAllEnvs();
      const req = makeReq({}, "1.2.3.4");
      expect(WEBHOOK_CONFIGS.mercadopago.deriveKey(req)).toBe("1.2.3.4");
    });

    it("keys by the proxy-appended (rightmost) x-forwarded-for entry when RATE_LIMIT_TRUSTED_PROXY=true", () => {
      vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "true");
      const req = makeReq({ "x-forwarded-for": "6.6.6.6, 203.0.113.5" });
      expect(WEBHOOK_CONFIGS.mercadopago.deriveKey(req)).toBe("203.0.113.5");
    });

    it("shares one 'unknown' bucket per source when there is no valid IP", () => {
      vi.unstubAllEnvs();
      expect(WEBHOOK_CONFIGS.mercadopago.deriveKey(makeReq({}))).toBe("unknown");
    });
  });

  describe("gmail", () => {
    it("uses constant key 'gmail-push'", () => {
      const req = makeReq({});
      expect(WEBHOOK_CONFIGS.gmail.deriveKey(req)).toBe("gmail-push");
    });
  });

  describe("generic", () => {
    it("keys by extractIp — returns req.ip when proxy not trusted", () => {
      vi.unstubAllEnvs();
      const req = makeReq({}, "9.9.9.9");
      expect(WEBHOOK_CONFIGS.generic.deriveKey(req)).toBe("9.9.9.9");
    });
  });
});

describe("rateLimitWebhook", () => {
  beforeEach(() => {
    mockRateLimit.mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("passes the derived key as policy.key to rateLimit()", async () => {
    const req = makeReq({ "paypal-transmission-id": "txn-xyz" }, undefined);
    await rateLimitWebhook(req, { source: "paypal" });

    expect(mockRateLimit).toHaveBeenCalledOnce();
    const [, policy] = mockRateLimit.mock.calls[0]!;
    expect(policy.key).toBe("txn-xyz");
  });

  it("merges caller policy over defaultPolicy (caller wins)", async () => {
    const req = makeReq({ "paypal-transmission-id": "txn-789" });
    await rateLimitWebhook(req, { source: "paypal", policy: { limit: 5 } });

    const [, policy] = mockRateLimit.mock.calls[0]!;
    expect(policy.limit).toBe(5);
    // strategy inherited from default
    expect(policy.strategy).toBe("fixed-window");
  });

  it("caller policy windowMs override is preserved", async () => {
    const req = makeReq({}, "1.1.1.1");
    await rateLimitWebhook(req, { source: "mercadopago", policy: { windowMs: 30_000 } });

    const [, policy] = mockRateLimit.mock.calls[0]!;
    expect(policy.windowMs).toBe(30_000);
    expect(policy.limit).toBe(200); // from default
  });

  it("gmail passes the constant 'gmail-push' key to rateLimit()", async () => {
    const req = makeReq({});
    await rateLimitWebhook(req, { source: "gmail" });

    const [, policy] = mockRateLimit.mock.calls[0]!;
    expect(policy.key).toBe("gmail-push");
  });

  it("injects deps into rateLimit() when provided", async () => {
    const fakeDeps: RateLimitDeps = {
      store: { get: vi.fn<RateLimitStore["get"]>(), increment: vi.fn<RateLimitStore["increment"]>() },
    };
    const req = makeReq({});
    await rateLimitWebhook(req, { source: "generic", deps: fakeDeps });

    const [, , deps] = mockRateLimit.mock.calls[0]!;
    expect(deps).toBe(fakeDeps);
  });

  it("throws a descriptive error for unknown source at runtime", async () => {
    const req = makeReq({});
    // Simulates a runtime-dynamic source string the type system cannot see
    const source: WebhookSource = fromRuntime("unknown-source");
    await expect(rateLimitWebhook(req, { source })).rejects.toThrow(/unknown source/);
  });
});

import { describe, it, expect } from "vitest";
import { resolveRateLimitPolicy } from "../resolvePolicy";
import { DEFAULT_RATE_LIMIT_POLICY, RateLimitPolicyError } from "../types";
import type { RateLimitPolicy } from "../types";

const CUSTOM_POLICY: RateLimitPolicy = {
  strategy: "fixed-window",
  limit: 10,
  windowMs: 60_000,
  keyBy: ["userTenantId"],
};

describe("resolveRateLimitPolicy", () => {
  it("returns DEFAULT_RATE_LIMIT_POLICY when called with undefined", () => {
    expect(resolveRateLimitPolicy(undefined)).toBe(DEFAULT_RATE_LIMIT_POLICY);
  });

  it("returns DEFAULT_RATE_LIMIT_POLICY when called with no argument", () => {
    expect(resolveRateLimitPolicy()).toBe(DEFAULT_RATE_LIMIT_POLICY);
  });

  it("returns the provided policy unchanged when an explicit policy is passed", () => {
    expect(resolveRateLimitPolicy(CUSTOM_POLICY)).toBe(CUSTOM_POLICY);
  });

  it("does not mutate the provided explicit policy", () => {
    const result = resolveRateLimitPolicy(CUSTOM_POLICY);
    expect(result).toEqual(CUSTOM_POLICY);
  });

  it("returns false when the opt-out sentinel false is passed", () => {
    expect(resolveRateLimitPolicy(false)).toBe(false);
  });

  it("returns false (not DEFAULT) when false is passed — no fallback applied", () => {
    const result = resolveRateLimitPolicy(false);
    expect(result).not.toBe(DEFAULT_RATE_LIMIT_POLICY);
    expect(result).toBe(false);
  });
});

describe("resolveRateLimitPolicy — invalid policies fail at route definition", () => {
  // Regression: token-bucket + siteWideLimit only threw at request time, and
  // only for a request with no client IP.
  it("throws for siteWideLimit on a token-bucket policy", () => {
    const policy: RateLimitPolicy = {
      strategy: "token-bucket", limit: 5, windowMs: 0, burst: 5, rate: 1,
      keyBy: ["ip"], noIpFallback: { siteWideLimit: 10 },
    };
    expect(() => resolveRateLimitPolicy(policy)).toThrow(RateLimitPolicyError);
  });

  it("accepts siteWideLimit on a fixed-window policy", () => {
    const policy: RateLimitPolicy = {
      strategy: "fixed-window", limit: 5, windowMs: 60_000, keyBy: ["ip"], noIpFallback: { siteWideLimit: 10 },
    };
    expect(resolveRateLimitPolicy(policy)).toBe(policy);
  });
});

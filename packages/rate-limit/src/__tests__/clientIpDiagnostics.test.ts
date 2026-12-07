import { describe, it, expect, vi } from "vitest";
import { checkClientIpConfiguration, describeClientIpConfigProblem } from "../clientIpDiagnostics";

describe("describeClientIpConfigProblem", () => {
  it("is silent outside production", () => {
    expect(describeClientIpConfigProblem({ NODE_ENV: "development" })).toBeNull();
  });

  it("is silent on Vercel or with a valid hop count", () => {
    expect(describeClientIpConfigProblem({ NODE_ENV: "production", VERCEL: "1" })).toBeNull();
    expect(describeClientIpConfigProblem({ NODE_ENV: "production", RATE_LIMIT_TRUSTED_PROXY: "1" })).toBeNull();
    expect(describeClientIpConfigProblem({ NODE_ENV: "production", RATE_LIMIT_TRUSTED_PROXY: "true" })).toBeNull();
  });

  // Regression: default Docker silently ran with every per-IP limit off.
  it("reports production without VERCEL or a hop count", () => {
    const problem = describeClientIpConfigProblem({ NODE_ENV: "production" });
    expect(problem).toContain("PER-IP RATE LIMITS ARE DISABLED");
    expect(problem).toContain("RATE_LIMIT_TRUSTED_PROXY");
    expect(problem).toContain("$proxy_add_x_forwarded_for");
    expect(problem?.split("\n").length).toBeGreaterThan(3);
  });

  it("names an invalid hop count", () => {
    expect(describeClientIpConfigProblem({ NODE_ENV: "production", RATE_LIMIT_TRUSTED_PROXY: "yes" }))
      .toContain('RATE_LIMIT_TRUSTED_PROXY="yes" is not a valid hop count');
  });

  it("checks outside production too when RATE_LIMIT_REQUIRE_CLIENT_IP=true", () => {
    expect(describeClientIpConfigProblem({ NODE_ENV: "development", RATE_LIMIT_REQUIRE_CLIENT_IP: "true" })).not.toBeNull();
  });
});

describe("checkClientIpConfiguration", () => {
  it("logs at error level and does not throw by default", () => {
    const logError = vi.fn();
    expect(() => checkClientIpConfiguration({ NODE_ENV: "production" }, logError)).not.toThrow();
    expect(logError).toHaveBeenCalledWith(expect.stringContaining("PER-IP RATE LIMITS ARE DISABLED"));
  });

  it("throws in strict mode (RATE_LIMIT_REQUIRE_CLIENT_IP=true)", () => {
    const logError = vi.fn();
    expect(() =>
      checkClientIpConfiguration({ NODE_ENV: "production", RATE_LIMIT_REQUIRE_CLIENT_IP: "true" }, logError),
    ).toThrow("PER-IP RATE LIMITS ARE DISABLED");
  });

  it("does nothing when configured", () => {
    const logError = vi.fn();
    checkClientIpConfiguration({ NODE_ENV: "production", RATE_LIMIT_TRUSTED_PROXY: "2", RATE_LIMIT_REQUIRE_CLIENT_IP: "true" }, logError);
    expect(logError).not.toHaveBeenCalled();
  });
});

import { describe, it, expect } from "vitest";
import { RateLimitError } from "../errors.js";

describe("RateLimitError", () => {
  const now = Date.now();
  const resetAt = now + 60_000; // 60 seconds from now
  const retryAfter = 60;

  it("sets statusCode to 429", () => {
    const err = new RateLimitError({ limit: 5, remaining: 0, resetAt, retryAfter });
    expect(err.statusCode).toBe(429);
  });

  it("sets name to RateLimitError", () => {
    const err = new RateLimitError({ limit: 5, remaining: 0, resetAt, retryAfter });
    expect(err.name).toBe("RateLimitError");
  });

  it("produces the canonical message with retryAfter seconds", () => {
    const err = new RateLimitError({ limit: 5, remaining: 0, resetAt, retryAfter });
    expect(err.message).toBe("Rate limit exceeded. Retry after 60s.");
  });

  it("X-RateLimit-Limit header equals limit as string", () => {
    const err = new RateLimitError({ limit: 5, remaining: 0, resetAt, retryAfter });
    expect(err.headers["X-RateLimit-Limit"]).toBe("5");
  });

  it("X-RateLimit-Remaining header equals remaining as string", () => {
    const err = new RateLimitError({ limit: 5, remaining: 0, resetAt, retryAfter });
    expect(err.headers["X-RateLimit-Remaining"]).toBe("0");
  });

  it("X-RateLimit-Reset header is seconds-since-epoch (Math.floor(resetAt / 1000))", () => {
    const err = new RateLimitError({ limit: 5, remaining: 0, resetAt, retryAfter });
    expect(err.headers["X-RateLimit-Reset"]).toBe(String(Math.floor(resetAt / 1000)));
  });

  it("Retry-After header equals retryAfter in seconds as string", () => {
    const err = new RateLimitError({ limit: 5, remaining: 0, resetAt, retryAfter });
    expect(err.headers["Retry-After"]).toBe("60");
  });

  it("is an instance of Error", () => {
    const err = new RateLimitError({ limit: 5, remaining: 0, resetAt, retryAfter });
    expect(err).toBeInstanceOf(Error);
  });

  it("all 4 required headers are present", () => {
    const err = new RateLimitError({ limit: 5, remaining: 0, resetAt, retryAfter });
    expect(Object.keys(err.headers)).toEqual(
      expect.arrayContaining([
        "X-RateLimit-Limit",
        "X-RateLimit-Remaining",
        "X-RateLimit-Reset",
        "Retry-After",
      ])
    );
    expect(Object.keys(err.headers)).toHaveLength(4);
  });
});

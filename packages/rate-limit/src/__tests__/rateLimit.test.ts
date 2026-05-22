import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { rateLimit } from "../rateLimit.js";
import { RateLimitError } from "../errors.js";
import { createMemoryStore } from "../stores/memoryStore.js";
import type { Clock, RateLimitDeps, RateLimitPolicy, RateLimitStore } from "../types.js";

function makeRequest(url = "http://localhost/api/test"): Request {
  return new Request(url);
}

function makePolicy(overrides?: Partial<RateLimitPolicy>): RateLimitPolicy {
  return {
    strategy: "fixed-window",
    limit: 3,
    windowMs: 10_000,
    key: "test-bucket",
    ...overrides,
  } as RateLimitPolicy;
}

function makeClock(now: number): Clock {
  return { now: () => now };
}

describe("rateLimit — RATE_LIMIT_ENABLED=false bypass", () => {
  afterEach(() => {
    delete process.env.RATE_LIMIT_ENABLED;
  });

  it("returns allowed:true immediately without touching the store", async () => {
    process.env.RATE_LIMIT_ENABLED = "false";
    const store: RateLimitStore = {
      get: vi.fn(),
      increment: vi.fn(),
    };
    const result = await rateLimit(makeRequest(), makePolicy(), { store });
    expect(result.allowed).toBe(true);
    expect(store.get).not.toHaveBeenCalled();
    expect(store.increment).not.toHaveBeenCalled();
  });

  it("returns limit and remaining equal to policy.limit", async () => {
    process.env.RATE_LIMIT_ENABLED = "false";
    const result = await rateLimit(makeRequest(), makePolicy({ limit: 5 }));
    expect(result.limit).toBe(5);
    expect(result.remaining).toBe(5);
    expect(result.resetAt).toBe(0);
    expect(result.retryAfter).toBe(0);
  });
});

describe("rateLimit — under limit (enforce mode)", () => {
  afterEach(() => {
    delete process.env.RATE_LIMIT_ENABLED;
  });

  it("returns allowed:true when count is below limit", async () => {
    const store = createMemoryStore();
    const deps: RateLimitDeps = { store, clock: makeClock(5_000) };
    const result = await rateLimit(makeRequest(), makePolicy({ limit: 3 }), deps);
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(2);
  });

  it("DI override of deps.store is honored", async () => {
    let called = false;
    const customStore: RateLimitStore = {
      get: vi.fn().mockResolvedValue(null),
      increment: vi.fn().mockImplementation(async (_key: string, windowMs: number) => {
        called = true;
        return { count: 1, expiresAt: Date.now() + windowMs };
      }),
    };
    const deps: RateLimitDeps = { store: customStore, clock: makeClock(5_000) };
    await rateLimit(makeRequest(), makePolicy(), deps);
    expect(called).toBe(true);
  });
});

describe("rateLimit — over limit (enforce mode)", () => {
  afterEach(() => {
    delete process.env.RATE_LIMIT_ENABLED;
  });

  it("throws RateLimitError when count exceeds limit", async () => {
    const store = createMemoryStore();
    const deps: RateLimitDeps = { store, clock: makeClock(5_000) };
    const policy = makePolicy({ limit: 2 });
    await rateLimit(makeRequest(), policy, deps); // count=1
    await rateLimit(makeRequest(), policy, deps); // count=2
    await expect(rateLimit(makeRequest(), policy, deps)).rejects.toThrow(RateLimitError); // count=3
  });

  it("thrown RateLimitError has all 4 required headers", async () => {
    const store = createMemoryStore();
    const deps: RateLimitDeps = { store, clock: makeClock(5_000) };
    const policy = makePolicy({ limit: 1 });
    await rateLimit(makeRequest(), policy, deps); // count=1, still allowed (count <= limit)
    let caughtErr: RateLimitError | undefined;
    try {
      await rateLimit(makeRequest(), policy, deps); // count=2, over limit
    } catch (err) {
      caughtErr = err as RateLimitError;
    }
    expect(caughtErr).toBeInstanceOf(RateLimitError);
    expect(caughtErr!.headers["X-RateLimit-Limit"]).toBe("1");
    expect(caughtErr!.headers["X-RateLimit-Remaining"]).toBe("0");
    expect(caughtErr!.headers["X-RateLimit-Reset"]).toBeDefined();
    expect(caughtErr!.headers["Retry-After"]).toBeDefined();
  });

  it("calls logger.warn on limit hit in enforce mode", async () => {
    const store = createMemoryStore();
    const warnSpy = vi.fn();
    const deps: RateLimitDeps = {
      store,
      clock: makeClock(5_000),
      logger: { warn: warnSpy },
    };
    const policy = makePolicy({ limit: 1 });
    await rateLimit(makeRequest(), policy, deps); // count=1 — allowed
    await expect(rateLimit(makeRequest(), policy, deps)).rejects.toThrow(RateLimitError);
    expect(warnSpy).toHaveBeenCalledWith("rate limit exceeded", expect.objectContaining({ key: expect.any(String) }));
  });
});

describe("rateLimit — observe mode", () => {
  afterEach(() => {
    delete process.env.RATE_LIMIT_ENABLED;
  });

  it("returns allowed:true even when over limit in observe mode", async () => {
    const store = createMemoryStore();
    const deps: RateLimitDeps = { store, clock: makeClock(5_000) };
    const policy = makePolicy({ limit: 1, observe: true });
    await rateLimit(makeRequest(), policy, deps); // count=1
    const result = await rateLimit(makeRequest(), policy, deps); // count=2, over limit but observe
    expect(result.allowed).toBe(true);
  });

  it("calls logger.warn in observe mode when over limit", async () => {
    const store = createMemoryStore();
    const warnSpy = vi.fn();
    const deps: RateLimitDeps = {
      store,
      clock: makeClock(5_000),
      logger: { warn: warnSpy },
    };
    const policy = makePolicy({ limit: 1, observe: true });
    await rateLimit(makeRequest(), policy, deps); // count=1
    await rateLimit(makeRequest(), policy, deps); // count=2 — observe, no throw
    expect(warnSpy).toHaveBeenCalledOnce();
  });

  it("does not throw in observe mode", async () => {
    const store = createMemoryStore();
    const deps: RateLimitDeps = { store, clock: makeClock(5_000) };
    const policy = makePolicy({ limit: 1, observe: true });
    await rateLimit(makeRequest(), policy, deps);
    // This should not throw
    await expect(rateLimit(makeRequest(), policy, deps)).resolves.toBeDefined();
  });
});

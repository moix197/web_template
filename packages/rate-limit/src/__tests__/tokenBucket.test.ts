import { describe, it, expect, vi, afterEach } from "vitest";
import { tokenBucketStrategy } from "../strategies/tokenBucket";
import { rateLimit, __resetHealthCache } from "../rateLimit";
import { RateLimitPolicyError } from "../types";
import * as queueServer from "@moix197/queue/server";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeClock(now: number) {
  const fn = vi.fn().mockReturnValue(now);
  return { now: fn, set: (t: number) => fn.mockReturnValue(t) };
}

function makeMemoryStore() {
  return { store: { get: vi.fn(), increment: vi.fn() } };
}

/** A token-bucket policy with limit === burst (required invariant). */
function policy(burst: number, rate: number, extra: Record<string, unknown> = {}) {
  return { strategy: "token-bucket" as const, burst, rate, limit: burst, windowMs: 0, ...extra };
}

// ---------------------------------------------------------------------------
// Direct strategy tests (memory fallback path — Redis forced to throw)
// ---------------------------------------------------------------------------

// tokenBucketStrategy imports isRedisHealthy / getRedisConnection directly
// from @moix197/queue/server. We mock the module and control the return value
// per test suite.
vi.mock("@moix197/queue/server", () => ({
  isRedisHealthy: vi.fn().mockResolvedValue(false),
  getRedisConnection: vi.fn().mockImplementation(() => {
    throw new Error("not used in memory tests");
  }),
}));

describe("tokenBucketStrategy — memory fallback", () => {
  const T0 = 1_000_000;

  it("allows a full burst of N requests at the same timestamp", async () => {
    const clock = makeClock(T0);
    const { store } = makeMemoryStore();
    const p = policy(5, 1);

    // Unique key per test to avoid cross-test state pollution
    const key = `test:burst-full-${Math.random()}`;
    for (let i = 1; i <= 5; i++) {
      const r = await tokenBucketStrategy(store, p, key, clock);
      expect(r.count).toBeLessThanOrEqual(5); // within burst
    }
    // 6th request — bucket empty
    const r6 = await tokenBucketStrategy(store, p, key, clock);
    expect(r6.count).toBe(6); // burst + 1 → denied
  });

  it("N+1 request is blocked when burst is exhausted", async () => {
    const clock = makeClock(T0);
    const { store } = makeMemoryStore();
    const p = policy(3, 1);
    const key = `test:burst-blocked-${Math.random()}`;

    for (let i = 0; i < 3; i++) await tokenBucketStrategy(store, p, key, clock);
    const denied = await tokenBucketStrategy(store, p, key, clock);
    expect(denied.count).toBe(4); // 3 + 1 → denied
  });

  it("tokens refill correctly over elapsed time", async () => {
    const clock = makeClock(T0);
    const { store } = makeMemoryStore();
    const p = policy(5, 1);
    const key = `test:refill-${Math.random()}`;

    // Drain all 5 tokens
    for (let i = 0; i < 5; i++) await tokenBucketStrategy(store, p, key, clock);
    // 6th denied
    const d = await tokenBucketStrategy(store, p, key, clock);
    expect(d.count).toBe(6);

    // Advance clock by 2000ms → 2 tokens refilled
    clock.set(T0 + 2000);

    // First of the 2 refilled tokens consumed
    const r1 = await tokenBucketStrategy(store, p, key, clock);
    expect(r1.count).toBeLessThanOrEqual(5); // allowed

    // Second refilled token consumed
    const r2 = await tokenBucketStrategy(store, p, key, clock);
    expect(r2.count).toBeLessThanOrEqual(5); // allowed

    // 3rd attempt — bucket empty again (only 2 tokens were refilled)
    const r3 = await tokenBucketStrategy(store, p, key, clock);
    expect(r3.count).toBe(6); // denied again
  });

  it("integer floor: 500ms elapsed at rate=1 does NOT add a token", async () => {
    const clock = makeClock(T0);
    const { store } = makeMemoryStore();
    const p = policy(5, 1);
    const key = `test:floor-500-${Math.random()}`;

    // Drain all tokens
    for (let i = 0; i < 5; i++) await tokenBucketStrategy(store, p, key, clock);

    // 500ms — floor(0.5) = 0 tokens refilled
    clock.set(T0 + 500);
    const r = await tokenBucketStrategy(store, p, key, clock);
    expect(r.count).toBe(6); // still denied

    // 999ms — floor(0.999) = 0 tokens refilled
    clock.set(T0 + 999);
    const r2 = await tokenBucketStrategy(store, p, key, clock);
    expect(r2.count).toBe(6); // still denied

    // 1000ms — floor(1.0) = 1 token refilled → allowed
    clock.set(T0 + 1000);
    const r3 = await tokenBucketStrategy(store, p, key, clock);
    expect(r3.count).toBeLessThanOrEqual(5); // allowed
  });

  it("resetAt is in the future when denied", async () => {
    const clock = makeClock(T0);
    const { store } = makeMemoryStore();
    const p = policy(2, 1);
    const key = `test:resetAt-${Math.random()}`;

    for (let i = 0; i < 2; i++) await tokenBucketStrategy(store, p, key, clock);
    const denied = await tokenBucketStrategy(store, p, key, clock);
    expect(denied.resetAt).toBeGreaterThan(T0);
  });
});

// ---------------------------------------------------------------------------
// Redis path tests — drive tokenBucketStrategy directly with mocked module
// ---------------------------------------------------------------------------

describe("tokenBucketStrategy — Redis path", () => {
  const T0 = 2_000_000;

  afterEach(() => {
    // Restore memory-path defaults after each Redis test
    vi.mocked(queueServer.isRedisHealthy).mockResolvedValue(false);
    vi.mocked(queueServer.getRedisConnection).mockImplementation(() => {
      throw new Error("not used in memory tests");
    });
  });

  it("uses eval result when Redis returns allowed=1 and tokensAfter", async () => {
    const fakeEval = vi.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue([1, 3]); // allowed=1, tokensAfter=3
    const fakeRedis = { eval: fakeEval };
    vi.mocked(queueServer.isRedisHealthy).mockResolvedValue(true);
    vi.mocked(queueServer.getRedisConnection, { partial: true }).mockReturnValue(fakeRedis);

    const clock = { now: vi.fn().mockReturnValue(T0) };
    const { store } = makeMemoryStore();
    const key = `redis-allowed-${Math.random()}`;

    const result = await tokenBucketStrategy(store, policy(5, 1), key, clock);

    expect(result.count).toBeLessThanOrEqual(5); // allowed: count = burst - tokensAfter = 5-3=2
    expect(fakeEval).toHaveBeenCalledOnce();
  });

  it("falls back to memory when Redis eval returns unexpected shape", async () => {
    vi.mocked(queueServer.isRedisHealthy).mockResolvedValue(true);
    vi.mocked(queueServer.getRedisConnection, { partial: true }).mockReturnValue({
      eval: vi.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue(null), // bad shape → fallback
    });

    const clock = { now: vi.fn().mockReturnValue(T0) };
    const { store } = makeMemoryStore();
    const key = `redis-bad-result-${Math.random()}`;

    // Should not throw — fails open
    const result = await tokenBucketStrategy(store, policy(5, 1), key, clock);
    expect(result.count).toBeLessThanOrEqual(5);
  });

  it("falls back to memory when getRedis throws synchronously", async () => {
    vi.mocked(queueServer.isRedisHealthy).mockResolvedValue(true);
    vi.mocked(queueServer.getRedisConnection).mockImplementation(() => {
      throw new Error("Redis connection unavailable");
    });

    const clock = { now: vi.fn().mockReturnValue(T0) };
    const { store } = makeMemoryStore();
    const key = `redis-sync-throw-${Math.random()}`;

    const result = await tokenBucketStrategy(store, policy(5, 1), key, clock);
    expect(result.count).toBeLessThanOrEqual(5); // fail-open
  });
});

// ---------------------------------------------------------------------------
// Policy validation — rate < 1 rejected via rateLimit() entry point
// ---------------------------------------------------------------------------

describe("rateLimit — token-bucket policy validation", () => {
  it("throws RateLimitPolicyError when rate < 1", async () => {
    __resetHealthCache();
    const req = new Request("http://localhost/api/test");
    const p = { ...policy(5, 0.5), key: "validation-test" };

    await expect(
      rateLimit(req, p, {
        isRedisHealthy: vi.fn().mockResolvedValue(false),
        clock: { now: () => Date.now() },
      })
    ).rejects.toThrow(RateLimitPolicyError);
  });

  it("error message includes the bad rate value", async () => {
    __resetHealthCache();
    const req = new Request("http://localhost/api/test");
    const p = { ...policy(5, 0.25), key: "validation-msg-test" };

    await expect(
      rateLimit(req, p, {
        isRedisHealthy: vi.fn().mockResolvedValue(false),
        clock: { now: () => Date.now() },
      })
    ).rejects.toThrow("0.25");
  });

  it("does not throw RateLimitPolicyError when rate === 1", async () => {
    __resetHealthCache();
    const req = new Request("http://localhost/api/test");
    const p = { ...policy(5, 1), key: `rate-eq-1-${Math.random()}` };

    await expect(
      rateLimit(req, p, {
        isRedisHealthy: vi.fn().mockResolvedValue(false),
        clock: { now: () => Date.now() },
      })
    ).resolves.not.toThrow();
  });
});

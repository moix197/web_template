import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { rateLimit, __resetHealthCache } from "../rateLimit";
import { RateLimitError } from "../errors";
import { createMemoryStore } from "../stores/memoryStore";
import {
  setDurableRateLimitStore,
  getDurableRateLimitStore,
  RateLimitStoreUnavailableError,
} from "../durableStore";
import { RateLimitPolicyError } from "../types";
import type { Clock, RateLimitDeps, RateLimitPolicy, RateLimitStore } from "../types";

const clock: Clock = { now: () => 5_000 };
const req = () => new Request("http://internal/test");

function makePolicy(overrides: Partial<RateLimitPolicy> = {}): RateLimitPolicy {
  return { strategy: "fixed-window", limit: 2, windowMs: 10_000, key: "tenant_1", durable: true, ...overrides } as RateLimitPolicy;
}

function makeSpyStore(): RateLimitStore & { increment: ReturnType<typeof vi.fn> } {
  const inner = createMemoryStore();
  return { get: vi.fn(inner.get), increment: vi.fn(inner.increment) };
}

// Redis is "down": the health check fails, so the fallback store decides.
const redisDown: RateLimitDeps = { isRedisHealthy: async () => false, clock };

beforeEach(() => {
  __resetHealthCache();
  setDurableRateLimitStore(null);
});
afterEach(() => {
  setDurableRateLimitStore(null);
});

describe("rateLimit — durable policies without Redis", () => {
  it("uses the registered durable store instead of per-process memory", async () => {
    const durable = makeSpyStore();
    setDurableRateLimitStore(durable);

    await rateLimit(req(), makePolicy(), redisDown);
    await rateLimit(req(), makePolicy(), redisDown);
    await expect(rateLimit(req(), makePolicy(), redisDown)).rejects.toBeInstanceOf(RateLimitError);
    expect(durable.increment).toHaveBeenCalledTimes(3);
  });

  it("prefers deps.durableStore over the registered store", async () => {
    const registered = makeSpyStore();
    const injected = makeSpyStore();
    setDurableRateLimitStore(registered);

    await rateLimit(req(), makePolicy(), { ...redisDown, durableStore: injected });
    expect(injected.increment).toHaveBeenCalledTimes(1);
    expect(registered.increment).not.toHaveBeenCalled();
  });

  it("fails closed when no durable store is registered", async () => {
    await expect(rateLimit(req(), makePolicy(), redisDown)).rejects.toBeInstanceOf(RateLimitStoreUnavailableError);
  });

  it("fails closed when the durable store errors", async () => {
    setDurableRateLimitStore({
      get: vi.fn(),
      increment: vi.fn().mockRejectedValue(new Error("mongo down")),
    });
    await expect(rateLimit(req(), makePolicy(), redisDown)).rejects.toThrow("mongo down");
  });

  it("rejects durable on non fixed-window strategies", async () => {
    setDurableRateLimitStore(makeSpyStore());
    await expect(
      rateLimit(req(), makePolicy({ strategy: "sliding-window" }), redisDown),
    ).rejects.toBeInstanceOf(RateLimitPolicyError);
  });

  it("leaves non-durable policies on the memory store", async () => {
    const durable = makeSpyStore();
    setDurableRateLimitStore(durable);
    await rateLimit(req(), makePolicy({ durable: undefined }), redisDown);
    expect(durable.increment).not.toHaveBeenCalled();
  });
});

describe("rateLimit — durable policies with Redis", () => {
  it("falls back to the durable store (not memory) when the Redis EVAL fails", async () => {
    const durable = makeSpyStore();
    setDurableRateLimitStore(durable);
    const redis = { eval: vi.fn().mockRejectedValue(new Error("EVAL failed")) };
    const deps: RateLimitDeps = {
      clock,
      isRedisHealthy: async () => true,
      getRedis: () => redis as unknown as import("ioredis").Redis,
    };

    await rateLimit(req(), makePolicy(), deps);
    expect(redis.eval).toHaveBeenCalledTimes(1);
    expect(durable.increment).toHaveBeenCalledTimes(1);
  });
});

describe("rateLimit — pinDurableStore (Redis flap)", () => {
  function makeFlappingDeps(): RateLimitDeps & { redis: { eval: ReturnType<typeof vi.fn> } } {
    let healthy = false;
    let now = 1_000;
    const redisStore = createMemoryStore();
    const redis = {
      eval: vi.fn(async (_lua: string, _n: number, key: string, windowMs: string) => {
        const { count, expiresAt } = await redisStore.increment(key, Number(windowMs));
        return [count, expiresAt];
      }),
    };
    return {
      redis,
      // Each call moves past the 5 s health cache; Redis health alternates.
      clock: { now: () => (now += 6_000) },
      isRedisHealthy: async () => {
        healthy = !healthy;
        return healthy;
      },
      getRedis: () => redis as unknown as import("ioredis").Redis,
    };
  }

  // Regression: alternating Redis / durable store restarted the count at 0 on each switch.
  it("never lets a flap exceed the limit when pinned", async () => {
    setDurableRateLimitStore(makeSpyStore());
    const deps = makeFlappingDeps();
    const policy = makePolicy({ limit: 2, windowMs: 3_600_000, pinDurableStore: true });

    await rateLimit(req(), policy, deps);
    await rateLimit(req(), policy, deps);
    await expect(rateLimit(req(), policy, deps)).rejects.toBeInstanceOf(RateLimitError);
    await expect(rateLimit(req(), policy, deps)).rejects.toBeInstanceOf(RateLimitError);
    expect(deps.redis.eval).not.toHaveBeenCalled();
  });

  it("uses Redis for a pinned policy when no durable store is registered", async () => {
    const redis = { eval: vi.fn().mockResolvedValue([1, 20_000]) };
    await rateLimit(req(), makePolicy({ pinDurableStore: true }), {
      clock,
      isRedisHealthy: async () => true,
      getRedis: () => redis as unknown as import("ioredis").Redis,
    });
    expect(redis.eval).toHaveBeenCalledTimes(1);
  });
});

describe("setDurableRateLimitStore", () => {
  it("registers on globalThis and clears with null", () => {
    const store = makeSpyStore();
    setDurableRateLimitStore(store);
    expect(getDurableRateLimitStore()).toBe(store);
    setDurableRateLimitStore(null);
    expect(getDurableRateLimitStore()).toBeUndefined();
  });
});

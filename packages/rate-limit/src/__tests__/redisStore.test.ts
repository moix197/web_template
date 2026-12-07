import { describe, it, expect, vi, beforeEach } from "vitest";
import { createRedisStore, parseEvalResult } from "../stores/redisStore";
import { createMemoryStore } from "../stores/memoryStore";
import type { RateLimitStore } from "../types";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeFallback(): RateLimitStore & {
  getCalls: number;
  incrementCalls: number;
} {
  const memory = createMemoryStore();
  let getCalls = 0;
  let incrementCalls = 0;
  return {
    get getCalls() { return getCalls; },
    get incrementCalls() { return incrementCalls; },
    async get(key: string) {
      getCalls++;
      return memory.get(key);
    },
    async increment(key: string, windowMs: number, amount = 1) {
      incrementCalls++;
      return memory.increment(key, windowMs, amount);
    },
  };
}

function makeRedisClient(evalImpl: () => unknown) {
  return { eval: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => evalImpl()) };
}

// ---------------------------------------------------------------------------
// parseEvalResult — unit tests
// ---------------------------------------------------------------------------

describe("parseEvalResult", () => {
  it("returns null for null", () => {
    expect(parseEvalResult(null)).toBeNull();
  });

  it("returns null for a string", () => {
    expect(parseEvalResult("oops")).toBeNull();
  });

  it("returns null for an empty array", () => {
    expect(parseEvalResult([])).toBeNull();
  });

  it("returns null for an array with one element", () => {
    expect(parseEvalResult([5])).toBeNull();
  });

  it("returns null when count is null", () => {
    expect(parseEvalResult([null, 1700000000000])).toBeNull();
  });

  it("returns null when expiresAt is a string", () => {
    expect(parseEvalResult([5, "string"])).toBeNull();
  });

  it("returns null for Infinity", () => {
    expect(parseEvalResult([Infinity, 1700000000000])).toBeNull();
  });

  it("parses a valid [count, expiresAt] array", () => {
    const result = parseEvalResult([5, 1700000000000]);
    expect(result).toEqual({ count: 5, expiresAt: 1700000000000 });
  });

  it("coerces numeric strings returned by some Redis clients", () => {
    // ioredis can return numbers, but defensive: numeric-string arrays should
    // also be handled since Number("5") is finite.
    const result = parseEvalResult(["5", "1700000000000"]);
    expect(result).toEqual({ count: 5, expiresAt: 1700000000000 });
  });
});

// ---------------------------------------------------------------------------
// createRedisStore — increment
// ---------------------------------------------------------------------------

describe("createRedisStore — increment", () => {
  let fallback: ReturnType<typeof makeFallback>;

  beforeEach(() => {
    fallback = makeFallback();
  });

  it("returns parsed result when EVAL succeeds with valid data", async () => {
    const redisClient = makeRedisClient(() => [3, 1700000000000]);
    const store = createRedisStore({
      getRedis: () => redisClient,
      isHealthy: async () => true,
      fallback,
    });
    const result = await store.increment("test-key", 10_000);
    expect(result).toEqual({ count: 3, expiresAt: 1700000000000 });
    expect(fallback.incrementCalls).toBe(0);
  });

  it("falls back when getRedis() throws synchronously", async () => {
    const store = createRedisStore({
      getRedis: () => { throw new Error("no connection"); },
      isHealthy: async () => true,
      fallback,
    });
    const result = await store.increment("test-key", 10_000);
    expect(fallback.incrementCalls).toBe(1);
    expect(result).toBeDefined();
  });

  it("falls back when EVAL rejects asynchronously", async () => {
    const redisClient = makeRedisClient(() => Promise.reject(new Error("EVAL error")));
    const store = createRedisStore({
      getRedis: () => redisClient,
      isHealthy: async () => true,
      fallback,
    });
    const result = await store.increment("test-key", 10_000);
    expect(fallback.incrementCalls).toBe(1);
    expect(result).toBeDefined();
  });

  it("falls back when EVAL returns nil", async () => {
    const redisClient = makeRedisClient(() => null);
    const store = createRedisStore({
      getRedis: () => redisClient,
      isHealthy: async () => true,
      fallback,
    });
    await store.increment("test-key", 10_000);
    expect(fallback.incrementCalls).toBe(1);
  });

  it("falls back when EVAL returns a malformed string", async () => {
    const redisClient = makeRedisClient(() => "oops");
    const store = createRedisStore({
      getRedis: () => redisClient,
      isHealthy: async () => true,
      fallback,
    });
    await store.increment("test-key", 10_000);
    expect(fallback.incrementCalls).toBe(1);
  });

  it("falls back when EVAL returns [null, 'string']", async () => {
    const redisClient = makeRedisClient(() => [null, "string"]);
    const store = createRedisStore({
      getRedis: () => redisClient,
      isHealthy: async () => true,
      fallback,
    });
    await store.increment("test-key", 10_000);
    expect(fallback.incrementCalls).toBe(1);
  });

  it("falls back when amount is not 1 (non-atomic path)", async () => {
    const redisClient = makeRedisClient(() => [5, 1700000000000]);
    const store = createRedisStore({
      getRedis: () => redisClient,
      isHealthy: async () => true,
      fallback,
    });
    // amount=2 is not handled atomically — routes straight to fallback
    await store.increment("test-key", 10_000, 2);
    expect(fallback.incrementCalls).toBe(1);
    expect(redisClient.eval).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// createRedisStore — get
// ---------------------------------------------------------------------------

describe("createRedisStore — get", () => {
  let fallback: ReturnType<typeof makeFallback>;

  beforeEach(() => {
    fallback = makeFallback();
  });

  it("returns parsed result when GET EVAL succeeds", async () => {
    const redisClient = makeRedisClient(() => [2, 1700000000000]);
    const store = createRedisStore({
      getRedis: () => redisClient,
      isHealthy: async () => true,
      fallback,
    });
    const result = await store.get("test-key");
    expect(result).toEqual({ count: 2, expiresAt: 1700000000000 });
    expect(fallback.getCalls).toBe(0);
  });

  it("falls back when getRedis() throws synchronously in get", async () => {
    const store = createRedisStore({
      getRedis: () => { throw new Error("no connection"); },
      isHealthy: async () => true,
      fallback,
    });
    const result = await store.get("test-key");
    expect(fallback.getCalls).toBe(1);
    // Memory store returns null for unknown key
    expect(result).toBeNull();
  });

  it("falls back when GET EVAL rejects asynchronously", async () => {
    const redisClient = makeRedisClient(() => Promise.reject(new Error("EVAL error")));
    const store = createRedisStore({
      getRedis: () => redisClient,
      isHealthy: async () => true,
      fallback,
    });
    await store.get("test-key");
    expect(fallback.getCalls).toBe(1);
  });

  it("falls back when GET EVAL returns nil", async () => {
    const redisClient = makeRedisClient(() => null);
    const store = createRedisStore({
      getRedis: () => redisClient,
      isHealthy: async () => true,
      fallback,
    });
    await store.get("test-key");
    expect(fallback.getCalls).toBe(1);
  });
});

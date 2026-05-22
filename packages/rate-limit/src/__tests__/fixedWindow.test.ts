import { describe, it, expect } from "vitest";
import { computeBucket, fixedWindowStrategy } from "../strategies/fixedWindow.js";
import { createMemoryStore } from "../stores/memoryStore.js";
import type { Clock } from "../types.js";

function makeClock(now: number): Clock {
  return { now: () => now };
}

describe("computeBucket", () => {
  it("computes bucketStart as floor(now/windowMs)*windowMs", () => {
    const windowMs = 10_000;
    const now = 12_500; // in the second window (10_000–20_000)
    const { bucketStart } = computeBucket(now, windowMs);
    expect(bucketStart).toBe(10_000);
  });

  it("resetAt equals bucketStart + windowMs", () => {
    const windowMs = 10_000;
    const now = 12_500;
    const { bucketStart, resetAt } = computeBucket(now, windowMs);
    expect(resetAt).toBe(bucketStart + windowMs);
    expect(resetAt).toBe(20_000);
  });

  it("now at exact window boundary starts a new bucket", () => {
    const windowMs = 10_000;
    const now = 20_000; // exact boundary
    const { bucketStart, resetAt } = computeBucket(now, windowMs);
    expect(bucketStart).toBe(20_000);
    expect(resetAt).toBe(30_000);
  });

  it("two times in same window share a bucket", () => {
    const windowMs = 10_000;
    const { bucketStart: b1 } = computeBucket(15_000, windowMs);
    const { bucketStart: b2 } = computeBucket(19_999, windowMs);
    expect(b1).toBe(b2);
  });

  it("two times straddling a window boundary have different buckets", () => {
    const windowMs = 10_000;
    const { bucketStart: b1 } = computeBucket(19_999, windowMs);
    const { bucketStart: b2 } = computeBucket(20_000, windowMs);
    expect(b1).not.toBe(b2);
  });
});

describe("fixedWindowStrategy", () => {
  it("increments count and returns correct resetAt", async () => {
    const store = createMemoryStore();
    const clock = makeClock(5_000);
    const windowMs = 10_000;
    const { count, resetAt } = await fixedWindowStrategy(store, "rl:test", windowMs, clock);
    expect(count).toBe(1);
    // bucketStart = 0, resetAt = 10_000
    expect(resetAt).toBe(10_000);
  });

  it("accumulates within the same window", async () => {
    const store = createMemoryStore();
    const clock = makeClock(5_000);
    const windowMs = 10_000;
    await fixedWindowStrategy(store, "rl:test", windowMs, clock);
    await fixedWindowStrategy(store, "rl:test", windowMs, clock);
    const { count } = await fixedWindowStrategy(store, "rl:test", windowMs, clock);
    expect(count).toBe(3);
  });

  it("resets to 1 when clock advances past the window boundary", async () => {
    const store = createMemoryStore();
    const windowMs = 10_000;

    // First window (0–10_000)
    await fixedWindowStrategy(store, "rl:test", windowMs, makeClock(5_000));
    await fixedWindowStrategy(store, "rl:test", windowMs, makeClock(5_000));

    // Second window (10_000–20_000) — new bucket key
    const { count, resetAt } = await fixedWindowStrategy(store, "rl:test", windowMs, makeClock(15_000));
    expect(count).toBe(1);
    expect(resetAt).toBe(20_000);
  });

  it("remaining is computed correctly when caller checks against limit", async () => {
    const store = createMemoryStore();
    const clock = makeClock(5_000);
    const windowMs = 10_000;
    const limit = 3;
    await fixedWindowStrategy(store, "rl:test", windowMs, clock);
    const { count } = await fixedWindowStrategy(store, "rl:test", windowMs, clock);
    const remaining = Math.max(0, limit - count);
    expect(remaining).toBe(1);
  });
});

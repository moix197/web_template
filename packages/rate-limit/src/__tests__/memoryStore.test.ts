import { describe, it, expect, beforeEach, vi } from "vitest";
import { createMemoryStore } from "../stores/memoryStore.js";

describe("createMemoryStore", () => {
  it("increments correctly on first call", async () => {
    const store = createMemoryStore();
    const result = await store.increment("key1", 10_000);
    expect(result.count).toBe(1);
    expect(result.expiresAt).toBeGreaterThan(Date.now());
  });

  it("accumulates count across multiple increments within the same window", async () => {
    const store = createMemoryStore();
    await store.increment("key1", 10_000);
    await store.increment("key1", 10_000);
    const result = await store.increment("key1", 10_000);
    expect(result.count).toBe(3);
  });

  it("get returns current count for existing key", async () => {
    const store = createMemoryStore();
    await store.increment("key1", 10_000);
    await store.increment("key1", 10_000);
    const result = await store.get("key1");
    expect(result).not.toBeNull();
    expect(result!.count).toBe(2);
  });

  it("get returns null for nonexistent key", async () => {
    const store = createMemoryStore();
    const result = await store.get("nonexistent");
    expect(result).toBeNull();
  });

  it("get returns null (lazy eviction) for expired entry", async () => {
    vi.useFakeTimers();
    const store = createMemoryStore();
    // Increment with a 100ms window
    await store.increment("key1", 100);
    // Advance time past expiry
    vi.advanceTimersByTime(200);
    const result = await store.get("key1");
    expect(result).toBeNull();
    vi.useRealTimers();
  });

  it("expired entry is treated as new on next increment", async () => {
    vi.useFakeTimers();
    const store = createMemoryStore();
    await store.increment("key1", 100);
    await store.increment("key1", 100);
    vi.advanceTimersByTime(200);
    // After expiry, increments start fresh
    const result = await store.increment("key1", 100);
    expect(result.count).toBe(1);
    vi.useRealTimers();
  });

  it("FIFO eviction: oldest entry is evicted when maxEntries is reached", async () => {
    const store = createMemoryStore({ maxEntries: 3 });
    await store.increment("key-a", 10_000);
    await store.increment("key-b", 10_000);
    await store.increment("key-c", 10_000);
    // Adding key-d should evict key-a (oldest, insertion-order first)
    await store.increment("key-d", 10_000);
    const evicted = await store.get("key-a");
    expect(evicted).toBeNull();
    const surviving = await store.get("key-d");
    expect(surviving).not.toBeNull();
    expect(surviving!.count).toBe(1);
  });

  it("FIFO eviction preserves order: second-oldest survives", async () => {
    const store = createMemoryStore({ maxEntries: 2 });
    await store.increment("key-a", 10_000);
    await store.increment("key-b", 10_000);
    // Adding key-c evicts key-a
    await store.increment("key-c", 10_000);
    expect(await store.get("key-a")).toBeNull();
    expect(await store.get("key-b")).not.toBeNull();
    expect(await store.get("key-c")).not.toBeNull();
  });

  it("concurrent synchronous access does not corrupt counts", async () => {
    const store = createMemoryStore();
    // Fire multiple increments without awaiting in between
    const results = await Promise.all([
      store.increment("key1", 10_000),
      store.increment("key1", 10_000),
      store.increment("key1", 10_000),
    ]);
    // All three increments should have been applied
    const finalResult = await store.get("key1");
    expect(finalResult!.count).toBe(3);
    // Each result should reflect the state at time of call
    const counts = results.map((r) => r.count).sort((a, b) => a - b);
    expect(counts).toEqual([1, 2, 3]);
  });
});

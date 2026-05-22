import type { RateLimitStore } from "../types.js";

interface MemoryEntry {
  count: number;
  expiresAt: number;
}

/**
 * In-process FIFO fixed-window store backed by a `Map`.
 *
 * Eviction policy: FIFO (not LRU) — the oldest-inserted entry is evicted
 * when `maxEntries` is reached. Expiry is lazily enforced: a `get` call
 * for an expired key returns `null` and removes the entry in-place.
 *
 * Per-instance limitation: in a multi-instance deployment, limits are
 * not globally enforced. This store is the Phase 2 default; Phase 3
 * introduces a Redis-backed store for global enforcement.
 */
export function createMemoryStore(opts?: { maxEntries?: number }): RateLimitStore {
  const maxEntries = opts?.maxEntries ?? 10_000;
  const map = new Map<string, MemoryEntry>();

  function evictExpired(key: string): void {
    const entry = map.get(key);
    if (entry && entry.expiresAt <= Date.now()) {
      map.delete(key);
    }
  }

  function evictOldest(): void {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
    }
  }

  return {
    async get(key: string) {
      evictExpired(key);
      const entry = map.get(key);
      if (!entry) return null;
      return { count: entry.count, expiresAt: entry.expiresAt };
    },

    async increment(key: string, windowMs: number, amount = 1) {
      evictExpired(key);
      const existing = map.get(key);
      if (existing) {
        existing.count += amount;
        return { count: existing.count, expiresAt: existing.expiresAt };
      }
      // New entry: evict oldest if at capacity (FIFO — insertion order).
      if (map.size >= maxEntries) {
        evictOldest();
      }
      const expiresAt = Date.now() + windowMs;
      const entry: MemoryEntry = { count: amount, expiresAt };
      map.set(key, entry);
      return { count: entry.count, expiresAt: entry.expiresAt };
    },
  };
}

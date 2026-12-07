import type { RateLimitStore } from "./types";

/**
 * Process-wide registry for the durable (cross-instance) store used by
 * policies with `durable: true` when Redis is not healthy, and as the Redis
 * store's fallback for those policies.
 *
 * Kept on `globalThis` (like the queue's Redis singleton) so a store
 * registered from `instrumentation.ts` is visible to route bundles that load
 * their own copy of this module.
 */
const globalForDurableStore = globalThis as typeof globalThis & {
  __moix197RateLimitDurableStore?: RateLimitStore;
};

/**
 * Thrown when a `durable: true` policy has neither a healthy Redis nor a
 * registered durable store. Durable policies fail closed: they never fall
 * back to the per-process memory store.
 */
export class RateLimitStoreUnavailableError extends Error {
  constructor(message = "No durable rate-limit store is available (Redis unhealthy and none registered)") {
    super(message);
    this.name = "RateLimitStoreUnavailableError";
  }
}

/** Registers (or clears, with `null`) the durable store. Idempotent. */
export function setDurableRateLimitStore(store: RateLimitStore | null): void {
  if (store) globalForDurableStore.__moix197RateLimitDurableStore = store;
  else delete globalForDurableStore.__moix197RateLimitDurableStore;
}

export function getDurableRateLimitStore(): RateLimitStore | undefined {
  return globalForDurableStore.__moix197RateLimitDurableStore;
}

/** Store that always throws — the fail-closed stand-in when nothing durable exists. */
export const unavailableDurableStore: RateLimitStore = {
  async get() {
    throw new RateLimitStoreUnavailableError();
  },
  async increment() {
    throw new RateLimitStoreUnavailableError();
  },
};

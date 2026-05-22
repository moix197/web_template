import { describe, it, expect, vi, beforeEach } from "vitest";
import type { RateLimitPolicy } from "../types.js";

// ---------------------------------------------------------------------------
// Module-level mocks — must be declared before the dynamic import of the SUT
// so Vitest hoists them before the module is loaded.
// ---------------------------------------------------------------------------

const mockEval = vi.fn();
const mockGetRedis = vi.fn(() => ({ eval: mockEval }));
const mockIsRedisHealthy = vi.fn();

vi.mock("@moix197/queue/server", () => ({
  getRedisConnection: () => mockGetRedis(),
  isRedisHealthy: () => mockIsRedisHealthy(),
}));

// Import SUT after mocks are in place.
import { slidingWindowStrategy } from "../strategies/slidingWindow.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makePolicy(overrides?: Partial<RateLimitPolicy>): RateLimitPolicy {
  return {
    strategy: "sliding-window",
    limit: 3,
    windowMs: 10_000,
    ...overrides,
  } as RateLimitPolicy;
}

function makeClock(ts: number) {
  return { now: vi.fn().mockReturnValue(ts) };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("slidingWindowStrategy — Redis path", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsRedisHealthy.mockResolvedValue(true);
  });

  it("returns count and resetAt from EVAL result", async () => {
    const now = 5_000;
    const windowMs = 10_000;
    mockEval.mockResolvedValue([1, now + windowMs]);

    const result = await slidingWindowStrategy(
      null,
      makePolicy({ windowMs }),
      "test-key",
      makeClock(now)
    );

    expect(result.count).toBe(1);
    expect(result.resetAt).toBe(now + windowMs);
  });

  it("resetAt is always in the future (now + windowMs)", async () => {
    const now = 99_000;
    const windowMs = 10_000;
    mockEval.mockResolvedValue([2, now + windowMs]);

    const result = await slidingWindowStrategy(
      null,
      makePolicy({ windowMs }),
      "key",
      makeClock(now)
    );

    expect(result.resetAt).toBeGreaterThan(now);
    expect(result.resetAt).toBe(now + windowMs);
  });

  it("calls eval exactly once per request (unique-member behavior)", async () => {
    const now = 1_000;
    mockEval.mockResolvedValue([1, now + 10_000]);

    await slidingWindowStrategy(null, makePolicy(), "k", makeClock(now));
    await slidingWindowStrategy(null, makePolicy(), "k", makeClock(now + 100));
    await slidingWindowStrategy(null, makePolicy(), "k", makeClock(now + 200));

    expect(mockEval).toHaveBeenCalledTimes(3);
  });

  it("falls through to memory path when isRedisHealthy returns false", async () => {
    mockIsRedisHealthy.mockResolvedValue(false);

    const now = 1_000;
    const result = await slidingWindowStrategy(
      null,
      makePolicy({ windowMs: 10_000 }),
      "key-health-false",
      makeClock(now)
    );

    // Memory path: first call produces count 1
    expect(result.count).toBe(1);
    expect(result.resetAt).toBe(now + 10_000);
    expect(mockEval).not.toHaveBeenCalled();
  });

  it("falls through to memory path when eval rejects", async () => {
    mockEval.mockRejectedValue(new Error("Redis timeout"));

    const now = 2_000;
    const result = await slidingWindowStrategy(
      null,
      makePolicy({ windowMs: 10_000 }),
      "key-eval-reject",
      makeClock(now)
    );

    expect(result.count).toBe(1);
    expect(result.resetAt).toBe(now + 10_000);
  });

  it("falls through to memory path when eval returns unexpected shape", async () => {
    mockEval.mockResolvedValue(null);

    const now = 3_000;
    const result = await slidingWindowStrategy(
      null,
      makePolicy({ windowMs: 10_000 }),
      "key-bad-eval",
      makeClock(now)
    );

    expect(result.count).toBe(1);
    expect(result.resetAt).toBe(now + 10_000);
  });
});

describe("slidingWindowStrategy — memory fallback path", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Force every test in this block to use the memory path.
    mockIsRedisHealthy.mockRejectedValue(new Error("no redis"));
  });

  it("counts requests within the window", async () => {
    const windowMs = 10_000;
    const t0 = 50_000;
    const key = `mem-count-${Math.random()}`;

    const r1 = await slidingWindowStrategy(null, makePolicy({ windowMs }), key, makeClock(t0));
    const r2 = await slidingWindowStrategy(null, makePolicy({ windowMs }), key, makeClock(t0 + 1_000));
    const r3 = await slidingWindowStrategy(null, makePolicy({ windowMs }), key, makeClock(t0 + 2_000));

    expect(r1.count).toBe(1);
    expect(r2.count).toBe(2);
    expect(r3.count).toBe(3);
  });

  it("evicts timestamps outside the window on the next call", async () => {
    const windowMs = 10_000;
    const t0 = 100_000;
    const key = `mem-evict-${Math.random()}`;

    // Two requests at t0
    await slidingWindowStrategy(null, makePolicy({ windowMs }), key, makeClock(t0));
    await slidingWindowStrategy(null, makePolicy({ windowMs }), key, makeClock(t0));

    // Advance past the window — both t0 entries are outside (t1 - windowMs, t1]
    const t1 = t0 + windowMs + 1;
    const result = await slidingWindowStrategy(null, makePolicy({ windowMs }), key, makeClock(t1));

    // Only the current request should be counted
    expect(result.count).toBe(1);
  });

  it("no cliff reset at boundary — limit holds across the boundary", async () => {
    // Clock skew tolerance: ±1s drift across instances is acceptable per design;
    // beyond that, see README.
    //
    // This test verifies that sliding-window does NOT exhibit the fixed-window
    // cliff reset. For a 10_000 ms window with limit: 3:
    //   - Place 3 requests at t=8_000 (within a would-be fixed window [0..10_000))
    //   - Advance clock to t=10_000
    //   - A 4th request at t=10_000 should STILL be over the limit because all
    //     3 prior requests fall within (10_000 - 10_000, 10_000] = (0, 10_000].
    //   - Fixed-window would have reset at t=10_000; sliding-window does not.
    const windowMs = 10_000;
    const key = `mem-no-cliff-${Math.random()}`;
    const t0 = 8_000;

    await slidingWindowStrategy(null, makePolicy({ windowMs, limit: 3 }), key, makeClock(t0));
    await slidingWindowStrategy(null, makePolicy({ windowMs, limit: 3 }), key, makeClock(t0));
    await slidingWindowStrategy(null, makePolicy({ windowMs, limit: 3 }), key, makeClock(t0));

    // Advance to t=10_000 (boundary of a fixed window)
    const tBoundary = 10_000;
    const result = await slidingWindowStrategy(
      null,
      makePolicy({ windowMs, limit: 3 }),
      key,
      makeClock(tBoundary)
    );

    // Sliding window: all 3 prior requests (t=8_000) are within (0, 10_000], still alive.
    // The 4th request makes count = 4, which is > limit (3).
    expect(result.count).toBe(4);

    // Contrast: a fixed-window strategy with bucketStart = floor(10_000 / 10_000) * 10_000 = 10_000
    // would start a fresh bucket at t=10_000, giving count = 1 (below limit).
    // Sliding-window correctly holds the limit across the boundary.
  });

  it("resetAt is always in the future (now + windowMs) on memory path", async () => {
    const now = 7_500;
    const windowMs = 10_000;
    const key = `mem-reset-${Math.random()}`;

    const result = await slidingWindowStrategy(
      null,
      makePolicy({ windowMs }),
      key,
      makeClock(now)
    );

    expect(result.resetAt).toBe(now + windowMs);
    expect(result.resetAt).toBeGreaterThan(now);
  });
});

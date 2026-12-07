import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Logger tests exercise both the observability-present path and the
 * stderr fallback path. Because logger.ts uses a module-level cached
 * promise, each test uses vi.resetModules() + vi.doMock() + a dynamic
 * import of the logger module so the cache starts clean and the mock
 * is applied before resolution.
 *
 * Pattern rationale: vi.mock() at the top level is hoisted before imports,
 * which means all tests in the file would share the same mock and we cannot
 * exercise both paths. vi.doMock() inside each test body (after
 * vi.resetModules()) lets each test install a fresh module registry with its
 * own mock.
 */

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Load a freshly-resolved copy of logger.ts with the current mock registry. */
async function importFreshLogger() {
  const mod = await import("../logger.js");
  return mod;
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Path 1: @moix197/observability successfully resolves with expected shape
// ---------------------------------------------------------------------------

describe("getLogger — observability present", () => {
  it("delegates warn() to the observability logger", async () => {
    const mockWarn = vi.fn();
    const mockGetRequestContext = vi.fn().mockReturnValue({ requestId: "req-1" });

    vi.doMock("@moix197/observability", () => ({
      logger: { warn: mockWarn },
      getRequestContext: mockGetRequestContext,
    }));

    const { getLogger } = await importFreshLogger();
    const logger = await getLogger();

    logger.warn("rate limit exceeded", { key: "rl:v1:fixed-window:default:route" });

    expect(mockWarn).toHaveBeenCalledOnce();
    const [msg, meta] = mockWarn.mock.calls[0];
    expect(msg).toBe("rate limit exceeded");
    // requestId should be injected from getRequestContext() since caller did
    // not provide one in meta.
    expect(meta).toMatchObject({ requestId: "req-1", key: "rl:v1:fixed-window:default:route" });
  });

  it("caller-provided requestId takes priority over context requestId", async () => {
    const mockWarn = vi.fn();
    vi.doMock("@moix197/observability", () => ({
      logger: { warn: mockWarn },
      getRequestContext: vi.fn().mockReturnValue({ requestId: "ctx-req-id" }),
    }));

    const { getLogger } = await importFreshLogger();
    const logger = await getLogger();

    logger.warn("rate limit exceeded", { requestId: "caller-req-id", key: "bucket" });

    const [, meta] = mockWarn.mock.calls[0];
    // Caller's requestId must survive untouched.
    expect(meta.requestId).toBe("caller-req-id");
  });

  it("works when getRequestContext is absent from the observability module", async () => {
    const mockWarn = vi.fn();
    vi.doMock("@moix197/observability", () => ({
      logger: { warn: mockWarn },
      // Declare getRequestContext as undefined so Vitest's ESM mock proxy
      // allows the property access without throwing "no export defined".
      getRequestContext: undefined,
    }));

    const { getLogger } = await importFreshLogger();
    const logger = await getLogger();

    logger.warn("msg", { key: "k" });

    expect(mockWarn).toHaveBeenCalledOnce();
    const [, meta] = mockWarn.mock.calls[0];
    // No requestId injected when context helper is absent.
    expect(meta).not.toHaveProperty("requestId");
  });

  it("falls back to stderr when obs.logger.warn is not a function", async () => {
    vi.doMock("@moix197/observability", () => ({
      // logger present but warn is not a function
      logger: { warn: "not-a-function" },
    }));

    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const { getLogger } = await importFreshLogger();
    const logger = await getLogger();

    logger.warn("msg", { key: "k" });

    expect(stderrSpy).toHaveBeenCalledOnce();
    const output = String(stderrSpy.mock.calls[0][0]);
    expect(() => JSON.parse(output)).not.toThrow();
    const parsed = JSON.parse(output);
    expect(parsed).toMatchObject({ level: "warn", msg: "msg" });
  });
});

// ---------------------------------------------------------------------------
// Path 2: @moix197/observability import throws (package not installed)
// ---------------------------------------------------------------------------

describe("getLogger — observability absent", () => {
  it("falls back to process.stderr.write when import throws", async () => {
    vi.doMock("@moix197/observability", () => {
      throw new Error("Cannot find module '@moix197/observability'");
    });

    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const { getLogger } = await importFreshLogger();
    const logger = await getLogger();

    logger.warn("rate limit exceeded", { key: "test-key", limit: 5 });

    expect(stderrSpy).toHaveBeenCalledOnce();
  });

  it("stderr output is valid JSON", async () => {
    vi.doMock("@moix197/observability", () => {
      throw new Error("not installed");
    });

    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const { getLogger } = await importFreshLogger();
    const logger = await getLogger();

    logger.warn("msg", { key: "k", limit: 10, remaining: 0 });

    const rawOutput = String(stderrSpy.mock.calls[0][0]);
    // Must end with newline.
    expect(rawOutput).toMatch(/\n$/);
    // Must parse as JSON.
    const parsed = JSON.parse(rawOutput.trim());
    expect(parsed).toMatchObject({ level: "warn", msg: "msg", key: "k", limit: 10, remaining: 0 });
  });

  it("stderr JSON does not include undefined fields (JSON.stringify drops them)", async () => {
    vi.doMock("@moix197/observability", () => {
      throw new Error("not installed");
    });

    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    const { getLogger } = await importFreshLogger();
    const logger = await getLogger();

    // requestId is undefined — JSON.stringify should omit it entirely.
    logger.warn("msg", { key: "k", requestId: undefined });

    const rawOutput = String(stderrSpy.mock.calls[0][0]);
    const parsed = JSON.parse(rawOutput.trim());
    // requestId must be absent from the output (not serialized as null).
    expect(parsed).not.toHaveProperty("requestId");
  });
});

// ---------------------------------------------------------------------------
// Path 3: Caching — resolution fires at most once
// ---------------------------------------------------------------------------

describe("getLogger — cached resolution", () => {
  it("second call returns the same cached logger instance (no re-import)", async () => {
    const mockWarn = vi.fn();
    vi.doMock("@moix197/observability", () => ({
      logger: { warn: mockWarn },
      getRequestContext: vi.fn().mockReturnValue(null),
    }));

    const { getLogger } = await importFreshLogger();

    // Both calls must resolve to the exact same logger object (cached).
    const l1 = await getLogger();
    const l2 = await getLogger();

    expect(l1).toBe(l2);

    // The observability mock's warn should only be wired once — calling l1
    // and l2 both delegate to the same underlying mock.
    l1.warn("a", {});
    l2.warn("b", {});
    expect(mockWarn).toHaveBeenCalledTimes(2);
  });

  it("__resetLoggerCache allows re-resolution in tests", async () => {
    const mockWarn = vi.fn();
    vi.doMock("@moix197/observability", () => ({
      logger: { warn: mockWarn },
      getRequestContext: vi.fn().mockReturnValue(null),
    }));

    const { getLogger, __resetLoggerCache } = await importFreshLogger();

    const p1 = getLogger();
    __resetLoggerCache();
    const p2 = getLogger();

    // After reset the cache is cleared, so p2 is a new promise.
    expect(p1).not.toBe(p2);
  });
});

// ---------------------------------------------------------------------------
// Path 4: DI override — deps.logger bypasses getLogger()
// ---------------------------------------------------------------------------

describe("rateLimit — deps.logger bypasses getLogger", () => {
  it("does not call getLogger when deps.logger is provided", async () => {
    // Reset modules so we get a fresh rateLimit module.
    vi.resetModules();

    // Make observability fail to ensure any accidental call to getLogger
    // would produce stderr output (which we assert does NOT happen).
    vi.doMock("@moix197/observability", () => {
      throw new Error("should not be imported");
    });

    // Stub out the redis dependency so rateLimit resolves to memory store.
    vi.doMock("@moix197/queue/server", () => ({
      getRedisConnection: vi.fn(),
      isRedisHealthy: vi.fn().mockResolvedValue(false),
    }));

    const { rateLimit, __resetHealthCache } = await import("../rateLimit.js");
    __resetHealthCache();

    const mockLogger = { warn: vi.fn() };
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);

    // Drive the request to the over-limit branch by calling twice on a
    // limit:1 policy, then checking the third call uses the DI logger.
    const policy = {
      strategy: "fixed-window" as const,
      limit: 1,
      windowMs: 60_000,
      key: "di-test",
      observe: true,
    };
    const req = new Request("http://localhost/api/test");

    // First call — under limit.
    await rateLimit(req, policy, { logger: mockLogger });
    // Second call — over limit, observe:true so no throw; logger.warn called.
    await rateLimit(req, policy, { logger: mockLogger });

    // The DI logger must have been called (observe mode, over-limit path).
    expect(mockLogger.warn).toHaveBeenCalled();
    // stderr must NOT have been written (getLogger was bypassed).
    expect(stderrSpy).not.toHaveBeenCalled();
    // Cold re-import of the rateLimit module graph after resetModules takes
    // ~4 s when the whole monorepo suite runs in parallel.
  }, 20_000);
});

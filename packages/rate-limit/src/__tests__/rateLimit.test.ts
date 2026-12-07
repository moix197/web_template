import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { rateLimit, __resetHealthCache, __resetMissingIpWarning } from "../rateLimit";
import { RateLimitError } from "../errors";
import { createMemoryStore } from "../stores/memoryStore";
import type { Clock, RateLimitDeps, RateLimitPolicy, RateLimitStore } from "../types";
import { DEFAULT_RATE_LIMIT_POLICY, RateLimitPolicyError } from "../types";
import { __resetProxyMisconfigCheck } from "../clientIpDiagnostics";
import type { RequestContext } from "@moix197/next-server";
import type { IdLike } from "@moix197/helpers/src/types/dataTypes";
import type { AuthenticatedUserTenant } from "@moix197/helpers/src/types/membershipTypes";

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

// ---------------------------------------------------------------------------
// Phase 3: cached health check (5s TTL)
// ---------------------------------------------------------------------------

describe("rateLimit — cached health check (Phase 3)", () => {
  beforeEach(() => {
    __resetHealthCache();
    delete process.env.RATE_LIMIT_ENABLED;
  });

  afterEach(() => {
    __resetHealthCache();
    delete process.env.RATE_LIMIT_ENABLED;
  });

  it("calls isRedisHealthy exactly once across 10 sequential calls within the 5s window", async () => {
    const isRedisHealthy = vi.fn().mockResolvedValue(false);
    // All 10 calls at t=1000 — within the 5s cache window (healthyUntil = 1000 + 5000 = 6000)
    const clock: Clock = { now: () => 1_000 };
    const store = createMemoryStore();

    const deps: RateLimitDeps = {
      store,           // injected store so resolveStore uses it immediately
      clock,
      isRedisHealthy,
    };

    // Use a store override so we don't need Redis at all — but we still
    // want isRedisHealthy called (or not). However, because deps.store is
    // provided, resolveStore returns it directly WITHOUT calling isRedisHealthy.
    // To test the health-check caching path specifically, we must NOT pass deps.store.
    // Instead, inject getRedis + isRedisHealthy with a healthy=false result
    // so the store falls back to memory without needing a real Redis instance.
    const depsNoStore: RateLimitDeps = {
      clock,
      isRedisHealthy,
      getRedis: () => { throw new Error("no redis in test"); },
    };

    const policy = makePolicy({ limit: 100, key: "health-cache-test" });
    for (let i = 0; i < 10; i++) {
      await rateLimit(makeRequest(), policy, depsNoStore);
    }

    expect(isRedisHealthy).toHaveBeenCalledTimes(1);
  });

  it("re-invokes isRedisHealthy after the 5s cache window expires", async () => {
    const isRedisHealthy = vi.fn().mockResolvedValue(false);
    let currentTime = 1_000;
    const clock: Clock = { now: () => currentTime };

    const depsNoStore: RateLimitDeps = {
      clock,
      isRedisHealthy,
      getRedis: () => { throw new Error("no redis in test"); },
    };

    const policy = makePolicy({ limit: 100, key: "health-cache-expiry-test" });

    // First call at t=1000 — isRedisHealthy called once; healthyUntil = 6000
    await rateLimit(makeRequest(), policy, depsNoStore);
    expect(isRedisHealthy).toHaveBeenCalledTimes(1);

    // Advance clock past the 5s window boundary
    currentTime = 7_000;

    // Second call at t=7000 — healthyUntil (6000) < now (7000) → re-invoked
    await rateLimit(makeRequest(), policy, depsNoStore);
    expect(isRedisHealthy).toHaveBeenCalledTimes(2);
  });

  it("returns memory store (no Redis EVAL) when isRedisHealthy returns false", async () => {
    const evalMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();
    const isRedisHealthy = vi.fn().mockResolvedValue(false);
    const clock: Clock = { now: () => 1_000 };

    const depsNoStore: RateLimitDeps = {
      clock,
      isRedisHealthy,
      getRedis: () => ({ eval: evalMock }),
    };

    const policy = makePolicy({ limit: 100, key: "unhealthy-redis-test" });
    const result = await rateLimit(makeRequest(), policy, depsNoStore);

    expect(result.allowed).toBe(true);
    // Redis EVAL must NOT have been called — memory store used directly
    expect(evalMock).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Phase 7 (global-rate-limit-defaults): DEFAULT_RATE_LIMIT_POLICY contract
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// resolveKey — userTenantId and tenantId dimensions
// ---------------------------------------------------------------------------

vi.mock("@moix197/next-server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@moix197/next-server")>();
  return { ...actual, tryGetRequestContext: vi.fn() };
});

import { tryGetRequestContext } from "@moix197/next-server";
const mockTryGetRequestContext = vi.mocked(tryGetRequestContext);

/** An authenticated request context carrying only the fields resolveKey reads. */
function makeRequestContext(membership: { _id: string; tenantId: { _id: IdLike } }): RequestContext {
  const req = makeRequest();
  const userTenant: AuthenticatedUserTenant = {
    _id: membership._id,
    userId: "user_1",
    role: "member",
    tenantId: { _id: membership.tenantId._id, industry: "test" },
  };
  return {
    requestId: "req-1",
    method: "GET",
    req,
    body: null,
    searchParams: new URL(req.url).searchParams,
    startedAt: 0,
    userTenant,
    state: new Map(),
  };
}

describe("resolveKey — userTenantId dimension", () => {
  beforeEach(() => {
    __resetHealthCache();
    delete process.env.RATE_LIMIT_ENABLED;
    mockTryGetRequestContext.mockReset();
  });

  afterEach(() => {
    __resetHealthCache();
    delete process.env.RATE_LIMIT_ENABLED;
  });

  it("resolves userTenantId from request context", async () => {
    mockTryGetRequestContext.mockReturnValue(makeRequestContext({ _id: "ut_abc123", tenantId: { _id: "t_xyz" } }));

    const store = createMemoryStore();
    const deps: RateLimitDeps = { store, clock: makeClock(5_000) };
    const policy = makePolicy({ limit: 100, keyBy: ["userTenantId"], key: undefined });

    const result = await rateLimit(makeRequest(), policy, deps);
    expect(result.allowed).toBe(true);
  });

  it("falls back to 'unknown' when no request context", async () => {
    mockTryGetRequestContext.mockReturnValue(undefined);

    const store = createMemoryStore();
    const deps: RateLimitDeps = { store, clock: makeClock(5_000) };
    const policy = makePolicy({ limit: 100, keyBy: ["userTenantId"], key: undefined });

    const result = await rateLimit(makeRequest(), policy, deps);
    expect(result.allowed).toBe(true);
  });

  it("isolates buckets per userTenantId — different users get separate limits", async () => {
    const store = createMemoryStore();
    const deps: RateLimitDeps = { store, clock: makeClock(5_000) };
    const policy = makePolicy({ limit: 1, keyBy: ["userTenantId"], key: undefined });

    mockTryGetRequestContext.mockReturnValue(makeRequestContext({ _id: "user_A", tenantId: { _id: "t1" } }));
    await rateLimit(makeRequest(), policy, deps);

    mockTryGetRequestContext.mockReturnValue(makeRequestContext({ _id: "user_B", tenantId: { _id: "t1" } }));
    const result = await rateLimit(makeRequest(), policy, deps);
    expect(result.allowed).toBe(true);
  });
});

describe("resolveKey — tenantId dimension", () => {
  beforeEach(() => {
    __resetHealthCache();
    delete process.env.RATE_LIMIT_ENABLED;
    mockTryGetRequestContext.mockReset();
  });

  afterEach(() => {
    __resetHealthCache();
    delete process.env.RATE_LIMIT_ENABLED;
  });

  it("resolves tenantId from populated tenantId object", async () => {
    mockTryGetRequestContext.mockReturnValue(makeRequestContext({ _id: "ut_abc123", tenantId: { _id: "t_xyz789" } }));

    const store = createMemoryStore();
    const deps: RateLimitDeps = { store, clock: makeClock(5_000) };
    const policy = makePolicy({ limit: 100, keyBy: ["tenantId"], key: undefined });

    const result = await rateLimit(makeRequest(), policy, deps);
    expect(result.allowed).toBe(true);
  });

  // RequestContext types the membership as populated (authMiddleware's default
  // populate), so a raw string tenantId can't be built here; this covers a
  // non-string (ObjectId-like) tenant _id instead.
  it("resolves tenantId from an ObjectId-like tenant _id", async () => {
    mockTryGetRequestContext.mockReturnValue(
      makeRequestContext({ _id: "ut_abc123", tenantId: { _id: { toString: () => "t_object_id" } } }),
    );

    const store = createMemoryStore();
    const deps: RateLimitDeps = { store, clock: makeClock(5_000) };
    const policy = makePolicy({ limit: 100, keyBy: ["tenantId"], key: undefined });

    const result = await rateLimit(makeRequest(), policy, deps);
    expect(result.allowed).toBe(true);
  });

  it("falls back to 'unknown' when no request context", async () => {
    mockTryGetRequestContext.mockReturnValue(undefined);

    const store = createMemoryStore();
    const deps: RateLimitDeps = { store, clock: makeClock(5_000) };
    const policy = makePolicy({ limit: 100, keyBy: ["tenantId"], key: undefined });

    const result = await rateLimit(makeRequest(), policy, deps);
    expect(result.allowed).toBe(true);
  });

  it("isolates buckets per tenantId — different tenants get separate limits", async () => {
    const store = createMemoryStore();
    const deps: RateLimitDeps = { store, clock: makeClock(5_000) };
    const policy = makePolicy({ limit: 1, keyBy: ["tenantId"], key: undefined });

    mockTryGetRequestContext.mockReturnValue(makeRequestContext({ _id: "ut_1", tenantId: { _id: "tenant_A" } }));
    await rateLimit(makeRequest(), policy, deps);

    mockTryGetRequestContext.mockReturnValue(makeRequestContext({ _id: "ut_2", tenantId: { _id: "tenant_B" } }));
    const result = await rateLimit(makeRequest(), policy, deps);
    expect(result.allowed).toBe(true);
  });
});

describe("resolveKey — unsupported dimension throws", () => {
  beforeEach(() => {
    __resetHealthCache();
    delete process.env.RATE_LIMIT_ENABLED;
  });

  afterEach(() => {
    __resetHealthCache();
    delete process.env.RATE_LIMIT_ENABLED;
  });

  it("throws for an unrecognized keyBy dimension", async () => {
    const store = createMemoryStore();
    const deps: RateLimitDeps = { store, clock: makeClock(5_000) };
    const policy = makePolicy({ limit: 100, keyBy: ["unknownDimension"], key: undefined });

    await expect(rateLimit(makeRequest(), policy, deps)).rejects.toThrow(
      /not supported/,
    );
  });
});

describe("DEFAULT_RATE_LIMIT_POLICY — shape and type contract", () => {
  it("has strategy: fixed-window", () => {
    expect(DEFAULT_RATE_LIMIT_POLICY.strategy).toBe("fixed-window");
  });

  it("has limit: 400", () => {
    expect(DEFAULT_RATE_LIMIT_POLICY.limit).toBe(400);
  });

  it("has windowMs: 60_000 (one minute)", () => {
    expect(DEFAULT_RATE_LIMIT_POLICY.windowMs).toBe(60_000);
  });

  it("has keyBy: ['ip']", () => {
    expect(DEFAULT_RATE_LIMIT_POLICY.keyBy).toEqual(["ip"]);
  });

  it("satisfies the RateLimitPolicy discriminated union (assignable at compile time)", () => {
    // This is a compile-time assertion: if DEFAULT_RATE_LIMIT_POLICY does not
    // satisfy RateLimitPolicy, this line will not type-check.
    const policy: RateLimitPolicy = DEFAULT_RATE_LIMIT_POLICY;
    expect(policy).toBeDefined();
  });
});

describe("rateLimit — keyBy: ['ip'] client IP derivation", () => {
  const ipPolicy = () => makePolicy({ limit: 2, key: undefined, keyBy: ["ip"] });
  const reqWithXff = (xff?: string) =>
    new Request("http://localhost/api/test", { headers: xff ? { "x-forwarded-for": xff } : {} });

  beforeEach(() => {
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "1");
    __resetMissingIpWarning();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // Regression: a random leftmost x-forwarded-for per request used to get a fresh bucket.
  it("puts requests with spoofed leftmost XFF entries in the proxy-seen IP's bucket", async () => {
    const deps: RateLimitDeps = { store: createMemoryStore(), clock: makeClock(5_000), logger: { warn: vi.fn() } };
    await rateLimit(reqWithXff("1.1.1.1, 203.0.113.7"), ipPolicy(), deps);
    await rateLimit(reqWithXff("2.2.2.2, 203.0.113.7"), ipPolicy(), deps);
    await expect(rateLimit(reqWithXff("3.3.3.3, 203.0.113.7"), ipPolicy(), deps)).rejects.toBeInstanceOf(RateLimitError);
  });

  it("ignores x-forwarded-for entirely without RATE_LIMIT_TRUSTED_PROXY", async () => {
    vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "");
    const store: RateLimitStore = { get: vi.fn(), increment: vi.fn() };
    const result = await rateLimit(reqWithXff("203.0.113.7"), ipPolicy(), { store, logger: { warn: vi.fn() } });
    expect(result.allowed).toBe(true);
    expect(store.increment).not.toHaveBeenCalled();
  });

  // Regression: requests without a valid IP used to share one "unknown" bucket (site-wide DoS).
  it("skips the limit (no shared bucket) when there is no valid client IP and warns once", async () => {
    const store: RateLimitStore = { get: vi.fn(), increment: vi.fn() };
    const warn = vi.fn();
    for (let i = 0; i < 5; i++) {
      const result = await rateLimit(reqWithXff(i % 2 ? "not-an-ip" : undefined), ipPolicy(), { store, logger: { warn } });
      expect(result.allowed).toBe(true);
    }
    expect(store.increment).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("RATE_LIMIT_TRUSTED_PROXY"));
  });
});

describe("rateLimit — IPv6 /64 keys and no-IP fallbacks", () => {
  const reqWith = (headers: Record<string, string> = {}) => new Request("http://localhost/api/test", { headers });
  const quietDeps = (): RateLimitDeps => ({ store: createMemoryStore(), clock: makeClock(5_000), logger: { warn: vi.fn() } });

  beforeEach(() => {
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "1");
    __resetMissingIpWarning();
    __resetProxyMisconfigCheck();
    mockTryGetRequestContext.mockReturnValue(undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // Regression: each IPv6 /128 got its own bucket, so one /64 could rotate addresses forever.
  it("puts different addresses of one IPv6 /64 in the same bucket", async () => {
    const deps = quietDeps();
    const policy = makePolicy({ limit: 2, key: undefined, keyBy: ["ip"] });
    await rateLimit(reqWith({ "x-forwarded-for": "2001:db8:1:2::1" }), policy, deps);
    await rateLimit(reqWith({ "x-forwarded-for": "2001:db8:1:2::2" }), policy, deps);
    await expect(rateLimit(reqWith({ "x-forwarded-for": "2001:db8:1:2:ffff::3" }), policy, deps))
      .rejects.toBeInstanceOf(RateLimitError);
    await expect(rateLimit(reqWith({ "x-forwarded-for": "2001:db8:1:3::1" }), policy, deps))
      .resolves.toEqual(expect.objectContaining({ allowed: true }));
  });

  // Regression: with no client IP an unauthenticated email/write endpoint had no limit at all.
  it("counts no-IP requests in one site-wide bucket with siteWideLimit", async () => {
    vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "");
    const deps = quietDeps();
    const policy = makePolicy({ limit: 1, key: undefined, keyBy: ["ip"], noIpFallback: { siteWideLimit: 3 } });
    for (let i = 0; i < 3; i++) {
      await expect(rateLimit(reqWith(), policy, deps)).resolves.toEqual(expect.objectContaining({ allowed: true, limit: 3 }));
    }
    await expect(rateLimit(reqWith(), policy, deps)).rejects.toBeInstanceOf(RateLimitError);
    expect(deps.logger?.warn).toHaveBeenCalledWith(expect.stringContaining("no valid client IP"));
  });

  it("keeps per-IP buckets (policy limit) separate from the no-IP bucket", async () => {
    const deps = quietDeps();
    const policy = makePolicy({ limit: 1, key: undefined, keyBy: ["ip"], noIpFallback: { siteWideLimit: 5 } });
    await rateLimit(reqWith({ "x-forwarded-for": "203.0.113.1" }), policy, deps);
    await expect(rateLimit(reqWith({ "x-forwarded-for": "203.0.113.1" }), policy, deps)).rejects.toBeInstanceOf(RateLimitError);
    await expect(rateLimit(reqWith(), policy, deps)).resolves.toEqual(expect.objectContaining({ allowed: true, limit: 5 }));
  });

  it("keys by the authenticated membership (userTenantId) with byUser when there is no IP", async () => {
    vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "");
    const increment = vi.fn(async () => ({ count: 1, expiresAt: 0 }));
    const deps: RateLimitDeps = { store: { get: vi.fn(), increment }, clock: makeClock(5_000), logger: { warn: vi.fn() } };
    mockTryGetRequestContext.mockReturnValue({ userTenantId: "64b000000000000000000001" } as ReturnType<typeof tryGetRequestContext>);
    await rateLimit(reqWith(), DEFAULT_RATE_LIMIT_POLICY, deps);
    expect(increment).toHaveBeenCalledWith(expect.stringContaining(":userTenant/64b000000000000000000001:"), 60_000);
  });

  it("still skips the default policy for unauthenticated no-IP requests", async () => {
    vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "");
    const store: RateLimitStore = { get: vi.fn(), increment: vi.fn() };
    await rateLimit(reqWith(), DEFAULT_RATE_LIMIT_POLICY, { store, logger: { warn: vi.fn() } });
    expect(store.increment).not.toHaveBeenCalled();
  });

  it("rejects siteWideLimit on a token-bucket policy", async () => {
    vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "");
    const policy = { strategy: "token-bucket", limit: 5, windowMs: 0, burst: 5, rate: 1, keyBy: ["ip"], noIpFallback: { siteWideLimit: 10 } } as RateLimitPolicy;
    await expect(rateLimit(reqWith(), policy, quietDeps())).rejects.toBeInstanceOf(RateLimitPolicyError);
  });

  // Regression: the misconfiguration only threw for a request with no client
  // IP, so it could ship unnoticed until the IP setup changed.
  it("rejects siteWideLimit on a token-bucket policy for a request WITH a client IP, before counting", async () => {
    vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "1");
    const store: RateLimitStore = { get: vi.fn(), increment: vi.fn() };
    const policy = { strategy: "token-bucket", limit: 5, windowMs: 0, burst: 5, rate: 1, keyBy: ["ip"], noIpFallback: { siteWideLimit: 10 } } as RateLimitPolicy;
    await expect(rateLimit(reqWith({ "x-forwarded-for": "203.0.113.1" }), policy, { store, logger: { warn: vi.fn() } }))
      .rejects.toBeInstanceOf(RateLimitPolicyError);
    expect(store.increment).not.toHaveBeenCalled();
  });

  // Regression: a proxy that sets only X-Real-IP made everyone share the proxy's bucket silently.
  it("warns once when every request resolves to the same private address", async () => {
    const deps = quietDeps();
    const policy = makePolicy({ limit: 1_000, key: undefined, keyBy: ["ip"] });
    for (let i = 0; i < 25; i++) await rateLimit(reqWith({ "x-forwarded-for": "172.18.0.1" }), policy, deps);
    expect(deps.logger?.warn).toHaveBeenCalledTimes(1);
    expect(deps.logger?.warn).toHaveBeenCalledWith(expect.stringContaining("$proxy_add_x_forwarded_for"));
  });

  it("does not warn once a public client address was seen", async () => {
    const deps = quietDeps();
    const policy = makePolicy({ limit: 1_000, key: undefined, keyBy: ["ip"] });
    await rateLimit(reqWith({ "x-forwarded-for": "203.0.113.9" }), policy, deps);
    for (let i = 0; i < 25; i++) await rateLimit(reqWith({ "x-forwarded-for": "172.18.0.1" }), policy, deps);
    expect(deps.logger?.warn).not.toHaveBeenCalled();
  });
});

describe("rateLimit — bounded bucket keys", () => {
  it("hashes an over-long or free-form key part so the bucket key stays small", async () => {
    const increment = vi.fn(async () => ({ count: 1, expiresAt: 0 }));
    const store: RateLimitStore = { get: vi.fn(), increment };
    const deps: RateLimitDeps = { store, clock: makeClock(5_000) };
    await rateLimit(makeRequest(), makePolicy({ key: "x".repeat(8_000) }), deps);
    await rateLimit(makeRequest(), makePolicy({ key: "has spaces & <tags>" }), deps);
    for (const [bucketKey] of increment.mock.calls as unknown as Array<[string]>) {
      expect(bucketKey.length).toBeLessThan(150);
      expect(bucketKey).toMatch(/:#[0-9a-f]{64}:/);
    }
  });

  it("keeps short safe key parts readable", async () => {
    const increment = vi.fn(async () => ({ count: 1, expiresAt: 0 }));
    await rateLimit(makeRequest(), makePolicy({ key: "64b000000000000000000001" }), {
      store: { get: vi.fn(), increment },
      clock: makeClock(5_000),
    });
    expect(increment).toHaveBeenCalledWith("rl:v1:fixed-window:default:64b000000000000000000001:0", 10_000);
  });
});

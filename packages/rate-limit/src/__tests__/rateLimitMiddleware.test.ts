import { describe, it, expect, vi, afterEach } from "vitest";
import { rateLimitMiddleware } from "../middleware/rateLimitMiddleware.js";
import type { RateLimitMiddlewareConfig } from "../middleware/rateLimitMiddleware.js";
import { RateLimitError } from "../errors.js";
import { createMemoryStore } from "../stores/memoryStore.js";
import type { RequestContext } from "@moix197/next-server";
import type { RateLimitDeps, RateLimitPolicy } from "../types.js";

function makeCtx(url = "http://localhost/api/test"): RequestContext {
  return {
    requestId: "test-id",
    method: "GET",
    req: new Request(url),
    body: null,
    searchParams: new URLSearchParams(),
    startedAt: Date.now(),
    state: new Map(),
  };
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

describe("rateLimitMiddleware", () => {
  afterEach(() => {
    delete process.env.RATE_LIMIT_ENABLED;
  });

  it("has name 'rateLimit'", () => {
    expect(rateLimitMiddleware.name).toBe("rateLimit");
  });

  it("before returns without throwing when under the limit", async () => {
    const store = createMemoryStore();
    const cfg: RateLimitMiddlewareConfig = { ...makePolicy({ limit: 5 }), deps: { store } };
    const ctx = makeCtx();
    await expect(rateLimitMiddleware.before!(ctx, cfg)).resolves.toBeUndefined();
  });

  it("before throws RateLimitError when over the limit (enforce mode)", async () => {
    const store = createMemoryStore();
    const cfg: RateLimitMiddlewareConfig = { ...makePolicy({ limit: 1 }), deps: { store } };

    // First call — allowed (count=1, limit=1)
    await rateLimitMiddleware.before!(makeCtx(), cfg);
    // Second call — over limit (count=2)
    let thrownErr: unknown;
    try {
      await rateLimitMiddleware.before!(makeCtx(), cfg);
    } catch (e) {
      thrownErr = e;
    }
    expect(thrownErr).toBeInstanceOf(RateLimitError);
  });

  it("thrown RateLimitError carries all 4 rate-limit headers", async () => {
    const store = createMemoryStore();
    const cfg: RateLimitMiddlewareConfig = { ...makePolicy({ limit: 1 }), deps: { store } };

    await rateLimitMiddleware.before!(makeCtx(), cfg);
    let err: RateLimitError | undefined;
    try {
      await rateLimitMiddleware.before!(makeCtx(), cfg);
    } catch (e) {
      err = e as RateLimitError;
    }
    expect(err).toBeInstanceOf(RateLimitError);
    expect(err!.headers).toMatchObject({
      "X-RateLimit-Limit": expect.any(String),
      "X-RateLimit-Remaining": expect.any(String),
      "X-RateLimit-Reset": expect.any(String),
      "Retry-After": expect.any(String),
    });
  });

  it("before does not throw in observe mode even when over limit", async () => {
    const store = createMemoryStore();
    const cfg: RateLimitMiddlewareConfig = { ...makePolicy({ limit: 1, observe: true }), deps: { store } };

    await rateLimitMiddleware.before!(makeCtx(), cfg);
    // Over limit but observe — must not throw
    await expect(rateLimitMiddleware.before!(makeCtx(), cfg)).resolves.toBeUndefined();
  });

  it("observe mode calls logger.warn when over limit", async () => {
    const store = createMemoryStore();
    const warnSpy = vi.fn();
    const cfg: RateLimitMiddlewareConfig = {
      ...makePolicy({ limit: 1, observe: true }),
      deps: { store, logger: { warn: warnSpy } },
    };

    await rateLimitMiddleware.before!(makeCtx(), cfg);
    await rateLimitMiddleware.before!(makeCtx(), cfg);
    expect(warnSpy).toHaveBeenCalledOnce();
  });

  it("RATE_LIMIT_ENABLED=false means before never throws", async () => {
    process.env.RATE_LIMIT_ENABLED = "false";
    const store = createMemoryStore();
    const cfg: RateLimitMiddlewareConfig = { ...makePolicy({ limit: 1 }), deps: { store } };

    // Hit many times — should never throw
    for (let i = 0; i < 5; i++) {
      await expect(rateLimitMiddleware.before!(makeCtx(), cfg)).resolves.toBeUndefined();
    }
  });

  it("has no after or error hook", () => {
    expect(rateLimitMiddleware.after).toBeUndefined();
    expect(rateLimitMiddleware.error).toBeUndefined();
  });
});

import { describe, it, expect, vi } from "vitest";

// Static mock + static import: the module graph loads once at collection, so
// the test no longer re-imports it under full-suite load (that cold import
// used to exceed the default timeout).
vi.mock("../logger", () => ({ getLogger: vi.fn() }));

import { rateLimit, __resetHealthCache } from "../rateLimit";
import { getLogger } from "../logger";

describe("rateLimit — deps.logger bypasses getLogger", () => {
  it("does not call getLogger when deps.logger is provided", async () => {
    __resetHealthCache();
    const mockLogger = { warn: vi.fn() };
    const policy = {
      strategy: "fixed-window" as const,
      limit: 1,
      windowMs: 60_000,
      key: "di-test",
      observe: true,
    };
    const req = new Request("http://localhost/api/test");
    const deps = { logger: mockLogger, isRedisHealthy: async () => false };

    await rateLimit(req, policy, deps);
    // Over the limit; observe mode logs instead of throwing.
    await rateLimit(req, policy, deps);

    expect(mockLogger.warn).toHaveBeenCalledWith("rate limit exceeded", expect.objectContaining({ limit: 1 }));
    expect(getLogger).not.toHaveBeenCalled();
  });
});

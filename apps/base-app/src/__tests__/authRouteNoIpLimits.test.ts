import { describe, it, expect, vi } from "vitest";

const routeConfigs = vi.hoisted((): Array<{ rateLimit?: unknown }> => []);

// Capture each route's RouteConfig instead of building the middleware chain.
vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (_handlers: unknown, config: { rateLimit?: unknown }) => {
        routeConfigs.push(config);
        return vi.fn();
    },
}));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@moix197/db/server", () => ({}));
vi.mock("next-auth/jwt", () => ({ encode: vi.fn() }));

describe("unauthenticated auth routes: no-IP site-wide backstop", () => {
    // Regression: with no client IP these routes had no limit at all.
    it("verify-otp counts no-IP requests in a 30/min site-wide bucket", async () => {
        routeConfigs.length = 0;
        await import("../app/api/auth/verify-otp/route");
        expect(routeConfigs[0]!.rateLimit).toEqual(
            expect.objectContaining({ keyBy: ["ip"], limit: 5, durable: true, noIpFallback: { siteWideLimit: 30 } }),
        );
    });

    it("pwa-bridge/create counts no-IP requests in a 60/min site-wide bucket", async () => {
        routeConfigs.length = 0;
        await import("../app/api/auth/pwa-bridge/create/route");
        expect(routeConfigs[0]!.rateLimit).toEqual(
            expect.objectContaining({ keyBy: ["ip"], limit: 10, durable: true, noIpFallback: { siteWideLimit: 60 } }),
        );
    });
});

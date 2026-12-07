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
vi.mock("next-auth/jwt", () => ({ encode: vi.fn() }));
vi.mock("@moix197/web_auth", () => ({ requireUserWithRole: vi.fn() }));

import { DEFAULT_RATE_LIMIT_POLICY, composeKey } from "@moix197/rate-limit/server";
import type { RateLimitPolicy } from "@moix197/rate-limit/server";

const ROUTE_MODULES: Record<string, () => Promise<unknown>> = {
    acceptinvite: () => import("../app/api/acceptinvite/route"),
    generateWorkspaceInvite: () => import("../app/api/generateWorkspaceInvite/route"),
    "payments/capture": () => import("../app/api/payments/capture/route"),
    "payments/checkout": () => import("../app/api/payments/checkout/route"),
    "pdf/extract-and-update": () => import("../app/api/pdf/extract-and-update/route"),
    upload: () => import("../app/api/upload/route"),
    "webhooks/[provider]": () => import("../app/api/webhooks/[provider]/route"),
    "auth/send-magic-link": () => import("../app/api/auth/send-magic-link/route"),
    "auth/verify-otp": () => import("../app/api/auth/verify-otp/route"),
    "auth/pwa-bridge/create": () => import("../app/api/auth/pwa-bridge/create/route"),
};

async function loadRoutePolicy(load: () => Promise<unknown>): Promise<RateLimitPolicy> {
    routeConfigs.length = 0;
    await load();
    return routeConfigs[0].rateLimit as RateLimitPolicy;
}

describe("route-level rate-limit policies", () => {
    // Regression: generateWorkspaceInvite, payments/checkout and pdf/extract
    // all keyed `rl:v1:fixed-window:default:<userTenantId>` (one shared
    // counter with different windows), and webhooks/[provider] shared
    // `...:default:<ip>` with the global 400/min default.
    it("each has its own prefix, so no two policies (or the global default) share a bucket key", async () => {
        const keys = [composeKey(DEFAULT_RATE_LIMIT_POLICY, ["same-part"])];
        for (const [route, load] of Object.entries(ROUTE_MODULES)) {
            const policy = await loadRoutePolicy(load);
            expect(policy.prefix, route).toBeTruthy();
            keys.push(composeKey(policy, ["same-part"]));
        }
        expect(new Set(keys).size).toBe(keys.length);
    }, 30_000);
});

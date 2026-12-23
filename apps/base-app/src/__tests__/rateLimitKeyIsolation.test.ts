import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";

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
vi.mock("@moix197/mailer", () => ({ sendVerificationEmail: vi.fn() }));
vi.mock("@moix197/i18n/server", () => ({ serverT: (key: string) => key }));
vi.mock("@/lib/magicLinkRateLimit", () => ({ consumeMagicLinkEmailBudget: vi.fn() }));
vi.mock("next-auth/jwt", () => ({ encode: vi.fn() }));
vi.mock("@moix197/auth", () => ({}));
vi.mock("@/config/setupEmailIntegrations", () => ({ setupEmailIntegrations: vi.fn() }));
vi.mock("@/lib/gmailIntegrationActivation", () => ({ activateGmailIntegration: vi.fn() }));
vi.mock("@moix197/db/utils/connection", () => ({ connectToDatabase: vi.fn(async () => undefined) }));

import { DEFAULT_RATE_LIMIT_POLICY, rateLimit } from "@moix197/rate-limit/server";
import type { RateLimitDeps, RateLimitPolicy } from "@moix197/rate-limit/server";
import { createMongoRateLimitStore } from "@moix197/db/utils/rateLimitBuckets";

const SYSTEM_TENANT_ID = "64b000000000000000000001";
const IP = "203.0.113.5";
const ROUTE_MODULES = {
    "send-magic-link": () => import("../app/api/auth/send-magic-link/route"),
    "verify-otp": () => import("../app/api/auth/verify-otp/route"),
    "pwa-bridge/create": () => import("../app/api/auth/pwa-bridge/create/route"),
    "pwa-bridge/complete": () => import("../app/api/auth/pwa-bridge/complete/route"),
    "pwa-bridge/poll": () => import("../app/api/auth/pwa-bridge/poll/route"),
    "pwa-bridge/context": () => import("../app/api/auth/pwa-bridge/context/route"),
    "gmail bridge claim": () => import("../app/api/email/connect/gmail/claim/route"),
};
const ROUTES = Object.keys(ROUTE_MODULES) as Array<keyof typeof ROUTE_MODULES>;
const routePolicies: Record<string, RateLimitPolicy> = {};

const req = (withIp: boolean) =>
    new Request("http://localhost/api/auth/x", {
        method: "POST",
        headers: withIp ? { "x-forwarded-for": IP } : {},
    });

/** Keys one request reaches the store with: [per-IP key, no-IP key]. */
async function keysFor(policy: RateLimitPolicy, deps: RateLimitDeps, seen: string[]): Promise<string[]> {
    const start = seen.length;
    await rateLimit(req(true), policy, deps);
    await rateLimit(req(false), policy, deps);
    return seen.slice(start);
}

function makeFakeRedis(seen: string[]) {
    const counts = new Map<string, number>();
    return {
        // Same KEYS[1] position as the store's EVAL (script, numKeys, key, ...args).
        eval: vi.fn(async (_script: string, _numKeys: number, key: string) => {
            seen.push(key);
            counts.set(key, (counts.get(key) ?? 0) + 1);
            return [counts.get(key), Date.now() + 60_000];
        }),
    };
}

function makeBucketModel(seen: string[]) {
    return {
        findOneAndUpdate: vi.fn(async (filter: { key: string }) => {
            seen.push(filter.key);
            return { count: 1, expiresAt: new Date(Date.now() + 60_000) };
        }),
        findOne: vi.fn(async () => null),
    };
}

function expectAllDistinct(keys: string[]) {
    expect(new Set(keys).size).toBe(keys.length);
}

beforeAll(async () => {
    for (const route of ROUTES) {
        routeConfigs.length = 0;
        await ROUTE_MODULES[route]();
        routePolicies[route] = routeConfigs[0]!.rateLimit as RateLimitPolicy;
    }
});

describe("durable per-IP auth limits: bucket keys are isolated per route", () => {
    beforeEach(() => {
        vi.stubEnv("VERCEL", "");
        vi.stubEnv("RATE_LIMIT_TRUSTED_PROXY", "1");
    });
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    // Regression: no prefix, so all three routes shared `...:default:no-ip`
    // (30 pwa-bridge calls blocked login) and `...:default:<ip>` with the
    // global 400/min default (any 5 API calls made login answer 429).
    it("Redis store: per-IP and no-IP keys differ between the routes and from the global default", async () => {
        const seen: string[] = [];
        const redis = makeFakeRedis(seen);
        const deps: RateLimitDeps = {
            getRedis: () => redis as unknown as ReturnType<NonNullable<RateLimitDeps["getRedis"]>>,
            isRedisHealthy: async () => true,
            clock: { now: () => 1_000_000_000 },
            logger: { warn: vi.fn() },
        };

        const routeKeys = [];
        for (const route of ROUTES) routeKeys.push(...(await keysFor(routePolicies[route]!, deps, seen)));
        const defaultKeys = await keysFor(DEFAULT_RATE_LIMIT_POLICY, deps, seen);

        expect(routeKeys).toHaveLength(ROUTES.length * 2);
        expect(defaultKeys).toHaveLength(1); // no-IP, unauthenticated: the default skips
        expectAllDistinct([...routeKeys, ...defaultKeys]);
    });

    it("Mongo durable store: per-IP and no-IP keys differ between the routes and from the global default", async () => {
        const seen: string[] = [];
        const durableStore = createMongoRateLimitStore({ bucketModel: makeBucketModel(seen), tenantId: SYSTEM_TENANT_ID });
        // Later clock than the Redis test, so the cached Redis health is re-checked.
        const deps: RateLimitDeps = {
            durableStore,
            isRedisHealthy: async () => false,
            clock: { now: () => 2_000_000_000 },
            logger: { warn: vi.fn() },
        };

        const routeKeys = [];
        for (const route of ROUTES) routeKeys.push(...(await keysFor(routePolicies[route]!, deps, seen)));
        const memoryKeys: string[] = [];
        const defaultKeys = await keysFor(DEFAULT_RATE_LIMIT_POLICY, {
            ...deps,
            store: { get: async () => null, increment: async (key) => { memoryKeys.push(key); return { count: 1, expiresAt: 0 }; } },
        }, memoryKeys);

        expect(routeKeys).toHaveLength(ROUTES.length * 2);
        expect(defaultKeys).toHaveLength(1);
        expectAllDistinct([...routeKeys, ...defaultKeys]);
    });

    it("requires a non-default prefix", async () => {
        const { durableIpRateLimit } = await import("@/lib/durableIpRateLimit");
        expect(() => durableIpRateLimit("", 5)).toThrow(/prefix/);
        expect(() => durableIpRateLimit("default", 5)).toThrow(/prefix/);
    });
});

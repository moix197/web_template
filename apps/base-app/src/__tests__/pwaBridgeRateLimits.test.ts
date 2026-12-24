/**
 * PWA bridge poll / context and the Gmail bridge claim are rate limited per
 * IP (durable, unique prefixes, no-IP site-wide backstop). The apps poll
 * every 2 s (30/min), so the per-IP poll/claim limit must leave room for
 * several apps polling at once behind one NAT.
 */
import { describe, it, expect, vi } from "vitest";

const routeConfigs = vi.hoisted((): Array<{ rateLimit?: unknown }> => []);

vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (_handlers: unknown, config: { rateLimit?: unknown }) => {
        routeConfigs.push(config);
        return vi.fn();
    },
}));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@moix197/db/server", () => ({}));
vi.mock("@moix197/auth", () => ({}));
vi.mock("@moix197/i18n/server", () => ({ serverT: (key: string) => key }));
vi.mock("@/config/setupEmailIntegrations", () => ({ setupEmailIntegrations: vi.fn() }));
vi.mock("@/lib/gmailIntegrationActivation", () => ({ activateGmailIntegration: vi.fn() }));

/** Client poll interval (PwaOAuthButton / ConnectGmailButton): every 2 s. */
const CLIENT_POLLS_PER_MINUTE = 30;
const APPS_BEHIND_ONE_NAT = 4;

async function rateLimitOf(load: () => Promise<unknown>) {
    routeConfigs.length = 0;
    await load();
    return routeConfigs[0]!.rateLimit;
}

describe("PWA bridge read/poll routes: durable per-IP limits", () => {
    it.each([
        ["pwa-bridge/poll", () => import("../app/api/auth/pwa-bridge/poll/route"), "auth-pwa-bridge-poll", 120, 600],
        ["gmail bridge claim", () => import("../app/api/email/connect/gmail/claim/route"), "email-gmail-bridge-claim", 120, 600],
        ["pwa-bridge/context", () => import("../app/api/auth/pwa-bridge/context/route"), "auth-pwa-bridge-context", 30, 300],
    ])("%s", async (_label, load, prefix, limit, noIp) => {
        // Polled routes must fit several apps polling at once behind one NAT
        if (prefix !== "auth-pwa-bridge-context") expect(limit).toBeGreaterThanOrEqual(CLIENT_POLLS_PER_MINUTE * APPS_BEHIND_ONE_NAT);
        expect(await rateLimitOf(load)).toEqual(expect.objectContaining({
            prefix,
            limit,
            keyBy: ["ip"],
            durable: true,
            noIpFallback: { siteWideLimit: noIp },
        }));
    });

});

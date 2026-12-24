import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import type { IndustryFeature } from "@/industries/_core/features";

// POST /api/webhooks/gmail/push runs outside customApiHandler, so it applies
// the feature gate's deployment layer itself: 404 when no industry of the
// deployment has gmail (before rate limiting or reading the body), today's
// behaviour otherwise.

const m = vi.hoisted(() => ({
    entries: [] as unknown[],
    rateLimitWebhook: vi.fn(),
    handleGmailPush: vi.fn(),
}));

vi.mock("@/industries/registry", async () => {
    const { buildIndustryRegistry, defineIndustry } = await import("@/industries/_core/defineIndustry");
    const make = (key: string, features?: Partial<Record<IndustryFeature, boolean>>) =>
        defineIndustry({ key, label: { en: key, es: key }, visibility: "public", roles: "standard", categories: {}, features });
    const all = { workshop: make("workshop"), kiosk: make("kiosk"), poc_a: make("poc_a", { gmail: false }), system: make("system") };
    m.entries = Object.values(all);
    return {
        LEGACY_INDUSTRY_KEYS: ["lovebooks", "custom"],
        get industryRegistry() {
            return buildIndustryRegistry(m.entries as Parameters<typeof buildIndustryRegistry>[0]);
        },
        __entries: all,
    };
});
vi.mock("@/config/setupEmailIntegrations", () => ({ setupEmailIntegrations: vi.fn() }));
vi.mock("@moix197/email-integrations/config", () => ({
    getEmailIntegrationsConfig: () => ({ gmail: { pubsubAudience: "aud", pubsubServiceAccount: "sa@example.com" } }),
}));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@moix197/db/server", () => ({ getDataFromDb: vi.fn() }));
vi.mock("@moix197/rate-limit/server", () => ({
    rateLimitWebhook: m.rateLimitWebhook,
    RateLimitError: class RateLimitError extends Error {},
}));
vi.mock("../app/api/webhooks/gmail/push/handler", () => ({ handleGmailPush: m.handleGmailPush }));

import { POST } from "../app/api/webhooks/gmail/push/route";
import * as registryModule from "@/industries/registry";

const entries = (registryModule as unknown as { __entries: Record<string, unknown> }).__entries;

function useRegistry(...keys: string[]) {
    m.entries = keys.map((key) => entries[key]);
}

const push = () =>
    POST(
        new NextRequest("http://localhost/api/webhooks/gmail/push", {
            method: "POST",
            headers: { Authorization: "Bearer token", "content-type": "application/json" },
            body: JSON.stringify({ message: { data: "e30=" } }),
        }),
    );

beforeEach(() => {
    vi.clearAllMocks();
});

describe("POST /api/webhooks/gmail/push feature gate", () => {
    it("answers 404 when no industry of the deployment has gmail, before rate limiting or ingest", async () => {
        useRegistry("poc_a", "system");
        const res = await push();
        expect(res.status).toBe(404);
        expect(await res.json()).toEqual(expect.objectContaining({ err: true, code: "feature_not_enabled" }));
        expect(m.rateLimitWebhook).not.toHaveBeenCalled();
        expect(m.handleGmailPush).not.toHaveBeenCalled();
    });

    it.each([["workshop"], ["kiosk"]])("behaves as today in a deployment with %s (ingests and acks)", async (key) => {
        useRegistry(key, "poc_a", "system");
        const res = await push();
        expect(res.status).toBe(200);
        expect(m.rateLimitWebhook).toHaveBeenCalledTimes(1);
        expect(m.handleGmailPush).toHaveBeenCalledWith(
            expect.any(String),
            "Bearer token",
            expect.objectContaining({ pubsubAudience: "aud", pubsubServiceAccount: "sa@example.com" }),
        );
    });
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import type { IndustryFeature } from "@/industries/_core/features";

// GET /api/email/callback/gmail runs outside customApiHandler, so it applies
// the feature gate's deployment layer itself: 404 when no industry of the
// deployment has gmail, today's behaviour otherwise.

const m = vi.hoisted(() => ({
    entries: [] as unknown[],
    exchangeCodeForTokens: vi.fn(),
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
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/config/setupEmailIntegrations", () => ({ setupEmailIntegrations: vi.fn() }));
vi.mock("@/config/setupMailer", () => ({ setupMailer: vi.fn() }));
vi.mock("@/config/setupAuth", () => ({ setupAuth: vi.fn() }));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@moix197/web_auth", () => ({ requireUserWithRole: vi.fn() }));
vi.mock("@moix197/email-integrations/server", () => ({
    exchangeCodeForTokens: m.exchangeCodeForTokens,
    getConnectedEmail: vi.fn(),
}));
vi.mock("@/lib/gmailIntegrationActivation", () => ({ activateGmailIntegration: vi.fn() }));
vi.mock("@/lib/gmailBridgeTokens", () => ({ encryptGmailBridgeTokens: () => "iv:tag:encrypted" }));
vi.mock("@/lib/pwaBridgeSession", () => ({ captureGmailBridgeTokens: vi.fn(), isPendingBridgeSession: vi.fn() }));

import { GET } from "../app/api/email/callback/gmail/route";
import * as registryModule from "@/industries/registry";

const entries = (registryModule as unknown as { __entries: Record<string, unknown> }).__entries;

function useRegistry(...keys: string[]) {
    m.entries = keys.map((key) => entries[key]);
}

const callback = () => GET(new Request("http://localhost/api/email/callback/gmail?code=auth-code&state=bad-state"));

beforeEach(() => {
    vi.clearAllMocks();
});

describe("GET /api/email/callback/gmail feature gate", () => {
    it("answers 404 when no industry of the deployment has gmail, before any OAuth work", async () => {
        useRegistry("poc_a", "system");
        const res = await callback();
        expect(res.status).toBe(404);
        expect(await res.json()).toEqual(expect.objectContaining({ err: true, code: "feature_not_enabled" }));
        expect(m.exchangeCodeForTokens).not.toHaveBeenCalled();
    });

    it.each([["workshop"], ["kiosk"]])("behaves as today in a deployment with %s (state check, error redirect)", async (key) => {
        useRegistry(key, "system");
        const res = await callback();
        expect(res.status).toBe(307);
        expect(res.headers.get("location")).toContain("/dashboard?emailConnect=error");
        expect(m.exchangeCodeForTokens).not.toHaveBeenCalled();
    });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserTenantContext } from "@moix197/helpers";

// A known industry outside ENABLED_INDUSTRIES (poc-workspaces C01): sign-in
// and tenant saves still validate, but the workspace loses its configs,
// features and writes. Core's own industry and the example app's.

const mocks = vi.hoisted(() => ({ handler: null as unknown, getRequestContext: vi.fn() }));

vi.mock("@/industries/registry", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/industries/registry")>();
    const { buildIndustryRegistry } = await import("@/industries/_core/defineIndustry");
    const { exampleIndustries } = await import("./exampleApp/registry");
    return { ...actual, industryRegistry: buildIndustryRegistry(exampleIndustries(actual.industryRegistry.list)) };
});
vi.mock("@/lib/customApiHandler", () => ({
    customApiHandler: (handlers: { GET: () => unknown }) => {
        mocks.handler = handlers.GET;
        return handlers.GET;
    },
}));
vi.mock("@moix197/i18n/server", () => ({ serverT: (key: string) => key }));
vi.mock("@moix197/next-server", () => ({
    UserFacingError: class UserFacingError extends Error {
        readonly statusCode: number;
        constructor(params: { key: string; statusCode: number }) {
            super(params.key);
            this.statusCode = params.statusCode;
        }
    },
    getRequestContext: mocks.getRequestContext,
}));
vi.mock("@/data/models/models", () => ({ basicModels: {} }));
vi.mock("@moix197/web_auth", () => ({ filterConfigsForUser: vi.fn((configs: unknown) => configs) }));
vi.mock("@/data/roles/registry", () => ({ industryRoleRegistry: {} }));
vi.mock("@moix197/db/server/crud", () => ({ checkIfItemExistsOnDb: vi.fn() }));

import "../app/api/getFilteredConfigs/route";
import Tenant from "@/data/models/Tenants.model";
import { getConfigByCategory } from "@/data/config/configs";
import { FEATURE_CATEGORIES, INDUSTRY_FEATURES } from "@/industries/_core/features";
import { industriesWithFeature, industriesWithoutFeature } from "@/industries/featureKeys";
import { getIndustryFeatures, industryHasFeature, isIndustryAvailable } from "@/lib/industryFeatures";
import { assertWorkspaceWritable } from "@/lib/workspaceWritable";

const TENANT_ID = "64b000000000000000000001";
const ALL_FEATURE_CATEGORIES = new Set(INDUSTRY_FEATURES.flatMap((feature) => FEATURE_CATEGORIES[feature]));

function makeUserTenant(industry: string, status = "active"): UserTenantContext {
    return { _id: "64b0000000000000000000a1", role: "owner", tenantId: { _id: TENANT_ID, status, industry } } as UserTenantContext;
}

function runFilteredConfigs(industry: string) {
    mocks.getRequestContext.mockReturnValue({ userTenant: { role: "owner", tenantId: { _id: TENANT_ID, industry } } });
    return (mocks.handler as () => Promise<{ value: { configs: Record<string, unknown> } }>)();
}

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("ENABLED_INDUSTRIES=workshop: kiosk is disabled", () => {
    beforeEach(() => {
        vi.stubEnv("ENABLED_INDUSTRIES", "workshop");
    });

    it("getConfigByCategory(kiosk) is exactly the common keys minus every feature category", () => {
        const commonKeys = Object.keys(getConfigByCategory(undefined));
        const expected = commonKeys.filter((key) => !ALL_FEATURE_CATEGORIES.has(key));
        expect(Object.keys(getConfigByCategory("kiosk")).sort()).toEqual(expected.sort());
    });

    it("getFilteredConfigs answers 403 errors.industryNotAvailable for a kiosk member", async () => {
        await expect(runFilteredConfigs("kiosk")).rejects.toMatchObject({
            message: "errors.industryNotAvailable",
            statusCode: 403,
        });
    });

    it.each(["acme", "lovebooks"])("getFilteredConfigs gives the same answer for %s, an industry the app does not have", async (industry) => {
        await expect(runFilteredConfigs(industry)).rejects.toMatchObject({ message: "errors.industryNotAvailable", statusCode: 403 });
    });

    it("getFilteredConfigs still serves an enabled workshop member", async () => {
        const result = await runFilteredConfigs("workshop");
        expect(result.value.configs).toHaveProperty("repairs");
    });

    it("assertWorkspaceWritable refuses an active kiosk tenant", () => {
        expect(() => assertWorkspaceWritable(makeUserTenant("kiosk"))).toThrow("errors.industryNotAvailable");
    });

    it("assertWorkspaceWritable lets an active workshop tenant write", () => {
        expect(() => assertWorkspaceWritable(makeUserTenant("workshop"))).not.toThrow();
    });

    it("assertWorkspaceWritable keeps today's rules for legacy and unknown industries", () => {
        expect(() => assertWorkspaceWritable(makeUserTenant("lovebooks"))).not.toThrow();
        expect(() => assertWorkspaceWritable(makeUserTenant("acme", "paused"))).toThrow(/frozen/);
    });

    it("kiosk has no features and is unavailable; workshop and system keep theirs", () => {
        expect(industryHasFeature("kiosk", "files")).toBe(false);
        expect(getIndustryFeatures("kiosk").size).toBe(0);
        expect(isIndustryAvailable("kiosk")).toBe(false);
        expect(isIndustryAvailable("workshop")).toBe(true);
        expect(isIndustryAvailable("system")).toBe(true);
        expect(isIndustryAvailable("lovebooks")).toBe(false);
        expect(industryHasFeature("workshop", "files")).toBe(true);
    });

    it("job and config keys skip kiosk", () => {
        expect(industriesWithoutFeature("billing")).not.toContain("kiosk");
        expect(industriesWithFeature("billing")).toEqual(["workshop", "system"]);
    });

    it("a kiosk tenant document still passes the Tenant enum", () => {
        const errors = new Tenant({ name: "Corner", slug: "corner", industry: "kiosk" }).validateSync()?.errors;
        expect(errors?.industry).toBeUndefined();
    });
});

describe("ENABLED_INDUSTRIES unset: every industry behaves as today", () => {
    it("serves kiosk configs, features and writes", async () => {
        vi.stubEnv("ENABLED_INDUSTRIES", undefined);
        expect(isIndustryAvailable("kiosk")).toBe(true);
        expect(industryHasFeature("kiosk", "files")).toBe(true);
        expect(() => assertWorkspaceWritable(makeUserTenant("kiosk"))).not.toThrow();
        expect(industriesWithFeature("billing")).toEqual(["workshop", "kiosk", "system"]);
        const result = await runFilteredConfigs("kiosk");
        expect(Object.keys(result.value.configs)).toEqual(Object.keys(getConfigByCategory("kiosk")));
    });
});

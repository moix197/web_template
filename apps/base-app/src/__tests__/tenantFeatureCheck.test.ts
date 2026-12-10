import { describe, it, expect, vi } from "vitest";
import type { IndustryFeature } from "@/industries/_core/features";

// Job-side feature checks (industry-features C03): one tenant read per job,
// fail closed on a missing tenant or malformed id, DB errors propagate.

vi.mock("@/industries/registry", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/industries/registry")>();
    const { buildIndustryRegistry, defineIndustry } = await import("@/industries/_core/defineIndustry");
    const make = (key: string, features: Partial<Record<IndustryFeature, boolean>>) =>
        defineIndustry({ key, label: { en: key, es: key }, visibility: "public", roles: "standard", categories: {}, features });
    return {
        ...actual,
        industryRegistry: buildIndustryRegistry([
            ...actual.industryRegistry.list,
            make("poc_a", { billing: false, payments: false, gmail: false, aiEmail: false }),
        ]),
    };
});

import { createTenantFeatureCheck, isBillingEnabledForIndustry, type TenantFeatureCheckDeps } from "@/lib/tenantFeatureCheck";

const TENANT = "0000000000000000000000aa";

function makeDeps(rows: Array<{ industry?: string | null }> | null): TenantFeatureCheckDeps & { getDataFromDb: ReturnType<typeof vi.fn> } {
    return { getDataFromDb: vi.fn().mockResolvedValue(rows), models: {} };
}

describe("createTenantFeatureCheck", () => {
    it("is true for a tenant whose industry has the feature (weddings)", async () => {
        const deps = makeDeps([{ industry: "weddings" }]);
        await expect(createTenantFeatureCheck("gmail", deps)(TENANT)).resolves.toBe(true);
        expect(deps.getDataFromDb).toHaveBeenCalledTimes(1);
        expect(deps.getDataFromDb).toHaveBeenCalledWith(expect.objectContaining({ category: "tenants", data: { _id: TENANT } }));
    });

    it("is false for a tenant whose industry has the feature off (poc_a, gmail off)", async () => {
        await expect(createTenantFeatureCheck("gmail", makeDeps([{ industry: "poc_a" }]))(TENANT)).resolves.toBe(false);
    });

    it.each([[[]], [null]])("is false for a missing tenant (%j)", async (rows) => {
        await expect(createTenantFeatureCheck("aiEmail", makeDeps(rows))(TENANT)).resolves.toBe(false);
    });

    it.each(["", "not-an-id", "0000000000000000000000zz"])("is false for malformed id %j without a DB call", async (id) => {
        const deps = makeDeps([{ industry: "weddings" }]);
        await expect(createTenantFeatureCheck("gmail", deps)(id)).resolves.toBe(false);
        expect(deps.getDataFromDb).not.toHaveBeenCalled();
    });

    it("rejects when the DB read throws (the queue retries)", async () => {
        const deps = makeDeps(null);
        deps.getDataFromDb.mockRejectedValue(new Error("db down"));
        await expect(createTenantFeatureCheck("gmail", deps)(TENANT)).rejects.toThrow("db down");
    });

    it("reads again on every call (no cache)", async () => {
        const deps = makeDeps([{ industry: "weddings" }]);
        const check = createTenantFeatureCheck("gmail", deps);
        await check(TENANT);
        await check(TENANT);
        expect(deps.getDataFromDb).toHaveBeenCalledTimes(2);
    });
});

describe("isBillingEnabledForIndustry", () => {
    it("is false only for a known billing-off industry", () => {
        expect(isBillingEnabledForIndustry("poc_a")).toBe(false);
        expect(isBillingEnabledForIndustry("weddings")).toBe(true);
    });

    it.each(["lovebooks", "custom", "not_registered", null, undefined, 42])("treats legacy/unknown %j as billing on", (industry) => {
        expect(isBillingEnabledForIndustry(industry)).toBe(true);
    });
});

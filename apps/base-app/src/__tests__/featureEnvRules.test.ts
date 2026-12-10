import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndustryFeature } from "@/industries/_core/features";

// Derived-key warning per enabled feature (poc-workspaces C01). Registry:
// weddings (all features), poc_a (billing, payments and gmail off), system.
// The env-check rules (files/gmail/aiEmail/realtime) wait for env-check.

vi.mock("@/industries/registry", async () => {
    const { buildIndustryRegistry, defineIndustry } = await import("@/industries/_core/defineIndustry");
    const make = (key: string, features?: Partial<Record<IndustryFeature, boolean>>) =>
        defineIndustry({ key, label: { en: key, es: key }, visibility: "public", roles: "standard", categories: {}, features });
    return {
        LEGACY_INDUSTRY_KEYS: ["lovebooks", "custom"],
        industryRegistry: buildIndustryRegistry([
            make("weddings"),
            make("poc_a", { billing: false, payments: false, gmail: false }),
            make("system"),
        ]),
    };
});

import { featuresUsingEncryptionKey, warnIfDerivedKeyUsedByEnabledFeatures } from "@/config/env/rules/features";

const APP_SECRET = "Zq8!rT2#mW5$kP9^vB3&nL6*xC1@yH4%";
const DERIVED = { APP_SECRET };
const EXPLICIT = { APP_SECRET, PAYMENT_ENCRYPTION_KEY: "explicit-key-value", PAYMENT_ENCRYPTION_SALT: "explicit-salt-value" };

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("derived payment encryption key warning", () => {
    it("billing on (weddings enabled): one warning naming the features, no secret value", () => {
        vi.stubEnv("ENABLED_INDUSTRIES", undefined);
        const log = vi.fn();
        expect(warnIfDerivedKeyUsedByEnabledFeatures(DERIVED, log)).toBe(true);
        expect(log).toHaveBeenCalledTimes(1);
        const message = String(log.mock.calls[0][0]);
        expect(message).toContain("billing, payments, gmail");
        expect(message).toContain("secrets:print");
        expect(message).not.toContain(APP_SECRET);
    });

    it("billing, payments and gmail off in every enabled industry: no warning", () => {
        vi.stubEnv("ENABLED_INDUSTRIES", "poc_a");
        const log = vi.fn();
        expect(featuresUsingEncryptionKey()).toEqual([]);
        expect(warnIfDerivedKeyUsedByEnabledFeatures(DERIVED, log)).toBe(false);
        expect(log).not.toHaveBeenCalled();
    });

    it("an explicit pair never warns", () => {
        vi.stubEnv("ENABLED_INDUSTRIES", undefined);
        const log = vi.fn();
        expect(warnIfDerivedKeyUsedByEnabledFeatures(EXPLICIT, log)).toBe(false);
        expect(log).not.toHaveBeenCalled();
    });
});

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
        const message = String(log.mock.calls[0]![0]);
        expect(message).toContain("billing, payments, gmail");
        expect(message).toContain("secrets:print");
        expect(message).not.toContain(APP_SECRET);
    });

    it("billing, payments and gmail off in every enabled industry: no warning", () => {
        const env = { ...DERIVED, ENABLED_INDUSTRIES: "poc_a" };
        const log = vi.fn();
        expect(featuresUsingEncryptionKey(env)).toEqual([]);
        expect(warnIfDerivedKeyUsedByEnabledFeatures(env, log)).toBe(false);
        expect(log).not.toHaveBeenCalled();
    });

    it("env-pure: reads ENABLED_INDUSTRIES from the env argument, never from process.env", () => {
        vi.stubEnv("ENABLED_INDUSTRIES", "poc_a");
        const log = vi.fn();
        expect(featuresUsingEncryptionKey({ ...DERIVED })).toEqual(["billing", "payments", "gmail"]);
        expect(warnIfDerivedKeyUsedByEnabledFeatures({ ...DERIVED }, log)).toBe(true);
        expect(String(log.mock.calls[0]![0])).toContain("billing, payments, gmail");
    });

    it("invalid ENABLED_INDUSTRIES: null features, one generic warning (no feature names)", () => {
        const env = { ...DERIVED, ENABLED_INDUSTRIES: "nope" };
        const log = vi.fn();
        expect(featuresUsingEncryptionKey(env)).toBeNull();
        expect(warnIfDerivedKeyUsedByEnabledFeatures(env, log)).toBe(true);
        expect(log).toHaveBeenCalledTimes(1);
        expect(String(log.mock.calls[0]![0])).not.toContain("used by");
    });

    it("an explicit pair never warns", () => {
        vi.stubEnv("ENABLED_INDUSTRIES", undefined);
        const log = vi.fn();
        expect(warnIfDerivedKeyUsedByEnabledFeatures(EXPLICIT, log)).toBe(false);
        expect(log).not.toHaveBeenCalled();
    });
});

// The instrumentation boot sequence with real modules (Phase 4 Invariant).
async function bootSecretLogs(env: Record<string, string>) {
    vi.resetModules();
    const features = await import("@/config/env/rules/features");
    const secrets = await import("@moix197/helpers/src/server/appSecrets");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const log = { error: vi.fn(), warn: vi.fn() };
    const warned = features.warnIfDerivedKeyUsedByEnabledFeatures(env, log.warn);
    secrets.reportAppSecretStatus(env, log, { derivedKeyWarning: !warned });
    const errors = log.error.mock.calls.length + consoleError.mock.calls.length;
    consoleError.mockRestore();
    return { warnings: log.warn.mock.calls.map((call) => String(call[0])), errors };
}

describe("boot sequence: exactly one derived-key warning whenever today logs one", () => {
    it("derived pair, all industries → 1 feature-named warning", async () => {
        const { warnings, errors } = await bootSecretLogs({ APP_SECRET });
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain("used by billing, payments, gmail");
        expect(errors).toBe(0);
    });

    it.each([["poc_a"], ["nope"]])("derived pair, ENABLED_INDUSTRIES=%s → 1 generic warning", async (enabled) => {
        const { warnings } = await bootSecretLogs({ APP_SECRET, ENABLED_INDUSTRIES: enabled });
        expect(warnings).toHaveLength(1);
        expect(warnings[0]).toContain("PAYMENT_ENCRYPTION_KEY");
        expect(warnings[0]).not.toContain("used by");
    });

    it("explicit pair → no warning", async () => {
        const { warnings, errors } = await bootSecretLogs(EXPLICIT);
        expect(warnings).toHaveLength(0);
        expect(errors).toBe(0);
    });

    it("rejected APP_SECRET → only the one error", async () => {
        const { warnings, errors } = await bootSecretLogs({ APP_SECRET: "a".repeat(64) });
        expect(warnings).toHaveLength(0);
        expect(errors).toBe(1);
    });
});

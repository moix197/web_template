import { afterEach, describe, expect, it, vi } from "vitest";
import { isIndustryEnabled, parseEnabledIndustries } from "@/industries/enabledIndustries";
import { listActiveIndustries } from "@/industries/activeIndustries";

// ENABLED_INDUSTRIES parse matrix (poc-workspaces C01 Invariant): `system` is
// always enabled and unknown keys never pass silently.

vi.mock("@/industries/registry", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/industries/registry")>();
    const { buildIndustryRegistry } = await import("@/industries/_core/defineIndustry");
    const { exampleIndustries } = await import("./exampleApp/registry");
    return { ...actual, industryRegistry: buildIndustryRegistry(exampleIndustries(actual.industryRegistry.list)) };
});

const KNOWN = ["workshop", "kiosk", "pocA", "system"] as const;

function parsed(value: string | undefined): string[] {
    return [...parseEnabledIndustries(value, KNOWN)].sort();
}

describe("parseEnabledIndustries", () => {
    it.each([
        [undefined, ["kiosk", "pocA", "system", "workshop"]],
        ["", ["kiosk", "pocA", "system", "workshop"]],
        ["workshop", ["system", "workshop"]],
        [" workshop , kiosk ,", ["kiosk", "system", "workshop"]],
        ["system", ["system"]],
    ])("%j → %j", (value, expected) => {
        expect(parsed(value)).toEqual(expected);
    });

    it("throws on an unknown key, naming it and the known keys", () => {
        expect(() => parseEnabledIndustries("workshop,acme", KNOWN)).toThrow(
            'ENABLED_INDUSTRIES: unknown industry "acme" (known: workshop, kiosk, pocA, system)',
        );
    });

    it("is case-sensitive: a near-miss key is unknown", () => {
        expect(() => parseEnabledIndustries("Workshop", KNOWN)).toThrow(/unknown industry "Workshop"/);
    });
});

describe("isIndustryEnabled / listActiveIndustries (registry)", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("enables every registry industry when unset", () => {
        vi.stubEnv("ENABLED_INDUSTRIES", undefined);
        expect(listActiveIndustries().map((entry) => entry.key)).toEqual(["system", "workshop", "kiosk"]);
    });

    it("reads the env on every call (no memo)", () => {
        vi.stubEnv("ENABLED_INDUSTRIES", "workshop");
        expect(isIndustryEnabled("kiosk")).toBe(false);
        expect(isIndustryEnabled("system")).toBe(true);
        vi.stubEnv("ENABLED_INDUSTRIES", "kiosk");
        expect(isIndustryEnabled("kiosk")).toBe(true);
        expect(listActiveIndustries().map((entry) => entry.key)).toEqual(["system", "kiosk"]);
    });

    it("fails closed on an unknown key instead of enabling everything", () => {
        vi.stubEnv("ENABLED_INDUSTRIES", "workshop,acme");
        expect(() => listActiveIndustries()).toThrow(/unknown industry "acme"/);
    });
});

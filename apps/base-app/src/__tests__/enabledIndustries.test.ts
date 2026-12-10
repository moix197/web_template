import { afterEach, describe, expect, it, vi } from "vitest";
import { isIndustryEnabled, parseEnabledIndustries } from "@/industries/enabledIndustries";
import { listActiveIndustries } from "@/industries/activeIndustries";

// ENABLED_INDUSTRIES parse matrix (poc-workspaces C01 Invariant): `system` is
// always enabled and unknown keys never pass silently.

const KNOWN = ["weddings", "gyms", "pocA", "system"] as const;

function parsed(value: string | undefined): string[] {
    return [...parseEnabledIndustries(value, KNOWN)].sort();
}

describe("parseEnabledIndustries", () => {
    it.each([
        [undefined, ["gyms", "pocA", "system", "weddings"]],
        ["", ["gyms", "pocA", "system", "weddings"]],
        ["weddings", ["system", "weddings"]],
        [" weddings , gyms ,", ["gyms", "system", "weddings"]],
        ["system", ["system"]],
    ])("%j → %j", (value, expected) => {
        expect(parsed(value)).toEqual(expected);
    });

    it("throws on an unknown key, naming it and the known keys", () => {
        expect(() => parseEnabledIndustries("weddings,acme", KNOWN)).toThrow(
            'ENABLED_INDUSTRIES: unknown industry "acme" (known: weddings, gyms, pocA, system)',
        );
    });

    it("is case-sensitive: a near-miss key is unknown", () => {
        expect(() => parseEnabledIndustries("Weddings", KNOWN)).toThrow(/unknown industry "Weddings"/);
    });
});

describe("isIndustryEnabled / listActiveIndustries (real registry)", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("enables every registry industry when unset", () => {
        vi.stubEnv("ENABLED_INDUSTRIES", undefined);
        expect(listActiveIndustries().map((entry) => entry.key)).toEqual(["weddings", "gyms", "system"]);
    });

    it("reads the env on every call (no memo)", () => {
        vi.stubEnv("ENABLED_INDUSTRIES", "weddings");
        expect(isIndustryEnabled("gyms")).toBe(false);
        expect(isIndustryEnabled("system")).toBe(true);
        vi.stubEnv("ENABLED_INDUSTRIES", "gyms");
        expect(isIndustryEnabled("gyms")).toBe(true);
        expect(listActiveIndustries().map((entry) => entry.key)).toEqual(["gyms", "system"]);
    });

    it("fails closed on an unknown key instead of enabling everything", () => {
        vi.stubEnv("ENABLED_INDUSTRIES", "weddings,acme");
        expect(() => listActiveIndustries()).toThrow(/unknown industry "acme"/);
    });
});

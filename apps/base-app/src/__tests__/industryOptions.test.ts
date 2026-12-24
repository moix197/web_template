import { afterEach, describe, expect, it, vi } from "vitest";

// poc-workspaces C02: the public "New workspace" select leaves out internal,
// system and legacy industries; the operator select keeps internal ones. Both
// follow ENABLED_INDUSTRIES.

vi.mock("@/industries/registry", () => {
    // Hand-built (not buildIndustryRegistry): `pocA` and a stray legacy entry
    // would be rejected by the builder, and the filter must hold regardless.
    const entry = (key: string, visibility: "public" | "internal") => ({
        key,
        label: { en: key.toUpperCase(), es: key },
        visibility,
        roles: "standard",
        categories: {},
    });
    const list = [
        entry("workshop", "public"),
        entry("kiosk", "public"),
        entry("pocA", "internal"),
        entry("lovebooks", "public"),
        entry("system", "internal"),
    ];
    return {
        industryRegistry: {
            list,
            keys: list.map((item) => item.key),
            byKey: Object.fromEntries(list.map((item) => [item.key, item])),
            categoriesByIndustry: {},
            homeByIndustry: {},
        },
        LEGACY_INDUSTRY_KEYS: ["lovebooks", "custom"],
    };
});

import { operatorIndustryOptions, publicIndustryOptions } from "@/industries/industryOptions";

const values = (options: ReadonlyArray<{ value: string }>) => options.map((option) => option.value);

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("publicIndustryOptions", () => {
    it("lists enabled public industries only, in registry order", () => {
        expect(values(publicIndustryOptions())).toEqual(["workshop", "kiosk"]);
    });

    it("carries the registry label as the option name", () => {
        expect(publicIndustryOptions()[0]).toEqual({ value: "workshop", name: { en: "WORKSHOP", es: "workshop" } });
    });

    it("follows ENABLED_INDUSTRIES", () => {
        vi.stubEnv("ENABLED_INDUSTRIES", "workshop,pocA");
        expect(values(publicIndustryOptions())).toEqual(["workshop"]);
    });
});

describe("operatorIndustryOptions", () => {
    it("adds internal industries, never system or legacy, each with its visibility", () => {
        expect(operatorIndustryOptions().map(({ value, visibility }) => ({ value, visibility }))).toEqual([
            { value: "workshop", visibility: "public" },
            { value: "kiosk", visibility: "public" },
            { value: "pocA", visibility: "internal" },
        ]);
    });

    it("follows ENABLED_INDUSTRIES", () => {
        vi.stubEnv("ENABLED_INDUSTRIES", "workshop,pocA");
        expect(values(operatorIndustryOptions())).toEqual(["workshop", "pocA"]);
    });

    it("throws on an unknown ENABLED_INDUSTRIES key (startup misconfig never widens the list)", () => {
        vi.stubEnv("ENABLED_INDUSTRIES", "acme");
        expect(() => operatorIndustryOptions()).toThrow(/unknown industry "acme"/);
    });
});

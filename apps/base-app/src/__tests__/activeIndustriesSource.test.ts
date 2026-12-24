import { describe, it, expect, vi } from "vitest";
import type { IndustryFeature } from "@/industries/_core/features";

// The config keys (`industries/featureKeys.ts`) and the server gate
// (`lib/industryFeatures.ts`) read the deployment's industries from one
// source, `listActiveIndustries()`. Narrowing it (as `poc-workspaces` will)
// must narrow both; neither may read `industryRegistry.list` directly.
// Registry: workshop + kiosk (all features) + poc_a (billing, gmail off) + system.
// Active: poc_a + system only.

const m = vi.hoisted(() => ({ active: [] as string[] }));

vi.mock("@/industries/registry", async () => {
    const { buildIndustryRegistry, defineIndustry } = await import("@/industries/_core/defineIndustry");
    const make = (key: string, features?: Partial<Record<IndustryFeature, boolean>>) =>
        defineIndustry({ key, label: { en: key, es: key }, visibility: "public", roles: "standard", categories: {}, features });
    const industryRegistry = buildIndustryRegistry([
        make("workshop"),
        make("kiosk"),
        make("poc_a", { billing: false, gmail: false }),
        make("system"),
    ]);
    return { LEGACY_INDUSTRY_KEYS: ["lovebooks", "custom"], industryRegistry };
});

vi.mock("@/industries/activeIndustries", async () => {
    const { industryRegistry } = await import("@/industries/registry");
    return {
        SYSTEM_INDUSTRY_KEY: "system",
        listActiveIndustries: () => industryRegistry.list.filter((entry) => m.active.includes(entry.key)),
    };
});

import { industriesWithFeature, industriesWithoutFeature } from "@/industries/featureKeys";
import { deploymentHasFeature, getIndustryFeatures, listActiveIndustries } from "@/lib/industryFeatures";

describe("listActiveIndustries is the single source of the deployment's industries", () => {
    it("lib re-exports the shared function", () => {
        m.active = ["poc_a", "system"];
        expect(listActiveIndustries().map((entry) => entry.key)).toEqual(["poc_a", "system"]);
    });

    it("narrows the config keys: inactive industries are in neither list, system follows the active ones", () => {
        m.active = ["poc_a", "system"];
        expect(industriesWithFeature("billing")).toEqual([]);
        expect(industriesWithoutFeature("billing")).toEqual(["poc_a", "system"]);
        expect(industriesWithFeature("files")).toEqual(["poc_a", "system"]);
    });

    it("narrows the server gate the same way", () => {
        m.active = ["poc_a", "system"];
        expect(deploymentHasFeature("billing")).toBe(false);
        expect(deploymentHasFeature("gmail")).toBe(false);
        expect(deploymentHasFeature("files")).toBe(true);
        expect(getIndustryFeatures("system").has("billing")).toBe(false);
    });

    it("agrees between config keys and server gate for every feature when all are active", () => {
        m.active = ["workshop", "kiosk", "poc_a", "system"];
        for (const feature of ["billing", "payments", "aiEmail", "gmail", "files", "realtime"] as const) {
            expect(industriesWithFeature(feature).includes("system")).toBe(deploymentHasFeature(feature));
        }
        expect(industriesWithFeature("billing")).toEqual(["workshop", "kiosk", "system"]);
        expect(industriesWithoutFeature("billing")).toEqual(["poc_a"]);
    });
});

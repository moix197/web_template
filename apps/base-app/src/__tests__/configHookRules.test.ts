/**
 * Every `modifiedValues` entry of every config (typed or not) uses a rule the
 * hook engine implements and only the keys it reads. An unknown rule (e.g.
 * "static") or a misplaced key (e.g. `days` next to `rule` instead of in
 * `params`) is silently ignored by the engine at runtime.
 */
import { describe, it, expect } from "vitest";
import type { ModifiedValueRule } from "@moix197/helpers";
import { basicConfigs, getConfigByCategory } from "@/data/config/configs";

const ENGINE_RULES = [
    "slug",
    "dateToYearMonthString",
    "appendText",
    "futureDate",
    "now",
    "tokenHash",
    "userId",
    "systemTenantId",
    "systemDefaultPlanId",
] as const satisfies readonly ModifiedValueRule[];
const ENTRY_KEYS = new Set(["name", "rule", "valueToUse", "fallbackValueToUse", "params"]);

/** `[path, entry]` of every object inside a `modifiedValues` array, anywhere in `value`. */
function collectModifiedValues(value: unknown, path = ""): Array<[string, Record<string, unknown>]> {
    if (!value || typeof value !== "object") return [];
    return Object.entries(value).flatMap(([key, entry]) => {
        const here = `${path}.${key}`;
        if (key === "modifiedValues" && Array.isArray(entry)) {
            return entry.map((item, index): [string, Record<string, unknown>] => [`${here}[${index}]`, { ...item }]);
        }
        return collectModifiedValues(entry, here);
    });
}

const registries = {
    common: basicConfigs,
    weddings: getConfigByCategory("weddings"),
    system: getConfigByCategory("system"),
};
const entries = Object.entries(registries).flatMap(([name, registry]) => collectModifiedValues(registry, name));
const knownRules: ReadonlySet<string> = new Set(ENGINE_RULES);

describe("config modifiedValues entries", () => {
    it("finds entries to check", () => {
        expect(entries.length).toBeGreaterThan(0);
    });

    it("use only rules the engine implements", () => {
        const unknown = entries.filter(([, entry]) => !knownRules.has(String(entry.rule))).map(([path]) => path);
        expect(unknown).toEqual([]);
    });

    it("use only keys the engine reads", () => {
        const extra = entries.flatMap(([path, entry]) =>
            Object.keys(entry)
                .filter((key) => !ENTRY_KEYS.has(key))
                .map((key) => `${path}.${key}`),
        );
        expect(extra).toEqual([]);
    });
});

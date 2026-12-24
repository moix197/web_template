/**
 * A hook's values are written as plain fields (`$set`), so a Mongo operator among
 * them (`$push`, `$inc`) is refused by the database and the whole save fails.
 */
import { expect, it, vi } from "vitest";

vi.unmock("@moix197/product");

import { getConfigByCategory } from "@/data/config/configs";
import { industryRegistry } from "@/industries/registry";

const VALUE_KEYS = ["staticValues", "insertedItemValues", "arrayEntryValues", "userValues"];

/** Paths of keys that start with `$` inside the values a hook writes. */
function operatorPaths(value: unknown, path = "", inValues = false, seen = new Set<unknown>()): string[] {
    if (typeof value !== "object" || value === null || seen.has(value)) return [];
    seen.add(value);
    return Object.entries(value).flatMap(([key, child]) => {
        const at = `${path}.${key}`;
        const found = inValues && key.startsWith("$") ? [at] : [];
        return [...found, ...operatorPaths(child, at, inValues || VALUE_KEYS.includes(key), seen)];
    });
}

it.each([null, ...industryRegistry.keys])("no hook of %s writes a database operator", (industry) => {
    const configs = getConfigByCategory(industry);
    expect(Object.keys(configs).length).toBeGreaterThan(5);
    expect(operatorPaths(configs)).toEqual([]);
});

it("finds one where there is one", () => {
    expect(operatorPaths({ afterNew: [{ staticValues: { $push: { versions: 1 } } }] })).toEqual([".afterNew.0.staticValues.$push"]);
});

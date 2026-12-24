/**
 * What hooks write and link to.
 *
 * A hook's values are written as plain fields (`$set`), so a Mongo operator among
 * them (`$push`, `$inc`) is refused by the database and the whole save fails.
 */
import { expect, it, vi } from "vitest";

vi.unmock("@moix197/product");

import { getConfigByCategory } from "@/data/config/configs";
import { industryRegistry } from "@/industries/registry";
import { readProperty } from "@moix197/helpers/src/propertyAccess";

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

/** Every `/dashboard/{tenantSlug}/<page>/` address and `linkTo.category` in a config, with what surrounds it. */
function linkedPages(value: unknown, seen = new Set<unknown>()): string[] {
    if (typeof value === "string") return [...value.matchAll(/href="([^"]*)\/dashboard\/([^"/]*)\/([^"/]*)/g)].map(([, site, slug, page]) => `${site} ${slug} ${page}`);
    if (typeof value !== "object" || value === null || seen.has(value)) return [];
    seen.add(value);
    const linkTo = readProperty(readProperty(value, "linkTo"), "category");
    return [...(typeof linkTo === "string" ? [`{BASE_URL} {tenantSlug} ${linkTo}`] : []), ...Object.values(value).flatMap((child) => linkedPages(child, seen))];
}

// Regression: task emails and notifications opened a page named after the config, not the category.
it("every link in the wedding emails and notifications opens a page that exists", () => {
    const configs = getConfigByCategory("weddings");
    const links = linkedPages(configs);
    expect(links.length).toBeGreaterThan(5);
    for (const link of links) {
        const [site, slug, page = ""] = link.split(" ");
        expect([site, slug], link).toEqual(["{BASE_URL}", "{tenantSlug}"]);
        // `{scope}` is the stored category of the parent.
        if (!page.startsWith("{")) expect(Object.keys(configs), link).toContain(page);
    }
});

it("finds one where there is one", () => {
    expect(operatorPaths({ afterNew: [{ staticValues: { $push: { versions: 1 } } }] })).toEqual([".afterNew.0.staticValues.$push"]);
});

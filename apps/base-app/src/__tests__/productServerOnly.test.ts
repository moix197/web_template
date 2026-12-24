import { describe, expect, it } from "vitest";
import { APP, importsOf, isClientFile, listSources, reach } from "./helpers/importGraph";

// `packages/product/server.ts` holds server-only settings. This follows every import
// from each file that runs in the browser and proves none of them gets there.

const SERVER_SETTINGS = "packages/product/server.ts";
/** Imported by browser code and by scripts, so checked even if no client file reached them. */
const ALWAYS_SHARED = [
    "packages/product/index.ts",
    `${APP}/industries/registry.ts`,
    `${APP}/data/config/configs.ts`,
    `${APP}/lib/industryFeatures.ts`,
];

describe("server-only product settings", () => {
    const clientFiles = [APP, "packages"].flatMap(listSources).filter(isClientFile);
    const { cameFrom, unresolved } = reach([...clientFiles, ...ALWAYS_SHARED]);

    it("follows every import of browser code", () => {
        expect(clientFiles.length).toBeGreaterThan(100);
        expect(unresolved).toEqual([]);
        // Known browser imports, so a resolver that finds nothing cannot pass
        expect([...cameFrom.keys()]).toEqual(expect.arrayContaining([
            "packages/web_auth/index.ts",
            "packages/helpers/index.ts",
            "packages/product/brand.ts",
        ]));
    });

    it("cannot be reached from the browser", () => {
        expect(cameFrom.has(SERVER_SETTINGS)).toBe(false);
    });

    it("notices an import of the server settings, in every form", () => {
        const file = `${APP}/lib/x.tsx`;
        for (const source of [
            `import { serverSettings } from "@moix197/product/server";`,
            `const x = await import("@moix197/product/server");`,
        ]) expect(importsOf(file, source).files).toEqual([SERVER_SETTINGS]);
        expect(importsOf("packages/product/index.ts", `export * from "./server";`).files).toEqual([SERVER_SETTINGS]);
        for (const clause of ["X", "{ X }", "{\n    X,\n}", "* as X"]) expect(importsOf(file, `import type ${clause} from "@moix197/product/server";`).files).toEqual([]);
        // No semicolons: the type must not hide the line after it
        expect(importsOf(file, `export type X = { a: number }\nexport { serverSettings } from "@moix197/product/server"`).files).toEqual([SERVER_SETTINGS]);
    });
});

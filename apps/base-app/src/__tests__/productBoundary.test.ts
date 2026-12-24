import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

// The app-owned ("product") folders and core meet only at public entry points:
// core reads `@moix197/product` and its theme, and product code imports core
// packages by their entry points. README "Product folder".

const REPO = path.resolve(__dirname, "../../../..");
const PRODUCT_FOLDERS = ["packages/product/", "apps/base-app/src/app/(product)/", "apps/base-app/src/app/api/product/"];
const CORE_MAY_IMPORT = ["@moix197/product", "@moix197/product/server", "@moix197/product/headers", "@moix197/product/theme.css"];
/** App modules (not in a package) that product pages and routes may use. */
const PUBLIC_APP_MODULES = ["@/lib/customApiHandler", "@/lib/siteUrl", "@/lib/workspaceItems"];

const SKIPPED_FOLDERS = new Set(["node_modules", ".next", "dist", ".turbo", "coverage", ".output"]);
const SOURCE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|css)$/;
/** What may stand before the quoted path: static, dynamic and mocked imports, and Tailwind's CSS directives. */
const SPECIFIER =
    /(?:\b(?:from|import|require|require\.resolve|mock|doMock|importActual)|@(?:import|config|reference|source|plugin)(?:\s+not)?)\s*(?:<[^>]*>\s*)?(?:url)?\(?\s*(?:\/\*.*?\*\/\s*)?["'`]([^"'`]+)["'`]/g;

/** Tests of what this app put in the folder look inside it. */
const PRODUCT_TESTS = /^apps\/(base-app\/src\/__tests__\/(integration\/)?|e2e\/tests\/)product\//;

const isProduct = (file: string) => PRODUCT_FOLDERS.some((folder) => file.startsWith(folder));

/** Repo path of a relative or `@/` import; `null` for a package. */
function localTarget(file: string, specifier: string): string | null {
    if (specifier.startsWith("@/")) return path.posix.join("apps/base-app/src", specifier.slice(2));
    return specifier.startsWith(".") ? path.posix.join(path.posix.dirname(file), specifier) : null;
}

/** Entry points of each core package: its `exports`, or the source files at its root when it declares none. */
function readPublicEntries(): Set<string> {
    const packagesDir = path.join(REPO, "packages");
    const entries = readdirSync(packagesDir)
        .filter((name) => name !== "product" && existsSync(path.join(packagesDir, name, "package.json")))
        .flatMap((name) => {
            const dir = path.join(packagesDir, name);
            const manifest = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as { name: string; exports?: object };
            const subpaths = manifest.exports
                ? Object.keys(manifest.exports)
                : [".", ...readdirSync(dir).filter((entry) => /^\w+\.ts$/.test(entry)).map((entry) => `./${path.parse(entry).name}`)];
            return subpaths.map((subpath) => path.posix.join(manifest.name, subpath));
        });
    return new Set(entries);
}

const publicEntries = readPublicEntries();

function isAllowed(file: string, specifier: string): boolean {
    const target = localTarget(file, specifier);
    if (!isProduct(file)) {
        if (PRODUCT_TESTS.test(file)) return true;
        if (target) return !isProduct(`${target}/`);
        // Core packages get product values from the app: importing them would close a package cycle.
        return !/^@moix197\/product(\/|$)/.test(specifier) || (file.startsWith("apps/") && CORE_MAY_IMPORT.includes(specifier));
    }
    if (target) return isProduct(`${target}/`) || PUBLIC_APP_MODULES.includes(specifier);
    if (!specifier.startsWith("@moix197/")) return true;
    return /^@moix197\/product(\/|$)/.test(specifier) || publicEntries.has(specifier);
}

function violations(file: string, source: string): string[] {
    return [...source.matchAll(SPECIFIER)].map((match) => match[1]!).filter((specifier) => !isAllowed(file, specifier));
}

function listSources(dir: string): string[] {
    return readdirSync(path.join(REPO, dir), { withFileTypes: true }).flatMap((entry) => {
        const file = `${dir}/${entry.name}`;
        if (entry.isDirectory()) return SKIPPED_FOLDERS.has(entry.name) ? [] : listSources(file);
        return SOURCE_FILE.test(entry.name) ? [file] : [];
    });
}

describe("product folder boundary", () => {
    const CORE_FILE = "apps/base-app/src/lib/x.ts";
    const PAGE = "apps/base-app/src/app/(product)/pricing/page.tsx";

    it.each([
        [CORE_FILE, `import { heroData } from "@moix197/product/landing";`],
        [CORE_FILE, `const x = await import("../../../../packages/product/brand");`],
        [CORE_FILE, `export * from "@/app/(product)/layout";`],
        [CORE_FILE, `import { brand } from "@/../../../packages/product/brand";`],
        [CORE_FILE, `const x = await vi.importActual<Landing>("@moix197/product/landing");`],
        [CORE_FILE, `const x = await import(/* lazy */ "@moix197/product/landing");`],
        ["packages/mailer/src/x.ts", `import { brand } from "../../product";`],
        ["packages/mailer/src/x.ts", `import { brand } from "@moix197/product";`],
        ["apps/base-app/src/app/globals.css", `@import url("../../../../packages/product/theme.css");`],
        ["apps/base-app/src/app/globals.css", `@import "../../../../packages/product/theme.css";`],
        [PAGE, `import { basicModels } from "@/data/models/models";`],
        [PAGE, `import { escapeHtml } from "@moix197/helpers/src/escapeHtml";`],
        ["packages/product/brand.ts", `import { x } from "../helpers/src/utils";`],
    ])("%s may not contain %s", (file, source) => {
        expect(violations(file, source)).toHaveLength(1);
    });

    it.each([
        [CORE_FILE, `import { brand } from "@moix197/product";`],
        ["apps/base-app/src/app/globals.css", `@import "@moix197/product/theme.css";`],
        [PAGE, `import { getSiteUrl } from "@/lib/siteUrl";\nimport { Hero } from "../_landing/Hero";\nimport x from "@moix197/product/landing";`],
        [PAGE, `import { SolidButton } from "@moix197/base-ui";\nimport { serverT } from "@moix197/i18n/server";\nimport { x } from "@moix197/file_explorer/config";\nimport Link from "next/link";`],
    ])("%s may contain %s", (file, source) => {
        expect(violations(file, source)).toEqual([]);
    });

    it("no code outside the tests imports the example app", () => {
        const code = ["apps", "packages", "scripts"].flatMap(listSources).filter((file) => !/\/__tests__\/|\/vitest\.[\w.]+$/.test(file));
        expect(code.length).toBeGreaterThan(500);
        expect(code.filter((file) => /__tests__\/exampleApp/.test(readFileSync(path.join(REPO, file), "utf8")))).toEqual([]);
    });

    it("holds in every source file", () => {
        const files = ["apps", "packages", "scripts"].flatMap(listSources).filter((file) => !file.endsWith("/productBoundary.test.ts"));
        expect(files.filter(isProduct).length).toBeGreaterThan(10);
        const found = files.flatMap((file) => violations(file, readFileSync(path.join(REPO, file), "utf8")).map((specifier) => `${file} -> ${specifier}`));
        expect(found).toEqual([]);
    });
});

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

// `packages/product/server.ts` holds server-only settings. This follows every import
// from each file that runs in the browser and proves none of them gets there.

const REPO = path.resolve(__dirname, "../../../..");
const SERVER_SETTINGS = "packages/product/server.ts";
const APP = "apps/base-app/src";
/** Imported by browser code and by scripts, so checked even if no client file reached them. */
const ALWAYS_SHARED = [
    "packages/product/index.ts",
    `${APP}/industries/registry.ts`,
    `${APP}/data/config/configs.ts`,
    `${APP}/lib/industryFeatures.ts`,
];
const SKIPPED_FOLDERS = new Set(["node_modules", ".next", "dist", ".turbo", "coverage", "__tests__"]);
const EXTENSIONS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", "/index.ts", "/index.tsx", "/index.js", "/index.jsx"];
const TYPE_ONLY = /\b(?:import|export)\s+type\s+[^;"']*?\bfrom\s*["'][^"']+["']/g;
const IMPORT = /\b(?:from|import|require)\s*\(?\s*(?:\/\*.*?\*\/\s*)?["'`]([^"'`\n]+)["'`]/g;

const read = (file: string) => readFileSync(path.join(REPO, file), "utf8");
const isFile = (file: string) => existsSync(path.join(REPO, file)) && statSync(path.join(REPO, file)).isFile();

interface CorePackage {
    dir: string;
    exports: Record<string, string>;
}

const packagesByName = new Map<string, CorePackage>(
    readdirSync(path.join(REPO, "packages"))
        .filter((dir) => isFile(`packages/${dir}/package.json`))
        .map((dir) => {
            const manifest = JSON.parse(read(`packages/${dir}/package.json`)) as { name: string; exports?: Record<string, string> };
            return [manifest.name, { dir: `packages/${dir}`, exports: manifest.exports ?? {} }];
        }),
);

/** Repo path an import points at, before the extension; `null` for npm packages. */
function importTarget(file: string, specifier: string): string | null {
    if (specifier.startsWith(".")) return path.posix.join(path.posix.dirname(file), specifier);
    if (specifier.startsWith("@/")) return path.posix.join(APP, specifier.slice(2));
    const [, name = "", subpath = ""] = /^(@moix197\/[^/]+)(\/.*)?$/.exec(specifier) ?? [];
    const target = packagesByName.get(name);
    if (!target) return null;
    return path.posix.join(target.dir, target.exports[`.${subpath}`] ?? (subpath || "index"));
}

function importsOf(file: string, source = read(file)): { files: string[]; unresolved: string[] } {
    const files: string[] = [];
    const unresolved: string[] = [];
    for (const [, specifier = ""] of source.replace(TYPE_ONLY, "").matchAll(IMPORT)) {
        const target = importTarget(file, specifier);
        if (target === null) continue;
        const found = EXTENSIONS.map((extension) => target + extension).find(isFile);
        if (found) files.push(found);
        else unresolved.push(`${file} -> ${specifier}`);
    }
    return { files, unresolved };
}

/** Everything reachable from `entries`, with the file that first led to each. */
function reach(entries: string[]) {
    const cameFrom = new Map<string, string | null>(entries.map((entry) => [entry, null]));
    const unresolved: string[] = [];
    for (const file of cameFrom.keys()) {
        if (!/\.(tsx?|jsx?|mjs)$/.test(file)) continue;
        const imports = importsOf(file);
        unresolved.push(...imports.unresolved);
        for (const next of imports.files) if (!cameFrom.has(next)) cameFrom.set(next, file);
    }
    return { cameFrom, unresolved };
}

function listSources(dir: string): string[] {
    return readdirSync(path.join(REPO, dir), { withFileTypes: true }).flatMap((entry) => {
        const file = `${dir}/${entry.name}`;
        if (entry.isDirectory()) return SKIPPED_FOLDERS.has(entry.name) ? [] : listSources(file);
        return /\.(tsx?|jsx?)$/.test(entry.name) ? [file] : [];
    });
}

describe("server-only product settings", () => {
    const clientFiles = [APP, "packages"].flatMap(listSources).filter((file) => /^\s*["']use client["']/m.test(read(file)));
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
        expect(importsOf(file, `import type { X } from "@moix197/product/server";`).files).toEqual([]);
    });
});

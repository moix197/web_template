import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// `@moix197/validation` reaches client bundles (BasicForm, form inputs), so its
// runtime sources must never import server-only modules.

const PACKAGE_ROOT = fileURLToPath(new URL("../..", import.meta.url));

const SERVER_ONLY_IMPORTS: readonly RegExp[] = [
    /@moix197\/(server-helpers|db)/,
    /^mongoose(\/|$)/,
    /\/server(['"/]|$)/,
    /^node:/,
];

const IMPORT_SPECIFIER =
    /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']([^"']+)["']/g;

function listSourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return entry.name === "__tests__" ? [] : listSourceFiles(path);
        return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [path] : [];
    });
}

function importSpecifiers(file: string): string[] {
    const source = readFileSync(file, "utf8");
    return [...source.matchAll(IMPORT_SPECIFIER)].map((match) => match[1] ?? "");
}

describe("client-safe imports", () => {
    const files = [join(PACKAGE_ROOT, "index.ts"), ...listSourceFiles(join(PACKAGE_ROOT, "src"))];

    it("scans the barrel and the rule registry", () => {
        const scanned = files.map((file) => relative(PACKAGE_ROOT, file).replaceAll("\\", "/"));
        expect(scanned).toEqual(
            expect.arrayContaining(["index.ts", "src/rules/registry.ts", "src/utils/formSubmission.ts"]),
        );
    });

    it("imports no server-only module", () => {
        const violations = files.flatMap((file) =>
            importSpecifiers(file)
                .filter((specifier) => SERVER_ONLY_IMPORTS.some((pattern) => pattern.test(specifier)))
                .map((specifier) => `${relative(PACKAGE_ROOT, file)}: ${specifier}`),
        );
        expect(violations).toEqual([]);
    });

    it("flags each server-only pattern", () => {
        const flagged = [
            "@moix197/server-helpers",
            "@moix197/db/server",
            "mongoose",
            "@moix197/auth/server",
            "node:crypto",
        ].filter((specifier) => SERVER_ONLY_IMPORTS.some((pattern) => pattern.test(specifier)));
        expect(flagged).toHaveLength(5);
        expect(SERVER_ONLY_IMPORTS.some((pattern) => pattern.test("zod/mini"))).toBe(false);
    });
});

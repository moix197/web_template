import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// Routes gate writes on the read-only freeze through assertWorkspaceWritable
// (lib/workspaceWritable.ts), which exempts billing-off industries. A raw
// assertTenantActive in a route would freeze those workspaces again, so it is
// forbidden. Read from source: importing the routes pulls the models.

const API_DIR = path.resolve(__dirname, "../app/api");
const RAW_GUARD = /\bassertTenantActive\b/;
const WRAPPER_CALL = /\bassertWorkspaceWritable\s*\(/;

/** Files that must call the wrapper (the routes that guarded writes with assertTenantActive). */
const GUARDED_FILES = [
    "create/route.ts",
    "bulkCreate/route.ts",
    "update/updateItem.ts",
    "delete/route.ts",
    "upload/route.ts",
    "fileSystem/createFolder/route.ts",
    "fileSystem/delete/route.ts",
    "fileSystem/renameItem/route.ts",
    "pdf/extract-and-update/route.ts",
];

function listTsFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return listTsFiles(full);
        return entry.name.endsWith(".ts") ? [path.relative(API_DIR, full).replace(/\\/g, "/")] : [];
    });
}

/** Strips comments so a mention in prose is not an import or a call. */
function stripComments(code: string): string {
    return code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function usesRawGuard(code: string): boolean {
    return RAW_GUARD.test(stripComments(code));
}

const files = listTsFiles(API_DIR);
const read = (file: string) => readFileSync(path.join(API_DIR, file), "utf8");

describe("write guard inventory", () => {
    it("scans the API routes", () => {
        expect(files.length).toBeGreaterThan(GUARDED_FILES.length);
        for (const file of GUARDED_FILES) expect(files).toContain(file);
    });

    it("no API file imports or calls assertTenantActive", () => {
        expect(files.filter((file) => usesRawGuard(read(file)))).toEqual([]);
    });

    it("every guarded route calls assertWorkspaceWritable", () => {
        expect(GUARDED_FILES.filter((file) => !WRAPPER_CALL.test(stripComments(read(file))))).toEqual([]);
    });

    it("flags a raw call or import, but not a comment", () => {
        expect(usesRawGuard('import { assertTenantActive } from "@moix197/helpers";')).toBe(true);
        expect(usesRawGuard("    assertTenantActive(userTenant);")).toBe(true);
        expect(usesRawGuard("// assertTenantActive is wrapped\n/* assertTenantActive */")).toBe(false);
    });
});

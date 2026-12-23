import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

// `seed:demo` is an explicit operator command: no app code may import the
// scripts or an industry's demo seed, and nothing runs it implicitly (package
// lifecycle scripts, instrumentation, Docker, Vercel).

const APP_DIR = path.resolve(__dirname, "../..");
const REPO_DIR = path.resolve(APP_DIR, "../..");
const SRC_DIR = path.join(APP_DIR, "src");

const SOURCE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const IMPORT_SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)["'`]([^"'`]+)["'`]/gm;
const SEED_COMMAND = /seed:demo|seed-demo/;

/** Import specifiers that reach the seed scripts or a demo seed file. */
function forbiddenImports(source: string): string[] {
    return [...source.matchAll(IMPORT_SPECIFIER)]
        .map((match) => match[1]!)
        .filter((specifier) => /(^|\/)scripts(\/|$)/.test(specifier) || /(^|\/)seed\/demo(\.[a-z]+)?$/.test(specifier) || /seed-demo/.test(specifier));
}

function isExcluded(relPath: string): boolean {
    const posix = relPath.split(path.sep).join("/");
    return posix.startsWith("__tests__/") || /^industries\/[^/]+\/seed\//.test(posix);
}

function listSourceFiles(dir: string, root = dir): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (isExcluded(path.relative(root, full) + (entry.isDirectory() ? path.sep : ""))) return [];
        if (entry.isDirectory()) return listSourceFiles(full, root);
        return SOURCE_EXT.test(entry.name) ? [full] : [];
    });
}

function existing(files: readonly string[]): string[] {
    return files.filter((file) => fs.existsSync(file));
}

const LIFECYCLE_SCRIPTS = ["preinstall", "install", "postinstall", "prepare", "prebuild", "build", "postbuild", "prestart", "start", "predev", "dev", "vercel-build"];

function lifecycleScripts(packageJson: string): Record<string, string> {
    const scripts = (JSON.parse(fs.readFileSync(packageJson, "utf8")) as { scripts?: Record<string, string> }).scripts ?? {};
    return Object.fromEntries(Object.entries(scripts).filter(([name]) => LIFECYCLE_SCRIPTS.includes(name)));
}

describe("seed:demo is not reachable from app code", () => {
    it("the detector flags imports of the scripts and of a demo seed", () => {
        expect(forbiddenImports(`import { seedDemo } from "../../scripts/lib/seedDemo";`)).toHaveLength(1);
        expect(forbiddenImports(`import x from "@/../scripts/seed-demo";`)).toHaveLength(1);
        expect(forbiddenImports(`const s = await import("./acme/seed/demo");`)).toHaveLength(1);
        expect(forbiddenImports(`const s = require('../industries/acme/seed/demo.ts');`)).toHaveLength(1);
        expect(forbiddenImports(`import "./seed/demo";`)).toHaveLength(1);
        expect(forbiddenImports(`import { a } from "./demoSeed"; import b from "@/lib/scriptsHelper";`)).toEqual([]);
    });

    it("no file under src/ (outside __tests__ and industries/*/seed/) imports scripts/ or seed/demo", () => {
        const files = listSourceFiles(SRC_DIR);
        expect(files.length).toBeGreaterThan(100);
        const offenders = files.flatMap((file) =>
            forbiddenImports(fs.readFileSync(file, "utf8")).map((specifier) => `${path.relative(APP_DIR, file)} -> ${specifier}`),
        );
        expect(offenders).toEqual([]);
    });

    it("no lifecycle, instrumentation, Docker or Vercel file runs it", () => {
        const deployFiles = existing([
            path.join(SRC_DIR, "instrumentation.ts"),
            path.join(APP_DIR, "vercel.json"),
            path.join(REPO_DIR, "vercel.json"),
            ...fs.readdirSync(REPO_DIR).filter((name) => /^(Dockerfile|docker-compose).*/.test(name)).map((name) => path.join(REPO_DIR, name)),
        ]);
        expect(deployFiles.some((file) => file.endsWith("Dockerfile"))).toBe(true);
        const offenders = deployFiles.filter((file) => SEED_COMMAND.test(fs.readFileSync(file, "utf8")));
        expect(offenders).toEqual([]);

        for (const packageJson of [path.join(REPO_DIR, "package.json"), path.join(APP_DIR, "package.json")]) {
            const runsSeed = Object.entries(lifecycleScripts(packageJson)).filter(([, command]) => SEED_COMMAND.test(command));
            expect(runsSeed, packageJson).toEqual([]);
        }
    });
});

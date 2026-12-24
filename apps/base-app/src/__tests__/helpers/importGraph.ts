/** Follows the imports of the repository's own source files. */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const REPO = path.resolve(__dirname, "../../../../..");
export const APP = "apps/base-app/src";
const SKIPPED_FOLDERS = new Set(["node_modules", ".next", "dist", ".turbo", "coverage", "__tests__"]);
const EXTENSIONS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", "/index.ts", "/index.tsx", "/index.js", "/index.jsx"];
/** Only a whole `import type` / `export type … from`: never past a type declaration into the next import. */
const TYPE_ONLY = /\b(?:import|export)\s+type\s+(?:\*(?:\s+as\s+[\w$]+)?|\{[^}]*\}|[\w$]+)\s*from\s*["'][^"']+["']/g;
const IMPORT = /\b(?:from|import|require)\s*\(?\s*(?:\/\*.*?\*\/\s*)?["'`]([^"'`\n]+)["'`]/g;

export const read = (file: string) => readFileSync(path.join(REPO, file), "utf8");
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

export function importsOf(file: string, source = read(file)): { files: string[]; unresolved: string[] } {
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

const importsByFile = new Map<string, ReturnType<typeof importsOf>>();

function cachedImports(file: string) {
    const known = importsByFile.get(file) ?? importsOf(file);
    importsByFile.set(file, known);
    return known;
}

/** Everything reachable from `entries`, with the file that first led to each. */
export function reach(entries: string[]) {
    const cameFrom = new Map<string, string | null>(entries.map((entry) => [entry, null]));
    const unresolved: string[] = [];
    for (const file of cameFrom.keys()) {
        if (!/\.(tsx?|jsx?|mjs)$/.test(file)) continue;
        const imports = cachedImports(file);
        unresolved.push(...imports.unresolved);
        for (const next of imports.files) if (!cameFrom.has(next)) cameFrom.set(next, file);
    }
    return { cameFrom, unresolved };
}

export function listSources(dir: string): string[] {
    return readdirSync(path.join(REPO, dir), { withFileTypes: true }).flatMap((entry) => {
        const file = `${dir}/${entry.name}`;
        if (entry.isDirectory()) return SKIPPED_FOLDERS.has(entry.name) ? [] : listSources(file);
        return /\.(tsx?|jsx?)$/.test(entry.name) ? [file] : [];
    });
}

const clientFiles = new Map<string, boolean>();

export function isClientFile(file: string): boolean {
    const known = clientFiles.get(file) ?? /^\s*["']use client["']/m.test(read(file));
    clientFiles.set(file, known);
    return known;
}

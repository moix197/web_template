/**
 * `new:industry` core: validates the key, plans every write, refuses before
 * touching anything when a target exists, then writes the industry folder,
 * registers it at the `registry.ts` markers and refreshes the RBAC snapshot.
 * A failure after the first write removes exactly what this run created and
 * restores `registry.ts` from memory.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { LEGACY_INDUSTRY_KEYS } from "../../src/industries/_core/defineIndustry";
import { buildIndustryFiles } from "./industryTemplates";

export const INDUSTRY_KEY_RULE = /^[a-z][a-z0-9]{2,19}$/;
const RESERVED_KEYS: readonly string[] = ["common", "system", ...LEGACY_INDUSTRY_KEYS];
const MAX_LABEL_LENGTH = 60;

/** Snapshot tests that enumerate industries (paths relative to `apps/base-app`); only these are ever run with `-u`. */
export const SNAPSHOT_TESTS = ["src/__tests__/product/rbacReadMatrix.test.ts"] as const;

const MARKERS = {
    importsStart: "// @industry-imports:start",
    importsEnd: "// @industry-imports:end",
    listStart: "// @industry-list:start",
    listEnd: "// @industry-list:end",
} as const;

export interface SpawnResult {
    readonly status: number | null;
    readonly stdout: string;
}

export interface ScaffoldDeps {
    writeFile(file: string, content: string): void;
    writeRegistry(file: string, content: string): void;
    removeDir(dir: string): void;
    spawn(command: string, args: readonly string[], cwd: string): SpawnResult;
}

export interface ScaffoldOptions {
    readonly key: string;
    readonly label: string;
    readonly industriesDir: string;
    readonly registryFile: string;
    readonly updateSnapshots: boolean;
    /** `apps/base-app`: cwd of the snapshot step. */
    readonly appDir: string;
    readonly deps?: Partial<ScaffoldDeps>;
}

export interface ScaffoldResult {
    readonly createdFiles: readonly string[];
    readonly registryFile: string;
    readonly snapshot: { readonly ran: boolean; readonly diffStat: string };
}

/** The snapshot step failed after the industry was created; `command` reruns it. */
export class SnapshotStepError extends Error {
    constructor(
        readonly command: string,
        reason: string,
    ) {
        super(`Snapshot update failed (${reason}). The industry was created; rerun: ${command}`);
        this.name = "SnapshotStepError";
    }
}

const defaultDeps: ScaffoldDeps = {
    writeFile(file, content) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, content, { flag: "wx" });
    },
    writeRegistry(file, content) {
        fs.writeFileSync(file, content);
    },
    removeDir(dir) {
        fs.rmSync(dir, { recursive: true, force: true });
    },
    spawn(command, args, cwd) {
        const result = spawnSync(command, [...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
        return { status: result.status, stdout: result.stdout ?? "" };
    },
};

export function registeredIndustryKeys(registrySource: string): string[] {
    return [...registrySource.matchAll(/from\s+"\.\/([A-Za-z0-9_]+)\/industry"/g)].flatMap((match) => match[1] ?? []);
}

export function validateIndustryKey(key: string, registeredKeys: readonly string[]): void {
    if (!INDUSTRY_KEY_RULE.test(key)) {
        throw new Error(`Invalid key "${key}": use ${INDUSTRY_KEY_RULE} (3-20 chars, lowercase letters and digits, starts with a letter).`);
    }
    if (RESERVED_KEYS.includes(key)) throw new Error(`Key "${key}" is reserved.`);
    if (registeredKeys.includes(key)) throw new Error(`Key "${key}" is already registered.`);
}

export function validateLabel(label: string): void {
    const trimmed = label.trim();
    if (!trimmed || trimmed.length > MAX_LABEL_LENGTH || /[\u0000-\u001f]/.test(label)) {
        throw new Error(`--label must be 1-${MAX_LABEL_LENGTH} characters without control characters.`);
    }
}

function lineEnding(line: string): string {
    return /\r?\n$/.exec(line)?.[0] ?? "\n";
}

function findMarkerLine(lines: readonly string[], marker: string): number {
    const hits = lines.flatMap((line, index) => (line.trim() === marker ? [index] : []));
    const [hit] = hits;
    if (hit === undefined || hits.length !== 1) throw new Error(`registry.ts must contain exactly one "${marker}" line (found ${hits.length}); refusing to guess.`);
    return hit;
}

function insertBefore(lines: string[], endMarker: string, startMarker: string, text: string): void {
    const start = findMarkerLine(lines, startMarker);
    const end = findMarkerLine(lines, endMarker);
    if (start > end) throw new Error(`registry.ts markers "${startMarker}" and "${endMarker}" are out of order.`);
    const endLine = lines[end] ?? "";
    const indent = /^\s*/.exec(endLine)?.[0] ?? "";
    lines.splice(end, 0, `${indent}${text}${lineEnding(endLine)}`);
}

/** Adds the import and the list element at the markers; throws when a marker is missing or ambiguous. */
export function registerInRegistrySource(source: string, key: string): string {
    const lines = source.split(/(?<=\n)/);
    const name = `${key}Industry`;
    insertBefore(lines, MARKERS.listEnd, MARKERS.listStart, `${name},`);
    insertBefore(lines, MARKERS.importsEnd, MARKERS.importsStart, `import ${name} from "./${key}/industry";`);
    return lines.join("");
}

function assertNothingExists(industryRoot: string): void {
    if (fs.existsSync(industryRoot)) throw new Error(`${industryRoot} already exists; refusing to overwrite.`);
}

function writeAll(files: ReadonlyArray<{ file: string; content: string }>, deps: ScaffoldDeps): void {
    for (const { file, content } of files) deps.writeFile(file, content);
}

/** Runs vitest through node (no shell, so Windows needs no .cmd shim). */
function vitestCommand(testFile: string): { command: string; args: string[] } {
    const vitestBin = path.join(path.dirname(require.resolve("vitest/package.json")), "vitest.mjs");
    return { command: process.execPath, args: [vitestBin, "run", testFile, "-u"] };
}

function snapshotFileOf(testFile: string): string {
    const dir = path.posix.dirname(testFile);
    return `${dir}/__snapshots__/${path.posix.basename(testFile)}.snap`;
}

function updateRbacSnapshots(deps: ScaffoldDeps, appDir: string): string {
    for (const testFile of SNAPSHOT_TESTS) {
        const { command, args } = vitestCommand(testFile);
        const result = deps.spawn(command, args, appDir);
        if (result.status !== 0) {
            throw new SnapshotStepError(`npx vitest run ${testFile} -u`, `exit ${result.status}`);
        }
    }
    const diff = deps.spawn("git", ["diff", "--stat", "--", ...SNAPSHOT_TESTS.map(snapshotFileOf)], appDir);
    return diff.stdout.trim();
}

export function scaffoldIndustry(options: ScaffoldOptions): ScaffoldResult {
    const { key, label, industriesDir, registryFile, updateSnapshots, appDir } = options;
    const deps: ScaffoldDeps = { ...defaultDeps, ...options.deps };
    const originalRegistry = fs.readFileSync(registryFile, "utf8");

    validateIndustryKey(key, registeredIndustryKeys(originalRegistry));
    validateLabel(label);
    const industryRoot = path.join(industriesDir, key);
    assertNothingExists(industryRoot);
    const nextRegistry = registerInRegistrySource(originalRegistry, key);
    const files = buildIndustryFiles(key, label).map(({ relPath, content }) => ({ file: path.join(industryRoot, relPath), content }));

    try {
        writeAll(files, deps);
        deps.writeRegistry(registryFile, nextRegistry);
    } catch (error) {
        deps.removeDir(industryRoot);
        deps.writeRegistry(registryFile, originalRegistry);
        throw error;
    }

    const diffStat = updateSnapshots ? updateRbacSnapshots(deps, appDir) : "";
    return { createdFiles: files.map(({ file }) => file), registryFile, snapshot: { ran: updateSnapshots, diffStat } };
}

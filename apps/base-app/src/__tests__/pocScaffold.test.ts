import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
    SNAPSHOT_TESTS,
    registerInRegistrySource,
    registeredIndustryKeys,
    scaffoldIndustry,
    validateIndustryKey,
    validateLabel,
    SnapshotStepError,
    type ScaffoldDeps,
} from "../../scripts/lib/scaffoldIndustry";
import { buildIndustryFiles, industryTs } from "../../scripts/lib/industryTemplates";

// `new:industry` core: key rule, templates, refusals that write nothing,
// rollback on a failed write, and the targeted snapshot step. Everything runs
// in a temp copy of the real `registry.ts`; no process is spawned.

const REAL_REGISTRY = path.resolve(__dirname, "../industries/registry.ts");
const registrySource = fs.readFileSync(REAL_REGISTRY, "utf8");
const REAL_KEYS = registeredIndustryKeys(registrySource);
const REGISTERED = registeredIndustryKeys(registerInRegistrySource(registrySource, "bakery"));

interface Fixture {
    root: string;
    industriesDir: string;
    registryFile: string;
}

function makeFixture(registry = registrySource): Fixture {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "poc-scaffold-"));
    const industriesDir = path.join(root, "industries");
    fs.mkdirSync(path.join(industriesDir, "bakery"), { recursive: true });
    const registryFile = path.join(industriesDir, "registry.ts");
    fs.writeFileSync(registryFile, registry);
    return { root, industriesDir, registryFile };
}

/** Every file under `root` with its bytes, plus directories: byte-identical comparison. */
function treeOf(root: string): Record<string, string> {
    const tree: Record<string, string> = {};
    const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                tree[`${path.relative(root, full)}/`] = "";
                walk(full);
            } else tree[path.relative(root, full)] = fs.readFileSync(full, "utf8");
        }
    };
    walk(root);
    return tree;
}

function makeSpawn(status = 0) {
    return vi.fn<ScaffoldDeps["spawn"]>(() => ({ status, stdout: " snapshot | 12 ++\n" }));
}

function scaffold(fixture: Fixture, overrides: { key?: string; updateSnapshots?: boolean; deps?: Partial<ScaffoldDeps> } = {}) {
    return scaffoldIndustry({
        key: overrides.key ?? "acme",
        label: "Acme Dental",
        industriesDir: fixture.industriesDir,
        registryFile: fixture.registryFile,
        updateSnapshots: overrides.updateSnapshots ?? false,
        appDir: fixture.root,
        deps: overrides.deps,
    });
}

let fixture: Fixture;
beforeEach(() => {
    fixture = makeFixture();
});
afterEach(() => {
    fs.rmSync(fixture.root, { recursive: true, force: true });
});

describe("validateIndustryKey", () => {
    it.each([
        ["acme", true],
        ["acme-dental", false],
        ["Acme", false],
        ["ab", false],
        ["9lives", false],
        ["system", false],
        ["bakery", false],
        ["../x", false],
        ["common", false],
        ["lovebooks", false],
        ["a".repeat(21), false],
        ["a".repeat(20), true],
    ])("%s -> accepted: %s", (key, ok) => {
        const check = () => validateIndustryKey(key, REGISTERED);
        if (ok) expect(check).not.toThrow();
        else expect(check).toThrow();
    });

    it("reads the registered keys from the real registry", () => {
        expect(REAL_KEYS).toContain("system");
        expect(REGISTERED).toEqual(expect.arrayContaining([...REAL_KEYS, "bakery"]));
    });

    it("validates the label length and characters", () => {
        expect(() => validateLabel("Acme Dental")).not.toThrow();
        expect(() => validateLabel("   ")).toThrow(/--label/);
        expect(() => validateLabel("x".repeat(61))).toThrow(/--label/);
        expect(() => validateLabel("bad\nlabel")).toThrow(/--label/);
    });
});

describe("templates", () => {
    const files = buildIndustryFiles("acme", 'Acme "Dental"');
    const byPath = Object.fromEntries(files.map((file) => [file.relPath, file.content]));

    it("generates the industry folder layout and no roles file", () => {
        expect(files.map((file) => file.relPath).sort()).toEqual(
            ["config/acme_activities.ts", "config/acme_items.ts", "custom/README.md", "home.ts", "industry.ts", "seed/demo.ts"].sort(),
        );
        expect(files.some((file) => /roles/i.test(file.relPath))).toBe(false);
    });

    it("industry.ts declares a standard-roles, internal, feature-less POC entry", () => {
        const text = byPath["industry.ts"];
        expect(text).toContain("defineIndustry(");
        expect(text).toContain('roles: "standard"');
        expect(text).toContain('visibility: "internal"');
        expect(text).toContain('generatedModels: ["acme_items", "acme_activities"]');
        expect(text).toContain("billing: false, payments: false, aiEmail: false, gmail: false, files: false, realtime: false");
        expect(text).toContain('appName: "Acme \\"Dental\\""');
    });

    it("industry.ts imports nothing from seed/ or custom/", () => {
        const imports = [...industryTs("acme", "Acme").matchAll(/from "([^"]+)"/g)].map((match) => match[1]);
        expect(imports.length).toBeGreaterThan(0);
        expect(imports.filter((specifier) => /seed|custom/.test(specifier!))).toEqual([]);
    });

    it("category configs use the key as data.name and v1 field types only", () => {
        for (const rel of ["config/acme_items.ts", "config/acme_activities.ts"]) {
            const name = path.basename(rel, ".ts");
            expect(byPath[rel]).toContain(`name: "${name}"`);
            const types = [...byPath[rel]!.matchAll(/type: "([a-zA-Z]+)"/g)].map((match) => match[1]);
            expect(types.length).toBeGreaterThan(0);
            for (const type of types) expect(["text", "textarea", "number", "checkbox", "date", "select", "searchableSelect"]).toContain(type);
        }
        expect(byPath["config/acme_items.ts"]).toContain("LifecycleStatusValues");
    });

    it("the seed has 3 items and 2 activities with natural keys", () => {
        const seed = byPath["seed/demo.ts"]!;
        expect(seed.match(/category: "acme_items"/g)).toHaveLength(3);
        expect(seed.match(/category: "acme_activities"/g)).toHaveLength(2);
        expect(seed.match(/matchOn:/g)).toHaveLength(5);
        expect(seed).toContain('refs: { itemId: "first" }');
    });
});

describe("registerInRegistrySource", () => {
    it("inserts one import and one list element at the markers and keeps the line endings", () => {
        const next = registerInRegistrySource(registrySource, "acme");
        const lines = next.split(/\r?\n/).map((line) => line.trim());
        expect(lines.filter((line) => line === 'import acmeIndustry from "./acme/industry";')).toHaveLength(1);
        expect(lines.filter((line) => line === "acmeIndustry,")).toHaveLength(1);
        expect(lines.indexOf('import acmeIndustry from "./acme/industry";')).toBeLessThan(lines.indexOf("// @industry-imports:end"));
        expect(lines.indexOf("acmeIndustry,")).toBeLessThan(lines.indexOf("// @industry-list:end"));
        expect(next.includes("\r\n")).toBe(registrySource.includes("\r\n"));
        expect(registeredIndustryKeys(next)).toContain("acme");
    });
});

describe("scaffoldIndustry", () => {
    it("writes the 6 files, registers the key and leaves nothing else changed", () => {
        const before = treeOf(fixture.root);
        const result = scaffold(fixture);

        expect(result.createdFiles).toHaveLength(6);
        for (const file of result.createdFiles) expect(fs.existsSync(file)).toBe(true);
        const after = treeOf(fixture.root);
        expect(Object.keys(after).filter((entry) => !(entry in before) && !entry.endsWith("/"))).toHaveLength(6);
        expect(registeredIndustryKeys(fs.readFileSync(fixture.registryFile, "utf8"))).toContain("acme");
        expect(result.snapshot).toEqual({ ran: false, diffStat: "" });
    });

    it("refuses a second identical run and changes nothing", () => {
        scaffold(fixture);
        const before = treeOf(fixture.root);
        expect(() => scaffold(fixture)).toThrow(/already registered/);
        expect(treeOf(fixture.root)).toEqual(before);
    });

    const refusals: Array<[string, (f: Fixture) => void, RegExp, string?]> = [
        ["an existing folder", (f: Fixture) => fs.mkdirSync(path.join(f.industriesDir, "acme")), /already exists/],
        ["a registered key", (f: Fixture) => fs.appendFileSync(f.registryFile, '\nimport x from "./acme/industry";\n'), /already registered/],
        [
            "a missing marker",
            (f: Fixture) => fs.writeFileSync(f.registryFile, fs.readFileSync(f.registryFile, "utf8").replace("// @industry-list:end", "")),
            /@industry-list:end/,
        ],
        [
            "a duplicated marker",
            (f: Fixture) => fs.appendFileSync(f.registryFile, "\n// @industry-imports:start\n"),
            /@industry-imports:start/,
        ],
        ["an invalid key", () => undefined, /Invalid key/, "Acme"],
        ["a path-traversal key", () => undefined, /Invalid key/, "../x"],
    ];
    it.each(refusals)("refuses %s without writing", (_name, arrange, message, key = "acme") => {
        arrange(fixture);
        const before = treeOf(fixture.root);
        const spawn = makeSpawn();
        expect(() => scaffold(fixture, { key, updateSnapshots: true, deps: { spawn } })).toThrow(message);
        expect(treeOf(fixture.root)).toEqual(before);
        expect(spawn).not.toHaveBeenCalled();
    });

    it("rolls back the created files and the registry when a write fails after the first file", () => {
        const before = treeOf(fixture.root);
        let writes = 0;
        const writeFile: ScaffoldDeps["writeFile"] = (file, content) => {
            writes += 1;
            if (writes === 3) throw new Error("disk full");
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, content);
        };
        expect(() => scaffold(fixture, { deps: { writeFile } })).toThrow("disk full");
        expect(writes).toBe(3);
        expect(treeOf(fixture.root)).toEqual(before);
    });

    it("rolls back the files when the registry write fails", () => {
        const before = treeOf(fixture.root);
        const writeRegistry = vi.fn<ScaffoldDeps["writeRegistry"]>().mockImplementationOnce(() => {
            throw new Error("registry locked");
        });
        expect(() => scaffold(fixture, { deps: { writeRegistry } })).toThrow("registry locked");
        expect(treeOf(fixture.root)).toEqual(before);
    });
});

describe("snapshot step", () => {
    it("runs vitest -u for each SNAPSHOT_TESTS file only, then prints the git diff stat of the snapshots", () => {
        const spawn = makeSpawn();
        const result = scaffold(fixture, { updateSnapshots: true, deps: { spawn } });

        const vitestCalls = spawn.mock.calls.filter(([command]) => command !== "git");
        expect(vitestCalls).toHaveLength(SNAPSHOT_TESTS.length);
        for (const [index, [, args, cwd]] of vitestCalls.entries()) {
            expect(args.slice(-3)).toEqual(["run", SNAPSHOT_TESTS[index], "-u"]);
            expect(cwd).toBe(fixture.root);
        }
        const gitCall = spawn.mock.calls.find(([command]) => command === "git");
        expect(gitCall?.[1].slice(0, 3)).toEqual(["diff", "--stat", "--"]);
        expect(gitCall?.[1].slice(3).every((file) => file.endsWith(".snap"))).toBe(true);
        expect(result.snapshot).toEqual({ ran: true, diffStat: "snapshot | 12 ++" });
    });

    it("never runs a bare -u", () => {
        const spawn = makeSpawn();
        scaffold(fixture, { updateSnapshots: true, deps: { spawn } });
        for (const [command, args] of spawn.mock.calls) {
            if (command === "git") continue;
            const flag = args.indexOf("-u");
            expect(flag).toBeGreaterThan(0);
            expect(args[flag - 1]).toMatch(/\.test\.ts$/);
        }
    });

    it("is skipped with --no-snapshot", () => {
        const spawn = makeSpawn();
        scaffold(fixture, { updateSnapshots: false, deps: { spawn } });
        expect(spawn).not.toHaveBeenCalled();
    });

    it("keeps the created files and names the rerun command when the step fails", () => {
        const spawn = makeSpawn(1);
        let error: unknown;
        try {
            scaffold(fixture, { updateSnapshots: true, deps: { spawn } });
        } catch (caught) {
            error = caught;
        }
        expect(error).toBeInstanceOf(SnapshotStepError);
        expect((error as SnapshotStepError).command).toBe(`npx vitest run ${SNAPSHOT_TESTS[0]} -u`);
        expect(fs.existsSync(path.join(fixture.industriesDir, "acme", "industry.ts"))).toBe(true);
    });
});

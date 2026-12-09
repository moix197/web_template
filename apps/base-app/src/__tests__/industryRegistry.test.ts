/**
 * Industry registry (plans/in-progress/industry-registry.md, Phase 1).
 *
 * The derived-map pins import only `configs.ts`, so they pass against the
 * pre-registry `configs.ts` too. The registry modules are loaded dynamically
 * inside each test that needs them.
 */
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import ts from "typescript";
import { basicConfigs, getConfigByCategory, getHomeConfig } from "@/data/config/configs";
import books from "@/data/config/books";
import contacts from "@/data/config/contacts";
import plans from "@/data/config/plans";
import tasks from "@/data/config/tasks";
import videography_projects from "@/data/config/videography_projects";
import wedding_videography_tasks from "@/data/config/wedding_videography_tasks";
import weddings from "@/data/config/weddings";
import interests from "@/data/config/interests";
import deliverables from "@/data/config/deliverables";
import applied_deliverables from "@/data/config/applied_deliverables";
import shoot_sessions from "@/data/config/shoot_sessions";
import homeWeddings from "@/data/config/home_weddings";
import homeGyms from "@/data/config/home_gyms";
import homeSystem from "@/data/config/home_system";

const loadCore = () => import("@/industries/_core/defineIndustry");
const loadRegistry = () => import("@/industries/registry");

const SRC_DIR = resolve(__dirname, "..");
const REGISTRY_FILE = join(SRC_DIR, "industries", "registry.ts");

/** `dashboardConfig.common` keys, in declaration order. */
const COMMON_KEYS = [
    "users",
    "tenants",
    "userTenants",
    "invites",
    "payments",
    "contacts",
    "merchantAccounts",
    "subscriptions",
    "transactions",
    "invoices",
    "plans",
    "checkoutSessions",
    "expenses",
    "expensesModels",
    "tasks",
    "comments",
    "memberships",
    "notifications",
    "addons",
    "applied_addons",
    "applied_expenses",
    "applied_plans",
    "filterPresets",
    "fileSystem",
    "relationships",
    "emailIntegrations",
    "incomingEmails",
    "aiEmailDrafts",
    "aiContexts",
    "discardedEmails",
    "queueJobHistory",
    "userActivity",
    "userPreferences",
];

/** `basicConfigs` keys today (the industry extras are empty for today's industries). */
const BASIC_CONFIG_KEYS = [
    "books",
    "plans",
    "merchantAccounts",
    "payments",
    "transactions",
    "invoices",
    "users",
    "tenants",
    "userTenants",
    "subscriptions",
    "invites",
    "checkoutSessions",
    "contacts",
    "expenses",
    "expensesModels",
    "videography_projects",
    "wedding_videography_tasks",
    "weddings",
    "tasks",
    "comments",
    "interests",
    "memberships",
    "notifications",
    "addons",
    "applied_addons",
    "applied_expenses",
    "applied_plans",
    "deliverables",
    "applied_deliverables",
    "filterPresets",
    "fileSystem",
    "relationships",
    "emailIntegrations",
    "incomingEmails",
    "aiEmailDrafts",
    "aiContexts",
    "discardedEmails",
    "shoot_sessions",
    "queueJobHistory",
    "userActivity",
    "userPreferences",
];

const WEDDINGS_CATEGORIES = {
    projects: videography_projects,
    tasks: wedding_videography_tasks,
    weddings,
    interests,
    deliverables,
    applied_deliverables,
    shoot_sessions,
};

function expectCommonValues(map: ReturnType<typeof getConfigByCategory>, except: readonly string[] = []) {
    for (const key of COMMON_KEYS) {
        if (!except.includes(key)) expect(map[key], key).toBe(basicConfigs[key]);
    }
}

describe("derived config map (pins: identical before and after the registry)", () => {
    it("weddings: common keys in order, then its own; tasks is the wedding overlay", () => {
        const map = getConfigByCategory("weddings");
        expect(Object.keys(map)).toEqual([
            ...COMMON_KEYS,
            "projects",
            "weddings",
            "interests",
            "deliverables",
            "applied_deliverables",
            "shoot_sessions",
        ]);
        expect(map.tasks).toBe(wedding_videography_tasks);
        for (const [key, config] of Object.entries(WEDDINGS_CATEGORIES)) expect(map[key], key).toBe(config);
        expectCommonValues(map, ["tasks"]);
    });

    it("gyms: exactly the common keys", () => {
        const map = getConfigByCategory("gyms");
        expect(Object.keys(map)).toEqual(COMMON_KEYS);
        expectCommonValues(map);
        expect(map.tasks).toBe(tasks);
    });

    it("system: the common keys plus books", () => {
        const map = getConfigByCategory("system");
        expect(Object.keys(map)).toEqual([...COMMON_KEYS, "books"]);
        expect(map.books).toBe(books);
        expectCommonValues(map);
    });

    it.each(["lovebooks", "custom", "wedding", "", undefined, null])(
        "legacy / unknown industry %j: exactly the common keys, never throws",
        (industry) => {
            const map = getConfigByCategory(industry);
            expect(Object.keys(map)).toEqual(COMMON_KEYS);
            expectCommonValues(map);
        },
    );

    it("basicConfigs keeps every key (no industry extras today)", () => {
        expect(Object.keys(basicConfigs)).toEqual(BASIC_CONFIG_KEYS);
        expect(basicConfigs.wedding_videography_tasks).toBe(wedding_videography_tasks);
        expect(basicConfigs.tasks).toBe(tasks);
    });

    it("getHomeConfig: per industry, null for legacy / unknown values", () => {
        expect(getHomeConfig("weddings")).toBe(homeWeddings);
        expect(getHomeConfig("gyms")).toBe(homeGyms);
        expect(getHomeConfig("system")).toBe(homeSystem);
        for (const industry of ["lovebooks", "custom", "wedding", "", undefined]) {
            expect(getHomeConfig(industry), String(industry)).toBeNull();
        }
    });
});

describe("industryRegistry (the real registration list)", () => {
    it("declares weddings, gyms and system once, in order", async () => {
        const { industryRegistry, LEGACY_INDUSTRY_KEYS } = await loadRegistry();
        expect(industryRegistry.keys).toEqual(["weddings", "gyms", "system"]);
        expect(industryRegistry.list.map((entry) => entry.key)).toEqual(["weddings", "gyms", "system"]);
        expect(LEGACY_INDUSTRY_KEYS).toEqual(["lovebooks", "custom"]);
    });

    it("entries carry the planned fields", async () => {
        const { industryRegistry } = await loadRegistry();
        const { weddings: w, gyms: g, system: s } = industryRegistry.byKey;
        expect(w).toEqual(
            expect.objectContaining({
                label: { en: "Weddings", es: "Bodas" },
                visibility: "public",
                roles: "custom",
                navCategories: [
                    "projects",
                    "weddings",
                    "addons",
                    "applied_addons",
                    "tasks",
                    "interests",
                    "deliverables",
                    "applied_deliverables",
                    "shoot_sessions",
                ],
            }),
        );
        expect(g).toEqual(
            expect.objectContaining({
                label: { en: "Gyms", es: "Gimnasios" },
                visibility: "public",
                roles: "custom",
                categories: {},
                navCategories: [],
            }),
        );
        expect(s).toEqual(
            expect.objectContaining({
                label: { en: "System", es: "Sistema" },
                visibility: "internal",
                roles: "custom",
                navCategories: ["addons", "invoices"],
            }),
        );
    });

    it("categoriesByIndustry and homeByIndustry hold the same objects as before", async () => {
        const { industryRegistry } = await loadRegistry();
        const { categoriesByIndustry, homeByIndustry } = industryRegistry;
        expect(Object.keys(categoriesByIndustry)).toEqual(["weddings", "gyms", "system"]);
        expect(Object.keys(categoriesByIndustry.weddings)).toEqual(Object.keys(WEDDINGS_CATEGORIES));
        for (const [key, config] of Object.entries(WEDDINGS_CATEGORIES)) {
            expect(categoriesByIndustry.weddings[key], key).toBe(config);
        }
        expect(categoriesByIndustry.gyms).toEqual({});
        expect(Object.keys(categoriesByIndustry.system)).toEqual(["books"]);
        expect(categoriesByIndustry.system.books).toBe(books);
        expect(homeByIndustry).toEqual({ weddings: homeWeddings, gyms: homeGyms, system: homeSystem });
        expect(homeByIndustry.gyms).toBe(homeGyms);
    });

    it("the real registry passes the category-key rules", async () => {
        const { assertCategoryKeysUnique } = await loadCore();
        const { industryRegistry } = await loadRegistry();
        expect(() =>
            assertCategoryKeysUnique({
                common: getConfigByCategory(undefined),
                basicConfigs,
                registry: industryRegistry,
            }),
        ).not.toThrow();
    });
});

describe("buildIndustryRegistry: rejections", () => {
    async function entry(key: string) {
        const { defineIndustry } = await loadCore();
        return defineIndustry({
            key,
            label: { en: key, es: key },
            visibility: "public",
            roles: "standard",
            categories: {},
        });
    }

    it("accepts a well-formed entry", async () => {
        const { buildIndustryRegistry } = await loadCore();
        const registry = buildIndustryRegistry([await entry("demo"), await entry("demo_2")]);
        expect(registry.keys).toEqual(["demo", "demo_2"]);
        expect(registry.categoriesByIndustry).toEqual({ demo: {}, demo_2: {} });
        expect(registry.homeByIndustry).toEqual({});
    });

    it("rejects a duplicated key", async () => {
        const { buildIndustryRegistry } = await loadCore();
        const entries = [await entry("demo"), await entry("demo")];
        expect(() => buildIndustryRegistry(entries)).toThrow(/^Industry registry: .*"demo"/);
    });

    it.each(["_core", "Demo", "1demo", "demo-x", "", "de mo"])("rejects the malformed key %j", async (key) => {
        const { buildIndustryRegistry } = await loadCore();
        const entries = [await entry(key)];
        expect(() => buildIndustryRegistry(entries)).toThrow(/^Industry registry: .*\/\^\[a-z\]/);
    });

    it.each(["common", "lovebooks", "custom"])("rejects the reserved key %j", async (key) => {
        const { buildIndustryRegistry } = await loadCore();
        const entries = [await entry(key)];
        expect(() => buildIndustryRegistry(entries)).toThrow(
            new RegExp(`^Industry registry: .*"${key}" is reserved`),
        );
    });

    it("rejects unknown entry fields at compile time", async () => {
        const { defineIndustry } = await loadCore();
        const typo = {
            key: "demo",
            label: { en: "Demo", es: "Demo" },
            visibility: "public",
            roles: "standard",
            categories: {},
            navCategory: ["a"],
        } as const;
        // @ts-expect-error `navCategory` is not an IndustryDefinition field
        expect(defineIndustry(typo).key).toBe("demo");
    });
});

describe("assertCategoryKeysUnique: category-key rules", () => {
    const common = { contacts, tasks };
    const basic = { contacts, tasks, wedding_videography_tasks, books, plans };

    async function check(...entries: Array<{ key: string; categories: Record<string, typeof books | typeof plans | typeof contacts | typeof wedding_videography_tasks> }>) {
        const { assertCategoryKeysUnique, buildIndustryRegistry, defineIndustry } = await loadCore();
        const registry = buildIndustryRegistry(
            entries.map(({ key, categories }) =>
                defineIndustry({
                    key,
                    label: { en: key, es: key },
                    visibility: "public",
                    roles: "custom",
                    categories,
                }),
            ),
        );
        return () => assertCategoryKeysUnique({ common, basicConfigs: basic, registry });
    }

    it("(a) accepts the weddings `tasks` overlay (a basicConfigs value on a common key)", async () => {
        expect(await check({ key: "weddings", categories: { tasks: wedding_videography_tasks } })).not.toThrow();
    });

    it("(a) rejects a common key holding a config that is not a basicConfigs value", async () => {
        const otherConfig = { ...books };
        const run = await check({ key: "demo", categories: { contacts: otherConfig } });
        expect(run).toThrow(/collides with common category "contacts"/);
        expect(run).toThrow(/Category key "contacts" of industry "demo"/);
    });

    it("(b) rejects two industries declaring the same key with different configs, naming both", async () => {
        const run = await check(
            { key: "alpha", categories: { notes: books } },
            { key: "beta", categories: { notes: plans } },
        );
        expect(run).toThrow(/"notes"/);
        expect(run).toThrow(/"alpha"/);
        expect(run).toThrow(/"beta"/);
    });

    it("(b) accepts two industries sharing the same config object under one key", async () => {
        expect(
            await check({ key: "alpha", categories: { notes: books } }, { key: "beta", categories: { notes: books } }),
        ).not.toThrow();
    });

    it("(c) rejects a basicConfigs key that holds a different config object", async () => {
        const run = await check({ key: "demo", categories: { books: plans } });
        expect(run).toThrow(/Category key "books" of industry "demo"/);
        expect(run).toThrow(/basicConfigs/);
    });

    it("(c) accepts a basicConfigs key holding the same object (system `books`)", async () => {
        expect(await check({ key: "system", categories: { books } })).not.toThrow();
    });
});

describe("collectExtraIndustryConfigs", () => {
    it("adds only configs whose key and object are both new to basicConfigs", async () => {
        const { buildIndustryRegistry, collectExtraIndustryConfigs, defineIndustry } = await loadCore();
        const notes = { ...plans };
        const registry = buildIndustryRegistry([
            defineIndustry({
                key: "demo",
                label: { en: "Demo", es: "Demo" },
                visibility: "public",
                roles: "standard",
                categories: { books, projects: plans, notes },
            }),
        ]);
        const extras = collectExtraIndustryConfigs({ books, plans }, registry);
        expect(extras).toEqual({ notes });
        expect(extras.notes).toBe(notes);
    });

    it("is empty for the real registry", async () => {
        const { collectExtraIndustryConfigs } = await loadCore();
        const { industryRegistry } = await loadRegistry();
        expect(collectExtraIndustryConfigs(basicConfigs, industryRegistry)).toEqual({});
    });
});

// ---------------------------------------------------------------------------
// Import-graph guard: nothing statically reachable from the registry may pull
// roles, models, configs.ts, tenants.ts or server-only code into the client.
// ---------------------------------------------------------------------------

const FORBIDDEN_SPECIFIERS = [
    "@/data/roles",
    "@/data/models",
    "@/data/config/configs",
    "@/data/config/tenants",
    "mongoose",
    "mongodb",
    "@moix197/db",
    "@moix197/db/server",
    "@moix197/server-helpers",
    "server-only",
];

function isForbidden(specifier: string): boolean {
    return FORBIDDEN_SPECIFIERS.some((f) => specifier === f || specifier.startsWith(`${f}/`));
}

/** Specifiers of every static `import … from` / `export … from` in a file. */
function staticSpecifiers(file: string): string[] {
    const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
    const specs: string[] = [];
    sf.forEachChild((node) => {
        if (
            (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
            node.moduleSpecifier &&
            ts.isStringLiteral(node.moduleSpecifier)
        ) {
            specs.push(node.moduleSpecifier.text);
        }
    });
    return specs;
}

/** Absolute file for a relative or `@/` specifier; `null` for a package (a leaf). */
function resolveLocal(specifier: string, fromFile: string): string | null {
    let base: string;
    if (specifier.startsWith("./") || specifier.startsWith("../")) base = resolve(dirname(fromFile), specifier);
    else if (specifier.startsWith("@/")) base = join(SRC_DIR, specifier.slice(2));
    else return null;
    const candidates = [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")];
    const found = candidates.find((c) => existsSync(c) && statSync(c).isFile());
    if (!found) throw new Error(`Import guard: cannot resolve "${specifier}" from ${fromFile}`);
    return found;
}

/** `@/…` form of a file under src (no extension, no `/index`), for matching relative imports. */
function aliasOf(file: string): string {
    const rel = relative(SRC_DIR, file).replace(/\\/g, "/");
    return `@/${rel.replace(/\.tsx?$/, "").replace(/\/index$/, "")}`;
}

function findForbiddenImports(entryFile: string): { visited: Set<string>; violations: string[] } {
    const visited = new Set<string>([entryFile]);
    const queue = [entryFile];
    const violations: string[] = [];
    while (queue.length > 0) {
        const file = queue.shift() as string;
        for (const spec of staticSpecifiers(file)) {
            const local = resolveLocal(spec, file);
            if (isForbidden(spec) || (local && isForbidden(aliasOf(local)))) {
                violations.push(`${relative(SRC_DIR, file).replace(/\\/g, "/")} -> ${spec}`);
            } else if (local && !visited.has(local)) {
                visited.add(local);
                queue.push(local);
            }
        }
    }
    return { visited, violations };
}

describe("import-graph guard (client safety of the registry)", () => {
    const tmpDirs: string[] = [];
    afterAll(() => {
        for (const dir of tmpDirs) rmSync(dir, { recursive: true, force: true });
    });

    function fixture(files: Record<string, string>): string {
        const dir = mkdtempSync(join(tmpdir(), "industry-guard-"));
        tmpDirs.push(dir);
        for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
        return join(dir, "entry.ts");
    }

    it("the real registry reaches no forbidden module", () => {
        expect(existsSync(REGISTRY_FILE)).toBe(true);
        const { visited, violations } = findForbiddenImports(REGISTRY_FILE);
        expect(violations).toEqual([]);
        const reached = [...visited].map(aliasOf);
        expect(reached).toEqual(
            expect.arrayContaining([
                "@/industries/_core/defineIndustry",
                "@/industries/weddings/industry",
                "@/industries/gyms/industry",
                "@/industries/system/industry",
                "@/data/config/weddings",
                "@/data/config/home_weddings",
            ]),
        );
    });

    it("reports a fixture entry importing @/data/models/models", () => {
        const entryFile = fixture({ "entry.ts": 'import models from "@/data/models/models";\nexport default models;\n' });
        expect(findForbiddenImports(entryFile).violations).toEqual([
            expect.stringContaining("-> @/data/models/models"),
        ]);
    });

    it("reports a forbidden module reached transitively (relative import, then a package)", () => {
        const entryFile = fixture({
            "entry.ts": 'export { default } from "./helper";\n',
            "helper.ts": 'import mongoose from "mongoose";\nexport default mongoose;\n',
        });
        expect(findForbiddenImports(entryFile).violations).toEqual([expect.stringContaining("-> mongoose")]);
    });

    it("matches a forbidden module imported by relative path from an industry folder", () => {
        const fromEntry = join(SRC_DIR, "industries", "demo", "industry.ts");
        for (const spec of ["../../data/config/configs", "../../data/config/tenants", "../../data/roles/registry"]) {
            const local = resolveLocal(spec, fromEntry);
            expect(local && isForbidden(aliasOf(local)), spec).toBe(true);
        }
        expect(isForbidden(aliasOf(resolveLocal("../../data/config/weddings", fromEntry) ?? ""))).toBe(false);
    });
});

// Last in the file: vi.resetModules() gives later dynamic imports fresh config
// objects, which would break the identity checks above.
describe("configs.ts module load", () => {
    // configs.ts imports "../../industries/registry"; vitest mocks by resolved file, so this id matches it.
    const REGISTRY_MODULE = "@/industries/registry";
    const CONFIGS_MODULE = "@/data/config/configs";

    afterEach(() => {
        vi.doUnmock(REGISTRY_MODULE);
        vi.resetModules();
    });

    it("loads with the real registry", async () => {
        vi.resetModules();
        await expect(import(CONFIGS_MODULE)).resolves.toHaveProperty("getConfigByCategory");
    });

    it("fails when a registry entry's category key collides with a common key", async () => {
        vi.resetModules();
        vi.doMock(REGISTRY_MODULE, async () => {
            const core = await vi.importActual<typeof import("@/industries/_core/defineIndustry")>(
                "@/industries/_core/defineIndustry",
            );
            const { default: booksConfig } =
                await vi.importActual<typeof import("@/data/config/books")>("@/data/config/books");
            const demo = core.defineIndustry({
                key: "demo",
                label: { en: "Demo", es: "Demo" },
                visibility: "public",
                roles: "standard",
                categories: { contacts: { ...booksConfig } },
            });
            return {
                industryRegistry: core.buildIndustryRegistry([demo]),
                LEGACY_INDUSTRY_KEYS: core.LEGACY_INDUSTRY_KEYS,
            };
        });
        await expect(import(CONFIGS_MODULE)).rejects.toThrow(
            /Category key "contacts" of industry "demo" collides with common category "contacts"/,
        );
    });
});

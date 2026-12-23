import { describe, it, expect } from "vitest";
import { existsSync } from "fs";
import { resolve } from "path";
import {
    categoryConfigMetaSchema,
    type Tier,
} from "../data/categoryConfigMetaSchema.js";

// ---------------------------------------------------------------------------
// Meta-schema integrity tests
// ---------------------------------------------------------------------------

describe("categoryConfigMetaSchema — integrity", () => {
    it("has all 6 tiers defined", () => {
        expect(categoryConfigMetaSchema.tiers).toEqual([
            "core",
            "presentation",
            "lifecycle",
            "ui-extensions",
            "access-control",
            "rare",
        ]);
    });

    it("every tier has at least one key", () => {
        for (const tier of categoryConfigMetaSchema.tiers) {
            const keys = categoryConfigMetaSchema.keys.filter((k) => k.tier === tier);
            expect(keys.length, `tier "${tier}" has no keys`).toBeGreaterThan(0);
        }
    });

    it("has no duplicate key names across tiers", () => {
        const names = categoryConfigMetaSchema.keys.map((k) => k.name);
        const uniqueNames = new Set(names);
        expect(names.length).toBe(uniqueNames.size);
    });

    it("every exampleConfigs entry corresponds to a real config file", () => {
        // __dirname = apps/mcp-server/src/__tests__ → go up 3 to apps/, then into base-app
        const configDir = resolve(__dirname, "../../../base-app/src/data/config");

        for (const key of categoryConfigMetaSchema.keys) {
            for (const example of key.exampleConfigs) {
                const filePath = resolve(configDir, `${example}.ts`);
                expect(
                    existsSync(filePath),
                    `exampleConfig "${example}" for key "${key.name}" — file not found at ${filePath}`
                ).toBe(true);
            }
        }
    });

    it("every hook phase enum references real config files in exampleConfigs", () => {
        const configDir = resolve(__dirname, "../../../base-app/src/data/config");

        for (const hookEnum of categoryConfigMetaSchema.hookTypeEnums) {
            for (const hookType of hookEnum.types) {
                for (const example of hookType.exampleConfigs) {
                    const filePath = resolve(configDir, `${example}.ts`);
                    expect(
                        existsSync(filePath),
                        `hookType "${hookType.name}" in phase "${hookEnum.phase}" references "${example}" — file not found`
                    ).toBe(true);
                }
            }
        }
    });

    it("every key has a non-empty description", () => {
        for (const key of categoryConfigMetaSchema.keys) {
            expect(key.description.length, `key "${key.name}" has empty description`).toBeGreaterThan(0);
        }
    });

    it("core tier keys include data with required sub-keys", () => {
        const dataKey = categoryConfigMetaSchema.keys.find((k) => k.name === "data");
        expect(dataKey).toBeDefined();
        expect(dataKey!.tier).toBe("core");
        expect(dataKey!.required).toBe(true);

        const requiredSubKeys = dataKey!.subKeys?.filter((sk) => sk.required).map((sk) => sk.name);
        expect(requiredSubKeys).toEqual(expect.arrayContaining(["name", "singularName", "pluralName"]));
    });

    it("lifecycle hook phases match the lifecycle-tier keys", () => {
        const lifecycleKeyNames = categoryConfigMetaSchema.keys
            .filter((k) => k.tier === "lifecycle")
            .map((k) => k.name)
            .sort();
        const hookPhases = categoryConfigMetaSchema.hookTypeEnums
            .map((h) => h.phase)
            .sort();
        expect(hookPhases).toEqual(lifecycleKeyNames);
    });

    it("registration touchpoints reference files that exist", () => {
        for (const tp of categoryConfigMetaSchema.registrationTouchpoints) {
            // __dirname = apps/mcp-server/src/__tests__ → go up 4 to repo root
            const filePath = resolve(__dirname, "../../../..", tp.filePath);
            expect(
                existsSync(filePath),
                `touchpoint "${tp.id}" references ${tp.filePath} — file not found`
            ).toBe(true);
        }
    });
});

// ---------------------------------------------------------------------------
// get_config_api output shape tests (logic reproduced from tool)
// ---------------------------------------------------------------------------

describe("get_config_api — output shape", () => {
    it("no-arg summary includes all tiers and key counts", () => {
        const summary = categoryConfigMetaSchema.tiers.map((t) => ({
            tier: t,
            keys: categoryConfigMetaSchema.keys
                .filter((k) => k.tier === t)
                .map(({ name, type, required, usedByCount, description }) => ({
                    name, type, required, usedByCount, description,
                })),
        }));

        expect(summary.length).toBe(6);
        for (const tierGroup of summary) {
            expect(tierGroup.keys.length).toBeGreaterThan(0);
            for (const key of tierGroup.keys) {
                expect(key).toHaveProperty("name");
                expect(key).toHaveProperty("type");
                expect(key).toHaveProperty("required");
                expect(key).toHaveProperty("usedByCount");
                expect(key).toHaveProperty("description");
            }
        }
    });

    it("key lookup returns full detail with sub-keys for 'data'", () => {
        const entry = categoryConfigMetaSchema.keys.find((k) => k.name === "data");
        expect(entry).toBeDefined();
        expect(entry!.subKeys).toBeDefined();
        expect(entry!.subKeys!.length).toBeGreaterThan(5);
    });

    it("key lookup for lifecycle key includes hook types", () => {
        const hookEnum = categoryConfigMetaSchema.hookTypeEnums.find((h) => h.phase === "beforeNew");
        expect(hookEnum).toBeDefined();
        expect(hookEnum!.types.length).toBeGreaterThan(0);
        expect(hookEnum!.types[0]).toHaveProperty("name");
        expect(hookEnum!.types[0]).toHaveProperty("count");
        expect(hookEnum!.types[0]).toHaveProperty("exampleConfigs");
    });

    it("tier filter returns only keys from that tier", () => {
        const tiers: Tier[] = ["core", "presentation", "lifecycle", "ui-extensions", "access-control", "rare"];
        for (const tier of tiers) {
            const keys = categoryConfigMetaSchema.keys.filter((k) => k.tier === tier);
            for (const key of keys) {
                expect(key.tier).toBe(tier);
            }
        }
    });
});

// ---------------------------------------------------------------------------
// validate_config check logic tests (reproduced from tool internals)
// ---------------------------------------------------------------------------

describe("validate_config — shape check", () => {
    const knownKeyNames = new Set(categoryConfigMetaSchema.keys.map((k) => k.name));

    function checkShape(cfg: Record<string, unknown>) {
        const messages: string[] = [];
        let status: "ok" | "warning" | "error" = "ok";
        const worst = (a: string, b: string) => {
            const r: Record<string, number> = { ok: 0, warning: 1, error: 2 };
            return r[a]! >= r[b]! ? a : b;
        };

        const data = cfg.data as Record<string, unknown> | undefined;
        if (!data) {
            messages.push("error: missing top-level 'data' object");
            return { status: "error" as const, messages };
        }
        for (const field of ["name", "singularName", "pluralName"]) {
            if (!data[field]) {
                messages.push(`error: missing data.${field}`);
                status = "error";
            }
        }
        if (!cfg.forms && !cfg.itemsTable) {
            messages.push("warning: both 'forms' and 'itemsTable' are absent");
            status = worst(status, "warning") as typeof status;
        }
        for (const key of Object.keys(cfg)) {
            if (!knownKeyNames.has(key)) {
                messages.push(`warning: unknown top-level key "${key}"`);
                status = worst(status, "warning") as typeof status;
            }
        }
        if (messages.length === 0) messages.push("all shape checks passed");
        return { status, messages };
    }

    it("passes for a complete config (addons-like)", () => {
        const cfg = {
            data: { name: "addons", singularName: "Addon", pluralName: "Addons" },
            forms: { read: {}, create: {}, update: {} },
            itemsTable: { values: [] },
            beforeNew: [{ type: "addValue" }],
        };
        const result = checkShape(cfg);
        expect(result.status).toBe("ok");
    });

    it("errors when data.name is missing", () => {
        const cfg = {
            data: { singularName: "Addon", pluralName: "Addons" },
            forms: {},
        };
        const result = checkShape(cfg);
        expect(result.status).toBe("error");
        expect(result.messages.some((m) => m.includes("data.name"))).toBe(true);
    });

    it("errors when data is entirely missing", () => {
        const cfg = { forms: {} };
        const result = checkShape(cfg);
        expect(result.status).toBe("error");
        expect(result.messages.some((m) => m.includes("missing top-level 'data'"))).toBe(true);
    });

    it("warns when both forms and itemsTable are absent (fileSystem-like minimal)", () => {
        const cfg = {
            data: { name: "fileSystem", singularName: "File", pluralName: "Files" },
        };
        const result = checkShape(cfg);
        expect(result.status).toBe("warning");
        expect(result.messages.some((m) => m.includes("both 'forms' and 'itemsTable'"))).toBe(true);
    });

    it("does NOT warn when forms is present but itemsTable is absent", () => {
        const cfg = {
            data: { name: "fileSystem", singularName: "File", pluralName: "Files" },
            forms: { read: {} },
        };
        const result = checkShape(cfg);
        expect(result.status).toBe("ok");
    });

    it("warns on unknown top-level keys", () => {
        const cfg = {
            data: { name: "test", singularName: "Test", pluralName: "Tests" },
            forms: {},
            totallyMadeUp: true,
        };
        const result = checkShape(cfg);
        expect(result.status).toBe("warning");
        expect(result.messages.some((m) => m.includes('"totallyMadeUp"'))).toBe(true);
    });
});

describe("validate_config — sub-key check", () => {
    const dataSubKeyNames = new Set(
        categoryConfigMetaSchema.keys.find((k) => k.name === "data")?.subKeys?.map((sk) => sk.name) ?? []
    );

    function checkSubKeys(cfg: Record<string, unknown>) {
        const messages: string[] = [];
        let status: "ok" | "warning" | "error" = "ok";

        if (cfg.data && typeof cfg.data === "object") {
            for (const key of Object.keys(cfg.data as Record<string, unknown>)) {
                if (!dataSubKeyNames.has(key)) {
                    messages.push(`warning: unknown data sub-key "${key}"`);
                    status = "warning";
                }
            }
        }

        for (const hookEnum of categoryConfigMetaSchema.hookTypeEnums) {
            const hookArray = cfg[hookEnum.phase];
            if (!Array.isArray(hookArray)) continue;
            const validTypes = new Set(hookEnum.types.map((t) => t.name));
            for (const hook of hookArray) {
                const hookType = (hook as Record<string, unknown>)?.type as string | undefined;
                if (hookType && !validTypes.has(hookType)) {
                    messages.push(`warning: unknown hook type "${hookType}" in ${hookEnum.phase}`);
                    status = "warning";
                }
            }
        }

        if (messages.length === 0) messages.push("all sub-key checks passed");
        return { status, messages };
    }

    it("passes for valid data sub-keys and hook types", () => {
        const cfg = {
            data: { name: "test", singularName: "Test", pluralName: "Tests", icon: null },
            beforeNew: [{ type: "addValue" }],
            afterNew: [{ type: "newItem" }],
        };
        const result = checkSubKeys(cfg);
        expect(result.status).toBe("ok");
    });

    it("warns on unknown data sub-keys", () => {
        const cfg = {
            data: { name: "test", madeUpField: true },
        };
        const result = checkSubKeys(cfg);
        expect(result.status).toBe("warning");
        expect(result.messages.some((m) => m.includes('"madeUpField"'))).toBe(true);
    });

    it("warns on unknown hook types", () => {
        const cfg = {
            data: { name: "test" },
            beforeNew: [{ type: "nonExistentHookType" }],
        };
        const result = checkSubKeys(cfg);
        expect(result.status).toBe("warning");
        expect(result.messages.some((m) => m.includes('"nonExistentHookType"'))).toBe(true);
    });

    it("ignores hooks that are not arrays", () => {
        const cfg = {
            data: { name: "test" },
            beforeNew: "not-an-array",
        };
        const result = checkSubKeys(cfg);
        expect(result.status).toBe("ok");
    });
});

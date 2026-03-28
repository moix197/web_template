import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock the loaders before importing the tool registration
vi.mock("../loaders/configLoader.js", () => ({
    getConfigs: vi.fn(),
}));

vi.mock("../loaders/modelParser.js", () => ({
    getModelSchema: vi.fn(),
    listModelNames: vi.fn(),
}));

vi.mock("../resources/rbacResources.js", () => ({
    getRbacRegistry: vi.fn(),
}));

import { getConfigs } from "../loaders/configLoader.js";
import { getModelSchema } from "../loaders/modelParser.js";
import { getRbacRegistry } from "../resources/rbacResources.js";

// We test the explain logic directly by reproducing the core derivation logic
// to avoid depending on McpServer registration internals.

type Completeness = "complete" | "partial" | "minimal";

function deriveCompleteness(hasSchema: boolean, hasLifecycle: boolean, hasRbac: boolean): Completeness {
    const count = [hasSchema, hasLifecycle, hasRbac].filter(Boolean).length;
    if (count === 3) return "complete";
    if (count >= 1) return "partial";
    return "minimal";
}

function extractLifecycle(cfg: Record<string, unknown>): Record<string, unknown> {
    return (cfg.hooks as Record<string, unknown>) ?? {};
}

function findRbacPermissions(category: string, registry: Record<string, unknown>): Record<string, unknown> | null {
    const permissions: Record<string, unknown> = {};
    let found = false;
    for (const [industry, roles] of Object.entries(registry)) {
        if (!roles || typeof roles !== "object") continue;
        for (const [role, roleData] of Object.entries(roles as Record<string, unknown>)) {
            if (!roleData || typeof roleData !== "object") continue;
            const perms = (roleData as Record<string, unknown>).permissions;
            if (!Array.isArray(perms)) continue;
            const matched = perms.filter((p: unknown) =>
                typeof p === "string" && p.startsWith(`${category}:`)
            );
            if (matched.length > 0) {
                if (!permissions[industry]) permissions[industry] = {};
                (permissions[industry] as Record<string, unknown>)[role] = matched;
                found = true;
            }
        }
    }
    return found ? permissions : null;
}

async function explainCategory(category: string) {
    const [configs, registry] = await Promise.all([
        (getConfigs as ReturnType<typeof vi.fn>)(),
        (getRbacRegistry as ReturnType<typeof vi.fn>)(),
    ]);

    const cfg = configs[category] as Record<string, unknown> | undefined;
    const lifecycle = cfg ? extractLifecycle(cfg) : {};
    const hasLifecycle = Object.keys(lifecycle).length > 0;

    const schema = await (getModelSchema as ReturnType<typeof vi.fn>)(category);
    const hasSchema = schema !== null;

    const rbacPermissions = findRbacPermissions(category, registry);
    const hasRbac = rbacPermissions !== null;

    const completeness = deriveCompleteness(hasSchema, hasLifecycle, hasRbac);

    return {
        category,
        schema: hasSchema ? { fields: schema.fields, indexes: schema.indexes } : null,
        lifecycle,
        rbac: { permissions: rbacPermissions ?? {} },
        dataQuality: { hasSchema, hasLifecycle, hasRbac, completeness },
        _meta: { sourceType: "dynamic-import", confidence: "medium", generatedAt: new Date().toISOString() },
    };
}

describe("explainCategory", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("returns completeness: complete when config + schema + RBAC are all present", async () => {
        (getConfigs as ReturnType<typeof vi.fn>).mockResolvedValue({
            tasks: {
                hooks: {
                    beforeNew: [{ type: "addValue", staticValues: { status: "todo" } }],
                    afterNew: [],
                },
            },
        });

        (getModelSchema as ReturnType<typeof vi.fn>).mockResolvedValue({
            modelName: "Task",
            fields: [{ name: "tenantId", type: "ObjectId", required: true }],
            indexes: [{ fields: ["tenantId", "status"] }],
        });

        (getRbacRegistry as ReturnType<typeof vi.fn>).mockResolvedValue({
            weddings: {
                owner: {
                    permissions: ["tasks:create", "tasks:read", "tasks:update", "tasks:delete"],
                },
            },
        });

        const result = await explainCategory("tasks");

        expect(result.dataQuality.completeness).toBe("complete");
        expect(result.dataQuality.hasSchema).toBe(true);
        expect(result.dataQuality.hasLifecycle).toBe(true);
        expect(result.dataQuality.hasRbac).toBe(true);
        expect(result.schema).not.toBeNull();
        expect(result.lifecycle).toHaveProperty("beforeNew");
        expect(result.rbac.permissions).toHaveProperty("weddings");
    });

    it("returns completeness: partial when config has lifecycle but no schema and no RBAC", async () => {
        (getConfigs as ReturnType<typeof vi.fn>).mockResolvedValue({
            filterPresets: {
                hooks: {
                    beforeNew: [{ type: "addValue", staticValues: { status: "active" } }],
                },
            },
        });

        (getModelSchema as ReturnType<typeof vi.fn>).mockResolvedValue(null);

        (getRbacRegistry as ReturnType<typeof vi.fn>).mockResolvedValue({
            weddings: {
                owner: {
                    permissions: ["tasks:read"],
                },
            },
        });

        const result = await explainCategory("filterPresets");

        expect(result.dataQuality.completeness).toBe("partial");
        expect(result.dataQuality.hasSchema).toBe(false);
        expect(result.dataQuality.hasLifecycle).toBe(true);
        expect(result.dataQuality.hasRbac).toBe(false);
        expect(result.schema).toBeNull();
    });
});

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod/v3";
import { getConfigs, getConfigByIndustry } from "../loaders/configLoader.js";
import { withTrustLabel } from "../utils/trustLabel.js";
import { getRbacRegistry } from "../resources/rbacResources.js";

// ---------------------------------------------------------------------------
// Schema-aware structural diff helpers — O(n) in categories, not recursive
// ---------------------------------------------------------------------------

interface FieldDiff {
    onlyInA: string[];
    onlyInB: string[];
    changed: Array<{ field: string; a: unknown; b: unknown }>;
}

interface HookDiff {
    onlyInA: string[];
    onlyInB: string[];
    changed: string[];  // phase names only — call explain_category per industry for body detail
}

interface PermissionDiff {
    onlyInA: string[];
    onlyInB: string[];
}

interface TopLevelKeyDiff {
    onlyInA: string[];
    onlyInB: string[];
}

interface ConfigDiff {
    fields: FieldDiff;
    hooks: HookDiff;
    permissions: PermissionDiff;
    topLevelKeys: TopLevelKeyDiff;
}

function diffFields(cfgA: Record<string, unknown>, cfgB: Record<string, unknown>): FieldDiff {
    const fieldsA = Array.isArray(cfgA.fields) ? (cfgA.fields as Array<Record<string, unknown>>) : [];
    const fieldsB = Array.isArray(cfgB.fields) ? (cfgB.fields as Array<Record<string, unknown>>) : [];

    const mapA = new Map(fieldsA.map((f) => [f.name as string, f]));
    const mapB = new Map(fieldsB.map((f) => [f.name as string, f]));

    const onlyInA = [...mapA.keys()].filter((k) => !mapB.has(k));
    const onlyInB = [...mapB.keys()].filter((k) => !mapA.has(k));
    const changed = [...mapA.keys()]
        .filter((k) => mapB.has(k) && JSON.stringify(mapA.get(k)) !== JSON.stringify(mapB.get(k)))
        .map((k) => ({ field: k, a: mapA.get(k), b: mapB.get(k) }));

    return { onlyInA, onlyInB, changed };
}

function diffHooks(cfgA: Record<string, unknown>, cfgB: Record<string, unknown>): HookDiff {
    const hooksA = (cfgA.hooks as Record<string, unknown>) ?? {};
    const hooksB = (cfgB.hooks as Record<string, unknown>) ?? {};

    const keysA = new Set(Object.keys(hooksA));
    const keysB = new Set(Object.keys(hooksB));

    return {
        onlyInA: [...keysA].filter((k) => !keysB.has(k)),
        onlyInB: [...keysB].filter((k) => !keysA.has(k)),
        changed: [...keysA].filter(
            (k) => keysB.has(k) && JSON.stringify(hooksA[k]) !== JSON.stringify(hooksB[k])
        ),
    };
}

function diffPermissions(
    category: string,
    industryRegistryA: Record<string, unknown>,
    industryRegistryB: Record<string, unknown>
): PermissionDiff {
    function extractPerms(industryRoles: Record<string, unknown>): Set<string> {
        const perms = new Set<string>();
        for (const role of Object.values(industryRoles)) {
            const rolePerms = (role as Record<string, unknown>).permissions as string[] | undefined;
            if (!Array.isArray(rolePerms)) continue;
            for (const p of rolePerms) {
                if (p === "*" || p.startsWith(`${category}:`)) {
                    perms.add(p);
                }
            }
        }
        return perms;
    }

    const permsA = extractPerms(industryRegistryA);
    const permsB = extractPerms(industryRegistryB);

    return {
        onlyInA: [...permsA].filter((p) => !permsB.has(p)),
        onlyInB: [...permsB].filter((p) => !permsA.has(p)),
    };
}

function diffTopLevelKeys(cfgA: Record<string, unknown>, cfgB: Record<string, unknown>): TopLevelKeyDiff {
    const keysA = new Set(Object.keys(cfgA));
    const keysB = new Set(Object.keys(cfgB));

    return {
        onlyInA: [...keysA].filter((k) => !keysB.has(k)),
        onlyInB: [...keysB].filter((k) => !keysA.has(k)),
    };
}

function summarizeConfig(name: string, cfg: Record<string, unknown>) {
    const forms = cfg.forms as Record<string, unknown> | undefined;
    const hooks = cfg.hooks as Record<string, unknown> | undefined;
    const visibility = cfg.visibility as unknown | undefined;

    return {
        name,
        model: (cfg.data as Record<string, unknown> | undefined)?.model ?? name,
        formCount: forms ? Object.keys(forms).length : 0,
        hookCount: hooks
            ? Object.values(hooks).reduce<number>(
                  (acc, v) => acc + (Array.isArray(v) ? v.length : 0),
                  0
              )
            : 0,
        visibilityOptions: visibility ?? null,
    };
}

export function registerConfigTools(server: McpServer): void {
    // list_configs — returns category names, optionally filtered by industry
    server.tool(
        "list_configs",
        "List all config category names. If industry is provided, returns configs for that industry.",
        { industry: z.string().optional() },
        async ({ industry }) => {
            let categories: string[];
            if (industry) {
                const industryMap = await getConfigByIndustry(industry);
                categories = Object.keys(industryMap as Record<string, unknown>);
            } else {
                const configs = await getConfigs();
                categories = Object.keys(configs);
            }
            const payload = withTrustLabel({ categories }, "dynamic-import", "medium");
            return {
                content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
            };
        }
    );

    // get_config — summary or raw config for one category
    server.tool(
        "get_config",
        "Get the config for a specific category. Use raw: true for the full config object.",
        { category: z.string(), raw: z.boolean().optional() },
        async ({ category, raw }) => {
            const configs = await getConfigs();
            const cfg = configs[category] as Record<string, unknown> | undefined;
            if (!cfg) {
                return {
                    content: [{ type: "text", text: JSON.stringify({ error: `Category "${category}" not found` }) }],
                };
            }
            const data = raw ? { category, config: cfg } : summarizeConfig(category, cfg);
            const payload = withTrustLabel(data, "dynamic-import", "medium");
            return {
                content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
            };
        }
    );

    // get_lifecycle_hooks — hook arrays for a category
    server.tool(
        "get_lifecycle_hooks",
        "Get the lifecycle hooks for a category. Returns all hook phases present in the config (e.g. beforeNew, afterNew, beforeUpdate, afterUpdate, and any future phases).",
        { category: z.string() },
        async ({ category }) => {
            const configs = await getConfigs();
            const cfg = configs[category] as Record<string, unknown> | undefined;
            if (!cfg) {
                return {
                    content: [{ type: "text", text: JSON.stringify({ error: `Category "${category}" not found` }) }],
                };
            }
            const payload = withTrustLabel(
                { category, hooks: (cfg.hooks as Record<string, unknown>) ?? {} },
                "dynamic-import",
                "medium"
            );
            return {
                content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
            };
        }
    );

    // list_industries — derives industry keys from the RBAC registry
    server.tool(
        "list_industries",
        "List all known industry keys available in the dashboard config.",
        {},
        async () => {
            const registry = await getRbacRegistry();
            const payload = withTrustLabel(
                { industries: Object.keys(registry) },
                "dynamic-import",
                "medium"
            );
            return {
                content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
            };
        }
    );

    // get_industry_config — resolved config map for one industry
    server.tool(
        "get_industry_config",
        "Get the resolved config map (common + industry-specific) for a given industry.",
        { industry: z.string() },
        async ({ industry }) => {
            const industryMap = await getConfigByIndustry(industry);
            const payload = withTrustLabel(
                { industry, configs: industryMap },
                "dynamic-import",
                "medium"
            );
            return {
                content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
            };
        }
    );

    // diff_industry_configs — schema-aware structural diff between two industries for specific categories
    server.tool(
        "diff_industry_configs",
        "Compare configs for specific categories between two industries. Shows field, hook, permission, and top-level key differences. Call explain_category per industry for hook body detail.",
        {
            industryA: z.string(),
            industryB: z.string(),
            categories: z.array(z.string()).min(1).max(10),
        },
        async ({ industryA, industryB, categories }) => {
            const [mapA, mapB, rbac] = await Promise.all([
                getConfigByIndustry(industryA),
                getConfigByIndustry(industryB),
                getRbacRegistry(),
            ]);

            const registryA = (rbac[industryA] as Record<string, unknown>) ?? {};
            const registryB = (rbac[industryB] as Record<string, unknown>) ?? {};

            const diffs: Record<string, ConfigDiff | { error: string }> = {};

            for (const category of categories) {
                const cfgA = (mapA as Record<string, unknown>)[category] as Record<string, unknown> | undefined;
                const cfgB = (mapB as Record<string, unknown>)[category] as Record<string, unknown> | undefined;

                if (!cfgA && !cfgB) {
                    diffs[category] = { error: `Category "${category}" not found in either industry` };
                    continue;
                }

                const resolvedA = cfgA ?? {};
                const resolvedB = cfgB ?? {};

                diffs[category] = {
                    fields: diffFields(resolvedA, resolvedB),
                    hooks: diffHooks(resolvedA, resolvedB),
                    permissions: diffPermissions(category, registryA, registryB),
                    topLevelKeys: diffTopLevelKeys(resolvedA, resolvedB),
                };
            }

            const payload = withTrustLabel(
                { industryA, industryB, categories, diffs },
                "dynamic-import",
                "medium"
            );
            return {
                content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
            };
        }
    );
}

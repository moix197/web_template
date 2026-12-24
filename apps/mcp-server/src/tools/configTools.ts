import { readFileSync } from "fs";
import { resolve } from "path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getConfigs, getConfigByIndustry, isProductCategory } from "../loaders/configLoader.js";
import { withTrustLabel } from "../utils/trustLabel.js";
import { getRbacRegistry } from "../resources/rbacResources.js";
import {
    categoryConfigMetaSchema,
    type Tier,
    type MetaSchemaKey,
} from "../data/categoryConfigMetaSchema.js";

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

    // -----------------------------------------------------------------------
    // get_config_api — returns the meta-schema contract for CategoryConfig
    // -----------------------------------------------------------------------
    server.tool(
        "get_config_api",
        "Get the CategoryConfig meta-schema contract. No args → full summary (all tiers/keys with counts). key → detail for one top-level key (sub-keys, hook enums, examples). tier → all keys in that tier.",
        {
            key: z.string().optional().describe("A top-level config key name (e.g. 'beforeNew', 'itemsTable')"),
            tier: z.enum(["core", "presentation", "lifecycle", "ui-extensions", "access-control", "rare"]).optional().describe("Filter by tier"),
        },
        async ({ key, tier }) => {
            if (key) {
                const entry = categoryConfigMetaSchema.keys.find((k) => k.name === key);
                if (!entry) {
                    return {
                        content: [{ type: "text", text: JSON.stringify({ error: `Unknown key "${key}". Use get_config_api with no args to list all keys.` }) }],
                    };
                }
                const hookEnum = categoryConfigMetaSchema.hookTypeEnums.find((h) => h.phase === key);
                const detail = { ...entry, hookTypes: hookEnum?.types ?? null };
                const payload = withTrustLabel(detail, "static-curated", "high");
                return {
                    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
                };
            }

            if (tier) {
                const keys = categoryConfigMetaSchema.keys.filter((k) => k.tier === tier);
                const payload = withTrustLabel({ tier, keys }, "static-curated", "high");
                return {
                    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
                };
            }

            // No args → summary: all keys grouped by tier, without full sub-key detail
            const summary = categoryConfigMetaSchema.tiers.map((t) => ({
                tier: t,
                keys: categoryConfigMetaSchema.keys
                    .filter((k) => k.tier === t)
                    .map(({ name, type, required, usedByCount, description }) => ({
                        name, type, required, usedByCount, description,
                    })),
            }));

            const payload = withTrustLabel(
                {
                    version: categoryConfigMetaSchema.version,
                    surveyDate: categoryConfigMetaSchema.surveyDate,
                    totalCategoryConfigs: categoryConfigMetaSchema.totalCategoryConfigs,
                    tierSummary: summary,
                    hookPhases: categoryConfigMetaSchema.hookTypeEnums.map((h) => h.phase),
                    registrationTouchpoints: categoryConfigMetaSchema.registrationTouchpoints.map((tp) => ({
                        id: tp.id,
                        filePath: tp.filePath,
                        description: tp.description,
                        required: tp.required,
                    })),
                },
                "static-curated",
                "high"
            );
            return {
                content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
            };
        }
    );

    // -----------------------------------------------------------------------
    // validate_config — validates a config category against the meta-schema
    // -----------------------------------------------------------------------

    // Resolve base path once — __dirname = apps/mcp-server/src/tools
    const BASE_APP_ROOT = resolve(__dirname, "../../../base-app/src");

    function readTouchpointFile(filePath: string): string {
        const absolute = resolve(__dirname, "../../../../", filePath);
        return readFileSync(absolute, "utf-8");
    }

    type CheckStatus = "ok" | "warning" | "error";

    interface CheckResult {
        status: CheckStatus;
        messages: string[];
    }

    function worstStatus(a: CheckStatus, b: CheckStatus): CheckStatus {
        const rank: Record<CheckStatus, number> = { ok: 0, warning: 1, error: 2 };
        return rank[a] >= rank[b] ? a : b;
    }

    function checkShape(cfg: Record<string, unknown>): CheckResult {
        const messages: string[] = [];
        let status: CheckStatus = "ok";

        // Core: data.name, data.singularName, data.pluralName
        const data = cfg.data as Record<string, unknown> | undefined;
        if (!data) {
            messages.push("error: missing top-level 'data' object");
            return { status: "error", messages };
        }
        for (const field of ["name", "singularName", "pluralName"]) {
            if (!data[field]) {
                messages.push(`error: missing data.${field}`);
                status = "error";
            }
        }

        // Presentation: warn if both forms AND itemsTable are absent
        if (!cfg.forms && !cfg.itemsTable) {
            messages.push("warning: both 'forms' and 'itemsTable' are absent — is this intentional? (legit for minimal configs like expensesModels)");
            status = worstStatus(status, "warning");
        }

        // Unknown top-level keys
        const knownKeys = new Set(categoryConfigMetaSchema.keys.map((k) => k.name));
        for (const key of Object.keys(cfg)) {
            if (!knownKeys.has(key)) {
                messages.push(`warning: unknown top-level key "${key}" — if intentional, add it to categoryConfigMetaSchema.ts`);
                status = worstStatus(status, "warning");
            }
        }

        if (messages.length === 0) messages.push("all shape checks passed");
        return { status, messages };
    }

    function checkSubKeys(cfg: Record<string, unknown>): CheckResult {
        const messages: string[] = [];
        let status: CheckStatus = "ok";

        // Validate data.* sub-keys
        const dataSchema = categoryConfigMetaSchema.keys.find((k) => k.name === "data");
        if (dataSchema?.subKeys && cfg.data && typeof cfg.data === "object") {
            const knownDataKeys = new Set(dataSchema.subKeys.map((sk) => sk.name));
            for (const key of Object.keys(cfg.data as Record<string, unknown>)) {
                if (!knownDataKeys.has(key)) {
                    messages.push(`warning: unknown data sub-key "${key}" — if intentional, add it to the data.subKeys in categoryConfigMetaSchema.ts`);
                    status = worstStatus(status, "warning");
                }
            }
        }

        // Validate lifecycle hook types
        for (const hookEnum of categoryConfigMetaSchema.hookTypeEnums) {
            const phaseHooks = cfg[hookEnum.phase];
            if (!Array.isArray(phaseHooks)) continue;
            const hookArray: unknown[] = phaseHooks;

            const validTypes = new Set(hookEnum.types.map((t) => t.name));
            for (const hook of hookArray) {
                const hookType = (hook as { type?: string } | null | undefined)?.type;
                if (hookType && !validTypes.has(hookType)) {
                    messages.push(
                        `warning: unknown hook type "${hookType}" in ${hookEnum.phase} — valid types: ${[...validTypes].join(", ")}`
                    );
                    status = worstStatus(status, "warning");
                }
            }
        }

        if (messages.length === 0) messages.push("all sub-key checks passed");
        return { status, messages };
    }

    function checkRegistrations(category: string): CheckResult {
        if (isProductCategory(category)) {
            return { status: "ok", messages: ["a category of the app's own industries: packages/product registers it, and startup checks it"] };
        }
        const messages: string[] = [];
        let status: CheckStatus = "ok";

        for (const tp of categoryConfigMetaSchema.registrationTouchpoints) {
            // models.ts is optional — skip unless there's a clear signal
            if (tp.id === "models") continue;

            try {
                const content = readTouchpointFile(tp.filePath);
                const pattern = tp.grepPattern(category);
                if (!content.includes(pattern)) {
                    messages.push(
                        `error: category "${category}" not registered in ${tp.filePath}\nfix: ${tp.fixSuggestion(category)}`
                    );
                    status = "error";
                }
            } catch {
                messages.push(`warning: could not read ${tp.filePath} — skipping registration check`);
                status = worstStatus(status, "warning");
            }
        }

        if (messages.length === 0) messages.push("all registration checks passed");
        return { status, messages };
    }

    server.tool(
        "validate_config",
        "Validate a config category against the meta-schema. Checks shape (required keys), sub-keys (data fields, hook types), and registration (configs.ts, DashboardContext.tsx, registry.ts). Returns errors/warnings with fix suggestions.",
        { category: z.string().describe("The config category name to validate (e.g. 'addons', 'contacts')") },
        async ({ category }) => {
            const configs = await getConfigs();
            const cfg = configs[category] as Record<string, unknown> | undefined;
            if (!cfg) {
                return {
                    content: [{
                        type: "text",
                        text: JSON.stringify({
                            error: `Category "${category}" not found in loaded configs. Check that it exists in basicConfigs in configs.ts.`,
                        }),
                    }],
                };
            }

            const shape = checkShape(cfg);
            const subKeys = checkSubKeys(cfg);
            const registrations = checkRegistrations(category);

            const overallStatus: CheckStatus = [shape.status, subKeys.status, registrations.status]
                .reduce(worstStatus, "ok" as CheckStatus);

            const errors = [shape, subKeys, registrations]
                .flatMap((c) => c.messages)
                .filter((m) => m.startsWith("error:")).length;
            const warnings = [shape, subKeys, registrations]
                .flatMap((c) => c.messages)
                .filter((m) => m.startsWith("warning:")).length;

            const result = {
                category,
                shape: "category" as const,
                overallStatus,
                checks: { shape, subKeys, registrations },
                summary: { errors, warnings },
            };

            const payload = withTrustLabel(result, "static-curated", "high");
            return {
                content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
            };
        }
    );
}

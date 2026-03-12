import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getConfigs, getConfigByIndustry } from "../loaders/configLoader.js";
import { withTrustLabel } from "../utils/trustLabel.js";
import { getRbacRegistry } from "../resources/rbacResources.js";

function summarizeConfig(name: string, cfg: Record<string, unknown>) {
    const forms = cfg.forms as Record<string, unknown> | undefined;
    const hooks = cfg.hooks as Record<string, unknown> | undefined;
    const visibility = cfg.visibility as unknown | undefined;

    return {
        name,
        model: (cfg.data as Record<string, unknown> | undefined)?.model ?? name,
        formCount: forms ? Object.keys(forms).length : 0,
        hookCount: hooks
            ? Object.values(hooks).reduce(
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
}

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getConfigs } from "../loaders/configLoader.js";
import { getModelSchema } from "../loaders/modelParser.js";
import { getRbacRegistry } from "../resources/rbacResources.js";

type Completeness = "complete" | "partial" | "minimal";

function deriveCompleteness(hasSchema: boolean, hasLifecycle: boolean, hasRbac: boolean): Completeness {
    const count = [hasSchema, hasLifecycle, hasRbac].filter(Boolean).length;
    if (count === 3) return "complete";
    if (count >= 1) return "partial";
    return "minimal";
}

function buildSummary(
    category: string,
    hasSchema: boolean,
    hasLifecycle: boolean,
    hasRbac: boolean,
    lifecycle: Record<string, unknown>
): string {
    const parts: string[] = [`The "${category}" category`];

    if (hasSchema) {
        parts.push("has an AST-parsed Mongoose schema");
    } else {
        parts.push("has no directly linked Mongoose model");
    }

    if (hasLifecycle) {
        const phases = Object.keys(lifecycle).join(", ");
        parts.push(`and uses lifecycle hooks (${phases})`);
    }

    if (hasRbac) {
        parts.push(". RBAC permissions are configured for this industry.");
    } else {
        parts.push(". No RBAC entry was found for this category.");
    }

    return parts.join(" ") + ".";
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

export function registerExplainTools(server: McpServer): void {
    server.tool(
        "explain_category",
        "Synthesize a full explanation of a config category: schema, lifecycle hooks, RBAC permissions, and a human-readable summary.",
        { category: z.string() },
        async ({ category }) => {
            const [configs, registry] = await Promise.all([getConfigs(), getRbacRegistry()]);

            const cfg = configs[category] as Record<string, unknown> | undefined;
            const lifecycle = cfg ? extractLifecycle(cfg) : {};
            const hasLifecycle = Object.keys(lifecycle).length > 0;

            // Attempt to find schema by matching category to a model name
            const schema = await getModelSchema(category);
            const hasSchema = schema !== null;

            // Check RBAC for any permissions referencing this category
            const rbacPermissions = findRbacPermissions(category, registry);
            const hasRbac = rbacPermissions !== null;

            const completeness = deriveCompleteness(hasSchema, hasLifecycle, hasRbac);
            const summary = buildSummary(category, hasSchema, hasLifecycle, hasRbac, lifecycle);

            const result = {
                category,
                schema: schema !== null
                    ? { fields: schema.fields, indexes: schema.indexes }
                    : null,
                lifecycle: hasLifecycle ? lifecycle : {},
                rbac: { permissions: rbacPermissions ?? {} },
                summary,
                dataQuality: {
                    hasSchema,
                    hasLifecycle,
                    hasRbac,
                    completeness,
                },
                _meta: {
                    sourceType: "dynamic-import",
                    confidence: "medium",
                    generatedAt: new Date().toISOString(),
                },
            };

            return {
                content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
            };
        }
    );
}

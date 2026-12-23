import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getConfigs } from "../loaders/configLoader.js";
import { listModelNames } from "../loaders/modelParser.js";
import { getRbacRegistry } from "../resources/rbacResources.js";
import { withTrustLabel } from "../utils/trustLabel.js";

interface SearchSnippet {
    category: string;
    path: string;
    match: string;
    score: number;
}

function walkObject(
    obj: unknown,
    path: string,
    query: string,
    category: string,
    results: SearchSnippet[]
): void {
    if (obj === null || obj === undefined) return;

    if (typeof obj === "string" || typeof obj === "number" || typeof obj === "boolean") {
        const strVal = String(obj);
        if (strVal.toLowerCase().includes(query.toLowerCase())) {
            // Score: higher if query appears in a field name within path
            const pathLower = path.toLowerCase();
            const queryLower = query.toLowerCase();
            let score = 1;
            if (pathLower.includes(queryLower)) score += 2;
            if (pathLower.split(".").at(-1)?.includes(queryLower)) score += 1;

            results.push({ category, path, match: strVal.slice(0, 200), score });
        }
        return;
    }

    if (Array.isArray(obj)) {
        obj.forEach((item: unknown, i) => walkObject(item, `${path}[${i}]`, query, category, results));
        return;
    }

    if (typeof obj === "object") {
        for (const key of Object.keys(obj as Record<string, unknown>)) {
            const childPath = path ? `${path}.${key}` : key;
            // Extra score boost if the key itself matches
            walkObject((obj as Record<string, unknown>)[key], childPath, query, category, results);
        }
    }
}

export function registerSearchTools(server: McpServer): void {
    server.tool(
        "search_configs",
        "Search all config categories for a query string. Returns ranked snippets with category, path, match, and score.",
        { query: z.string(), scope: z.string().optional() },
        async ({ query, scope }) => {
            const configs = await getConfigs();
            const results: SearchSnippet[] = [];

            const categories = scope
                ? Object.keys(configs).filter((k) => k === scope)
                : Object.keys(configs);

            for (const category of categories) {
                walkObject(configs[category], "", query, category, results);
            }

            // Deduplicate by path and keep highest score
            const seen = new Map<string, SearchSnippet>();
            for (const r of results) {
                const key = `${r.category}::${r.path}`;
                const existing = seen.get(key);
                if (!existing || r.score > existing.score) {
                    seen.set(key, r);
                }
            }

            const ranked = Array.from(seen.values()).sort((a, b) => b.score - a.score).slice(0, 50);
            const payload = withTrustLabel({ query, results: ranked }, "dynamic-import", "medium");
            return {
                content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
            };
        }
    );

    server.tool(
        "find_owner",
        "Find where a symbol (category name, model name, RBAC key) is authoritative. Returns type, name, and location.",
        { symbol: z.string() },
        async ({ symbol }) => {
            const sym = symbol.toLowerCase();

            // Check config categories
            const configs = await getConfigs();
            for (const category of Object.keys(configs)) {
                if (category.toLowerCase() === sym) {
                    const payload = withTrustLabel(
                        { found: true, type: "config", name: category, location: "apps/base-app/src/data/config/configs" },
                        "dynamic-import",
                        "medium"
                    );
                    return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] };
                }
            }

            // Check model names
            const modelNames = await listModelNames();
            for (const modelName of modelNames) {
                if (modelName.toLowerCase() === sym) {
                    const payload = withTrustLabel(
                        { found: true, type: "model", name: modelName, location: "apps/base-app/src/data/models" },
                        "ast-parsed",
                        "high"
                    );
                    return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] };
                }
            }

            // Check RBAC registry keys
            const rbac = await getRbacRegistry();
            for (const key of Object.keys(rbac)) {
                if (key.toLowerCase() === sym) {
                    const payload = withTrustLabel(
                        { found: true, type: "rbac", name: key, location: "apps/base-app/src/data/roles/registry" },
                        "dynamic-import",
                        "medium"
                    );
                    return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] };
                }
            }

            const payload = withTrustLabel({ found: false, symbol }, "dynamic-import", "medium");
            return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] };
        }
    );
}

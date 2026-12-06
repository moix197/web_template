import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod/v3";
import { withTrustLabel } from "../utils/trustLabel.js";
import {
    getPackageRegistry,
    getPackageExports,
    getComponentProps,
} from "../loaders/packageLoader.js";

// ---------------------------------------------------------------------------
// search_helpers normalization
// Apply to both query and export names before matching.
// ---------------------------------------------------------------------------

function normalizeForSearch(s: string): string {
    return s
        .toLowerCase()
        .replace(/([a-z])([A-Z])/g, "$1 $2")  // camelCase split: getByPath → get by path
        .replace(/[_-]/g, " ")                  // underscores/hyphens to space
        .replace(/\s+/g, " ")                   // collapse whitespace
        .trim();
}

// ---------------------------------------------------------------------------
// Tool registration
// ---------------------------------------------------------------------------

export function registerPackageTools(server: McpServer): void {
    // -------------------------------------------------------------------------
    // list_packages — no args. All packages from registry.
    // -------------------------------------------------------------------------
    server.tool(
        "list_packages",
        "List all @moix197/* packages with name, category, and description. Use this to find the right package before importing.",
        {},
        async () => {
            const packages = getPackageRegistry();
            const payload = withTrustLabel(
                { packages, totalCount: packages.length },
                "static-curated",
                "high"
            );
            return {
                content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
            };
        }
    );

    // -------------------------------------------------------------------------
    // search_helpers — normalized search on @moix197/helpers exports.
    // Scoring: +3 exact name match, +2 substring of normalized name, +1 in description.
    // Returns top 15 only.
    // -------------------------------------------------------------------------
    server.tool(
        "search_helpers",
        "Search @moix197/helpers exports by name. Normalizes camelCase, underscores, and hyphens before matching. Always call this before writing any utility function.",
        { query: z.string().min(1) },
        async ({ query }) => {
            const result = getPackageExports("helpers");
            const normalizedQuery = normalizeForSearch(query);

            const scored = result.exports
                .map((exp) => {
                    const normalizedName = normalizeForSearch(exp.name);
                    let score = 0;

                    if (normalizedName === normalizedQuery) {
                        score += 3;  // exact match
                    } else if (normalizedName.includes(normalizedQuery)) {
                        score += 2;  // substring of normalized name
                    }

                    // +1 if query appears in signature param names or return type (acts as "description")
                    if (exp.signature) {
                        const sigText = [
                            ...exp.signature.params.map((p) => normalizeForSearch(p.name)),
                            normalizeForSearch(exp.signature.returnType),
                        ].join(" ");
                        if (sigText.includes(normalizedQuery)) {
                            score += 1;
                        }
                    }

                    return { score, export: exp };
                })
                .filter(({ score }) => score > 0)
                .sort((a, b) => b.score - a.score)
                .slice(0, 15)
                .map(({ export: exp }) => exp);

            const payload = withTrustLabel(
                {
                    query,
                    results: scored,
                    totalMatches: scored.length,
                    note: scored.length === 0
                        ? "No matches found. Try broader terms or check packages://helpers for the full list."
                        : undefined,
                },
                "ast-parsed",
                "high"
            );

            return {
                content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
            };
        }
    );

    // -------------------------------------------------------------------------
    // get_component_api — prop interface for a named component in @moix197/base-ui.
    // Returns COMPONENT_NOT_FOUND with shadcn note if not found in first-party exports.
    // -------------------------------------------------------------------------
    server.tool(
        "get_component_api",
        "Get the prop interface for a component in @moix197/base-ui. Returns COMPONENT_NOT_FOUND if missing — check shadcn MCP tools for shadcn primitives.",
        { component: z.string().min(1) },
        async ({ component }) => {
            const props = getComponentProps("base-ui", component);

            if (props === null) {
                // Check whether it exists in shadcn group to give a more specific message
                const allExports = getPackageExports("base-ui", { group: "all" });
                const inShadcn = allExports.exports.some((e) => e.name === component);

                const payload = withTrustLabel(
                    {
                        component,
                        error: inShadcn
                            ? `COMPONENT_NOT_FOUND: "${component}" is a shadcn primitive re-exported from @moix197/base-ui. Use the shadcn MCP tools (mcp__shadcn__view_items_in_registries) to get its API.`
                            : `COMPONENT_NOT_FOUND: "${component}" not found in @moix197/base-ui. Verify the name with packages://base-ui/components or use the shadcn MCP tools for shadcn primitives.`,
                    },
                    "ast-parsed",
                    "high"
                );

                return {
                    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
                };
            }

            const payload = withTrustLabel(
                { component, package: "@moix197/base-ui", props },
                "ast-parsed",
                "high"
            );

            return {
                content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
            };
        }
    );
}

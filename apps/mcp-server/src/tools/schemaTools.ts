import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod/v3";
import { getModelSchema } from "../loaders/modelParser.js";
import { cacheManager } from "../cache/cacheManager.js";
import { withTrustLabel } from "../utils/trustLabel.js";

export function registerSchemaTools(server: McpServer): void {
    server.tool(
        "get_schema",
        "Get the AST-parsed Mongoose schema for a model. Returns fields, indexes, and _meta with sourceType: ast-parsed.",
        { model: z.string() },
        async ({ model }) => {
            const schema = await getModelSchema(model);
            if (!schema) {
                return {
                    content: [
                        { type: "text", text: JSON.stringify({ error: `Model "${model}" not found` }) },
                    ],
                };
            }
            const payload = withTrustLabel(
                { modelName: schema.modelName, fields: schema.fields, indexes: schema.indexes, methods: schema.methods },
                "ast-parsed",
                "high"
            );
            return {
                content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
            };
        }
    );

    server.tool(
        "cache_bust",
        "Clear all cached data (configs, RBAC, model schemas). Useful after code changes.",
        {},
        async () => {
            cacheManager.bust();
            return {
                content: [{ type: "text", text: JSON.stringify({ ok: true, message: "Cache cleared" }) }],
            };
        }
    );
}

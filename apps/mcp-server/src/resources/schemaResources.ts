import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getModelSchema, listModelNames } from "../loaders/modelParser.js";
import { withTrustLabel } from "../utils/trustLabel.js";

export function registerSchemaResources(server: McpServer): void {
    // List all known model names
    server.resource("schema-models", "schema://models", async (_uri) => {
        const names = await listModelNames();
        const payload = withTrustLabel({ models: names }, "ast-parsed", "high");
        return {
            contents: [
                {
                    uri: "schema://models",
                    text: JSON.stringify(payload, null, 2),
                    mimeType: "application/json",
                },
            ],
        };
    });

    // Full parsed schema for a single model
    server.resource(
        "schema-model",
        new ResourceTemplate("schema://model/{name}", { list: undefined }),
        async (_uri, params) => {
            const name = params.name as string;
            const schema = await getModelSchema(name);
            if (!schema) {
                return {
                    contents: [
                        {
                            uri: `schema://model/${name}`,
                            text: JSON.stringify({ error: `Model "${name}" not found` }),
                            mimeType: "application/json",
                        },
                    ],
                };
            }
            // schema already has _meta from modelParser, wrap with withTrustLabel for consistency
            const payload = withTrustLabel(
                { modelName: schema.modelName, fields: schema.fields, indexes: schema.indexes, methods: schema.methods },
                "ast-parsed",
                "high"
            );
            return {
                contents: [
                    {
                        uri: `schema://model/${name}`,
                        text: JSON.stringify(payload, null, 2),
                        mimeType: "application/json",
                    },
                ],
            };
        }
    );
}

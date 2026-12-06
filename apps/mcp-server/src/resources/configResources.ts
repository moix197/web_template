import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getConfigs, getConfigByIndustry } from "../loaders/configLoader.js";
import { withTrustLabel } from "../utils/trustLabel.js";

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

function extractLifecycle(cfg: Record<string, unknown>) {
    return (cfg.hooks as Record<string, unknown>) ?? {};
}

export function registerConfigResources(server: McpServer): void {
    // List all category names
    server.resource("config-categories", "config://categories", async (_uri) => {
        const configs = await getConfigs();
        const payload = withTrustLabel(
            { categories: Object.keys(configs) },
            "dynamic-import",
            "medium"
        );
        return {
            contents: [{ uri: "config://categories", text: JSON.stringify(payload, null, 2), mimeType: "application/json" }],
        };
    });

    // Summary view for a specific category
    server.resource(
        "config-category-summary",
        new ResourceTemplate("config://category/{name}", { list: undefined }),
        async (_uri, params) => {
            const name = params.name as string;
            const configs = await getConfigs();
            const cfg = configs[name] as Record<string, unknown> | undefined;
            if (!cfg) {
                return {
                    contents: [{ uri: `config://category/${name}`, text: JSON.stringify({ error: `Category "${name}" not found` }), mimeType: "application/json" }],
                };
            }
            const payload = withTrustLabel(summarizeConfig(name, cfg), "dynamic-import", "medium");
            return {
                contents: [{ uri: `config://category/${name}`, text: JSON.stringify(payload, null, 2), mimeType: "application/json" }],
            };
        }
    );

    // Full raw config for a category
    server.resource(
        "config-category-raw",
        new ResourceTemplate("config://category/{name}/raw", { list: undefined }),
        async (_uri, params) => {
            const name = params.name as string;
            const configs = await getConfigs();
            const cfg = configs[name] as Record<string, unknown> | undefined;
            if (!cfg) {
                return {
                    contents: [{ uri: `config://category/${name}/raw`, text: JSON.stringify({ error: `Category "${name}" not found` }), mimeType: "application/json" }],
                };
            }
            const payload = withTrustLabel({ name, config: cfg }, "dynamic-import", "medium");
            return {
                contents: [{ uri: `config://category/${name}/raw`, text: JSON.stringify(payload, null, 2), mimeType: "application/json" }],
            };
        }
    );

    // Lifecycle hooks only
    server.resource(
        "config-lifecycle",
        new ResourceTemplate("config://lifecycle/{name}", { list: undefined }),
        async (_uri, params) => {
            const name = params.name as string;
            const configs = await getConfigs();
            const cfg = configs[name] as Record<string, unknown> | undefined;
            if (!cfg) {
                return {
                    contents: [{ uri: `config://lifecycle/${name}`, text: JSON.stringify({ error: `Category "${name}" not found` }), mimeType: "application/json" }],
                };
            }
            const payload = withTrustLabel(
                { name, hooks: extractLifecycle(cfg) },
                "dynamic-import",
                "medium"
            );
            return {
                contents: [{ uri: `config://lifecycle/${name}`, text: JSON.stringify(payload, null, 2), mimeType: "application/json" }],
            };
        }
    );
}

export { getConfigByIndustry };

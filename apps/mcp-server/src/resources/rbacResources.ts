import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { cacheManager } from "../cache/cacheManager.js";
import { sanitize } from "../utils/sanitize.js";
import { withTrustLabel } from "../utils/trustLabel.js";
import { resolve } from "path";

const REGISTRY_PATH = resolve(__dirname, "../../../base-app/src/data/roles/registry");

// eslint-disable-next-line @typescript-eslint/no-require-imports
const _require = require as NodeRequire;

async function getRbacRegistry(): Promise<Record<string, unknown>> {
    const cached = cacheManager.get<Record<string, unknown>>("rbac");
    if (cached) return cached;

    const { industryRoleRegistry } = _require(REGISTRY_PATH) as {
        industryRoleRegistry: unknown;
    };
    const sanitized = sanitize(industryRoleRegistry) as Record<string, unknown>;
    cacheManager.set("rbac", sanitized);
    return sanitized;
}

export function registerRbacResources(server: McpServer): void {
    // Full registry
    server.resource("rbac-registry", "rbac://registry", async (_uri) => {
        const registry = await getRbacRegistry();
        const payload = withTrustLabel({ registry }, "dynamic-import", "medium");
        return {
            contents: [{ uri: "rbac://registry", text: JSON.stringify(payload, null, 2), mimeType: "application/json" }],
        };
    });

    // Single industry roles + permissions
    server.resource(
        "rbac-industry",
        new ResourceTemplate("rbac://industry/{industry}", { list: undefined }),
        async (_uri, params) => {
            const industry = params.industry as string;
            const registry = await getRbacRegistry();
            const industryRoles = registry[industry];
            if (!industryRoles) {
                return {
                    contents: [{ uri: `rbac://industry/${industry}`, text: JSON.stringify({ error: `Industry "${industry}" not found in RBAC registry` }), mimeType: "application/json" }],
                };
            }
            const payload = withTrustLabel({ industry, roles: industryRoles }, "dynamic-import", "medium");
            return {
                contents: [{ uri: `rbac://industry/${industry}`, text: JSON.stringify(payload, null, 2), mimeType: "application/json" }],
            };
        }
    );
}

export { getRbacRegistry };

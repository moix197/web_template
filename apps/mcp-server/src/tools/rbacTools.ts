import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod/v3";
import { getRbacRegistry } from "../resources/rbacResources.js";
import { withTrustLabel } from "../utils/trustLabel.js";

export function registerRbacTools(server: McpServer): void {
    server.tool(
        "get_rbac",
        "Get RBAC roles and permissions. If industry is provided, returns only that industry's roles.",
        { industry: z.string().optional() },
        async ({ industry }) => {
            const registry = await getRbacRegistry();

            if (industry) {
                const industryRoles = registry[industry];
                if (!industryRoles) {
                    return {
                        content: [
                            {
                                type: "text",
                                text: JSON.stringify({ error: `Industry "${industry}" not found in RBAC registry` }),
                            },
                        ],
                    };
                }
                const payload = withTrustLabel(
                    { industry, roles: industryRoles },
                    "dynamic-import",
                    "medium"
                );
                return {
                    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
                };
            }

            const payload = withTrustLabel({ registry }, "dynamic-import", "medium");
            return {
                content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
            };
        }
    );
}

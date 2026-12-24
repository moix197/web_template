import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerConfigResources } from "./resources/configResources.js";
import { registerRbacResources } from "./resources/rbacResources.js";
import { registerSchemaResources } from "./resources/schemaResources.js";
import { registerPackageResources } from "./resources/packageResources.js";
import { registerTenantResources } from "./resources/tenantResources.js";
import { registerEnvResources } from "./resources/envResources.js";
import { registerConfigTools } from "./tools/configTools.js";
import { registerRbacTools } from "./tools/rbacTools.js";
import { registerSchemaTools } from "./tools/schemaTools.js";
import { registerSearchTools } from "./tools/searchTools.js";
import { registerExplainTools } from "./tools/explainTools.js";
import { registerPackageTools } from "./tools/packageTools.js";

/** One instance serves one transport: stdio creates one, http one per request. */
export function createServer(): McpServer {
    const server = new McpServer({
        name: "web-template",
        version: "1.1.0",
    });

    registerConfigResources(server);
    registerRbacResources(server);
    registerSchemaResources(server);
    registerPackageResources(server);
    registerTenantResources(server);
    registerEnvResources(server);
    registerConfigTools(server);
    registerRbacTools(server);
    registerSchemaTools(server);
    registerSearchTools(server);
    registerExplainTools(server);
    registerPackageTools(server);

    return server;
}

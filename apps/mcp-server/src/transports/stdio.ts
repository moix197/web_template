import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { server } from "../server.js";

export async function startStdio(): Promise<void> {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("[MCP] stdio transport started");
}

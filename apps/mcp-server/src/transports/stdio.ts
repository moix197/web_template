import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "../server.js";

export async function startStdio(): Promise<void> {
    const transport = new StdioServerTransport();
    await createServer().connect(transport);
    console.error("[MCP] stdio transport started");
}

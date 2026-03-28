import http from "http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { server } from "../server.js";

export async function startHttp(): Promise<void> {
    const port = Number(process.env.MCP_PORT || 5050);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });

    const httpServer = http.createServer((req, res) => {
        if (req.method === "GET" && req.url === "/health") {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true }));
            return;
        }
        transport.handleRequest(req, res);
    });

    await server.connect(transport);

    httpServer.listen(port, () => {
        console.error(`[MCP] http transport started on :${port}`);
    });
}

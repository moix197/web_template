import http from "http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { server } from "../server.js";

export interface HttpListenConfig {
    readonly host: string;
    readonly port: number;
}

/** Defaults to loopback: the HTTP transport has no authentication. */
export function resolveHttpListenConfig(env: NodeJS.ProcessEnv): HttpListenConfig {
    return {
        host: env.MCP_HOST || "127.0.0.1",
        port: Number(env.MCP_PORT || 5050),
    };
}

export async function startHttp(): Promise<void> {
    const { host, port } = resolveHttpListenConfig(process.env);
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

    httpServer.listen(port, host, () => {
        console.error(`[MCP] http transport started on ${host}:${port}`);
    });
}

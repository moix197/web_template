import http from "http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer } from "../server.js";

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

/** The SDK refuses to reuse a stateless transport, so every request gets its own. */
async function handleMcpRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const server = createServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => void server.close());
    await server.connect(transport);
    await transport.handleRequest(req, res);
}

export function createHttpServer(): http.Server {
    return http.createServer((req, res) => {
        if (req.method === "GET" && req.url === "/health") {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true }));
            return;
        }
        handleMcpRequest(req, res).catch((err: unknown) => {
            console.error("[MCP] http request failed:", err);
            if (!res.headersSent) res.writeHead(500);
            res.end();
        });
    });
}

export async function startHttp(): Promise<void> {
    const { host, port } = resolveHttpListenConfig(process.env);
    createHttpServer().listen(port, host, () => {
        console.error(`[MCP] http transport started on ${host}:${port}`);
    });
}

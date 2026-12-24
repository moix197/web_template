import { config } from "dotenv";
import { resolve } from "path";

const NODE_ENV = process.env.NODE_ENV || "development";

if (NODE_ENV === "development" || NODE_ENV === "local") {
    config({ path: resolve(__dirname, "../../../apps/base-app/.env.local"), quiet: true });
    console.error("[MCP] Loading env from apps/base-app/.env.local");
} else {
    console.error("[MCP] Using environment variables from process.env");
}

const MCP_TRANSPORT = process.env.MCP_TRANSPORT || "stdio";

async function main() {
    if (MCP_TRANSPORT === "http") {
        const { startHttp } = await import("./transports/http.js");
        await startHttp();
    } else {
        const { startStdio } = await import("./transports/stdio.js");
        await startStdio();
    }
}

main().catch((err: unknown) => {
    console.error("[MCP] Fatal error:", err);
    process.exit(1);
});

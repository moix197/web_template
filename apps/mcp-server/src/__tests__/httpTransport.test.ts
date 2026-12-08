import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolveHttpListenConfig } from "../transports/http.js";

describe("resolveHttpListenConfig", () => {
    it("defaults to loopback and 5050", () => {
        expect(resolveHttpListenConfig({})).toEqual({ host: "127.0.0.1", port: 5050 });
    });

    it("honours MCP_HOST and MCP_PORT overrides", () => {
        expect(resolveHttpListenConfig({ MCP_HOST: "0.0.0.0", MCP_PORT: "6000" })).toEqual({
            host: "0.0.0.0",
            port: 6000,
        });
    });

    it("treats an empty MCP_HOST as the default", () => {
        expect(resolveHttpListenConfig({ MCP_HOST: "" }).host).toBe("127.0.0.1");
    });
});

// The docker image runs the http transport: loopback inside the container is
// unreachable through the published port, so compose must bind 0.0.0.0 there
// and publish only on the host loopback (the transport is unauthenticated).
describe("docker-compose.mcp.yml", () => {
    const compose = readFileSync(fileURLToPath(new URL("../../../../docker-compose.mcp.yml", import.meta.url)), "utf8");

    it("binds all interfaces inside the container", () => {
        expect(compose).toMatch(/^\s+MCP_HOST:\s*["']?0\.0\.0\.0["']?\s*$/m);
        expect(resolveHttpListenConfig({ MCP_HOST: "0.0.0.0" }).host).toBe("0.0.0.0");
    });

    it("publishes the port on the host loopback only", () => {
        const published = [...compose.matchAll(/^\s+-\s*["']?([\d.:]+)["']?\s*$/gm)].map((m) => m[1]);
        expect(published).toEqual(["127.0.0.1:5050:5050"]);
    });
});

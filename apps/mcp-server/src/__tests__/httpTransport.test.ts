import { describe, it, expect } from "vitest";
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

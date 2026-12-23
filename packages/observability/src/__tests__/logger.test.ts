import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock @moix197/next-server BEFORE importing the logger so the logger module
// captures the mock when it first imports tryGetRequestContext.
vi.mock("@moix197/next-server", () => ({
    tryGetRequestContext: vi.fn(),
}));

import { tryGetRequestContext } from "@moix197/next-server";
import { logger } from "../logger";

const mockTryGet = tryGetRequestContext as ReturnType<typeof vi.fn>;

function parseLine(line: string): Record<string, unknown> {
    return JSON.parse(line.trim());
}

describe("logger — level gating", () => {
    let stdoutSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        vi.stubEnv("LOG_LEVEL", "info");
        vi.stubEnv("NODE_ENV", "test");
        mockTryGet.mockReturnValue(undefined);
        stdoutSpy = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    });

    afterEach(() => {
        stdoutSpy.mockRestore();
        vi.unstubAllEnvs();
        mockTryGet.mockReset();
    });

    it("suppresses debug messages when level is info", () => {
        logger.debug("should be suppressed");
        expect(stdoutSpy).not.toHaveBeenCalled();
    });

    it("emits info messages when level is info", () => {
        logger.info("hello");
        expect(stdoutSpy).toHaveBeenCalledTimes(1);
    });

    it("emits warn messages when level is info", () => {
        logger.warn("warning");
        expect(stdoutSpy).toHaveBeenCalledTimes(1);
    });

    it("emits error messages when level is info", () => {
        logger.error("error");
        expect(stdoutSpy).toHaveBeenCalledTimes(1);
    });

    it("does not call process.stdout.write when level is below threshold", () => {
        vi.stubEnv("LOG_LEVEL", "warn");
        logger.info("suppressed");
        expect(stdoutSpy).not.toHaveBeenCalled();
    });
});

describe("logger — JSON output shape", () => {
    let stdoutSpy: ReturnType<typeof vi.spyOn>;
    let capturedLines: string[];

    beforeEach(() => {
        vi.stubEnv("LOG_LEVEL", "debug");
        vi.stubEnv("NODE_ENV", "test");
        mockTryGet.mockReturnValue(undefined);
        capturedLines = [];
        stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
            capturedLines.push(typeof chunk === "string" ? chunk : chunk.toString());
            return true;
        });
    });

    afterEach(() => {
        stdoutSpy.mockRestore();
        vi.unstubAllEnvs();
        mockTryGet.mockReset();
    });

    it("emits valid JSON terminated by a newline", () => {
        logger.info("test message");
        expect(capturedLines).toHaveLength(1);
        expect(capturedLines[0]).toMatch(/\n$/);
        expect(() => JSON.parse(capturedLines[0]!.trim())).not.toThrow();
    });

    it("JSON entry contains level, message, and timestamp", () => {
        logger.info("hello world");
        const entry = parseLine(capturedLines[0]!);
        expect(entry["level"]).toBe("info");
        expect(entry["message"]).toBe("hello world");
        expect(typeof entry["timestamp"]).toBe("string");
    });

    it("JSON entry does NOT contain requestId or tenantId when no ALS context", () => {
        mockTryGet.mockReturnValue(undefined);
        logger.info("no context");
        const entry = parseLine(capturedLines[0]!);
        expect(Object.keys(entry)).not.toContain("requestId");
        expect(Object.keys(entry)).not.toContain("tenantId");
    });

    it("attaches meta fields to the JSON entry", () => {
        logger.info("with meta", { userId: "u1", action: "login" });
        const entry = parseLine(capturedLines[0]!);
        expect(entry["userId"]).toBe("u1");
        expect(entry["action"]).toBe("login");
    });

    it("log entry does NOT include route or routeConfig when called outside ALS scope", () => {
        logger.info("outside scope");
        const entry = parseLine(capturedLines[0]!);
        expect(Object.keys(entry)).not.toContain("route");
        expect(Object.keys(entry)).not.toContain("routeConfig");
    });
});

describe("logger — ALS context attachment (acid test)", () => {
    let stdoutSpy: ReturnType<typeof vi.spyOn>;
    let capturedLines: string[];

    beforeEach(() => {
        vi.stubEnv("LOG_LEVEL", "debug");
        vi.stubEnv("NODE_ENV", "test");
        capturedLines = [];
        stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
            capturedLines.push(typeof chunk === "string" ? chunk : chunk.toString());
            return true;
        });
    });

    afterEach(() => {
        stdoutSpy.mockRestore();
        vi.unstubAllEnvs();
        mockTryGet.mockReset();
    });

    it("attaches requestId and tenantId when context has both fields", () => {
        mockTryGet.mockReturnValue({
            requestId: "req-abc-123",
            tenantId: "tenant-xyz",
            method: "GET",
            req: {},
            body: null,
            searchParams: new URLSearchParams(),
            startedAt: Date.now(),
            state: new Map(),
        });

        logger.info("inside request scope");
        const entry = parseLine(capturedLines[0]!);

        // ALS acid test: the parsed JSON must contain the mocked requestId
        expect(entry["requestId"]).toBe("req-abc-123");
        expect(entry["tenantId"]).toBe("tenant-xyz");
    });

    it("omits tenantId KEY (not just value) when context has no tenantId", () => {
        mockTryGet.mockReturnValue({
            requestId: "req-no-tenant",
            // tenantId not present
            method: "GET",
            req: {},
            body: null,
            searchParams: new URLSearchParams(),
            startedAt: Date.now(),
            state: new Map(),
        });

        logger.info("no tenantId");
        const entry = parseLine(capturedLines[0]!);

        expect(entry["requestId"]).toBe("req-no-tenant");
        // Key must be absent, not just undefined
        expect(Object.keys(entry)).not.toContain("tenantId");
    });

    it("omits both requestId and tenantId keys when tryGetRequestContext returns undefined", () => {
        mockTryGet.mockReturnValue(undefined);

        logger.info("BullMQ worker context");
        const entry = parseLine(capturedLines[0]!);

        expect(Object.keys(entry)).not.toContain("requestId");
        expect(Object.keys(entry)).not.toContain("tenantId");
    });
});

describe("logger — pretty format in development", () => {
    let stdoutSpy: ReturnType<typeof vi.spyOn>;
    let capturedLines: string[];

    beforeEach(() => {
        vi.stubEnv("LOG_LEVEL", "debug");
        vi.stubEnv("NODE_ENV", "development");
        mockTryGet.mockReturnValue(undefined);
        capturedLines = [];
        stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
            capturedLines.push(typeof chunk === "string" ? chunk : chunk.toString());
            return true;
        });
    });

    afterEach(() => {
        stdoutSpy.mockRestore();
        vi.unstubAllEnvs();
        mockTryGet.mockReset();
    });

    it("emits key=value format instead of JSON when NODE_ENV is development", () => {
        logger.info("dev message");
        expect(capturedLines).toHaveLength(1);
        // Should NOT be valid JSON
        expect(() => JSON.parse(capturedLines[0]!.trim())).toThrow();
        // Should contain [INFO] prefix
        expect(capturedLines[0]).toContain("[INFO]");
        expect(capturedLines[0]).toContain("dev message");
    });

    it("pretty format includes meta fields as key=value pairs", () => {
        logger.warn("check this", { code: "ERR_001" });
        expect(capturedLines[0]).toContain("[WARN]");
        expect(capturedLines[0]).toContain("code=ERR_001");
    });
});

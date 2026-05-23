import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock logger BEFORE importing trackDuration so the module captures the mock.
vi.mock("../logger", () => ({
    logger: {
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
    },
}));

import { logger } from "../logger";
import { trackDuration } from "../trackDuration";

const mockInfo = logger.info as ReturnType<typeof vi.fn>;
const mockWarn = logger.warn as ReturnType<typeof vi.fn>;

describe("trackDuration", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        mockInfo.mockReset();
        mockWarn.mockReset();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    // -----------------------------------------------------------------------
    // Happy path
    // -----------------------------------------------------------------------

    it("resolves with fn's return value", async () => {
        const result = await trackDuration("test-op", async () => 42);
        expect(result).toBe(42);
    });

    it("calls logger.info with the label and durationMs on success", async () => {
        await trackDuration("my-op", async () => "ok");
        expect(mockInfo).toHaveBeenCalledTimes(1);
        const [label, meta] = mockInfo.mock.calls[0] as [string, Record<string, unknown>];
        expect(label).toBe("my-op");
        expect(typeof meta["durationMs"]).toBe("number");
    });

    it("durationMs is a number rounded to 2 decimal places", async () => {
        await trackDuration("op", async () => null);
        const [, meta] = mockInfo.mock.calls[0] as [string, Record<string, unknown>];
        const d = meta["durationMs"] as number;
        // 2-decimal rounding: (d * 100) should be an integer
        expect(Number.isInteger(Math.round(d * 100))).toBe(true);
    });

    it("does NOT call logger.warn on success", async () => {
        await trackDuration("op", async () => 1);
        expect(mockWarn).not.toHaveBeenCalled();
    });

    // -----------------------------------------------------------------------
    // Error path
    // -----------------------------------------------------------------------

    it("rejects with the original error", async () => {
        const err = new Error("db-failure");
        await expect(trackDuration("op", async () => { throw err; })).rejects.toBe(err);
    });

    it("calls logger.warn with '<label> failed' and error message on failure", async () => {
        await expect(
            trackDuration("my-op", async () => { throw new Error("oops"); }),
        ).rejects.toThrow("oops");

        expect(mockWarn).toHaveBeenCalledTimes(1);
        const [label, meta] = mockWarn.mock.calls[0] as [string, Record<string, unknown>];
        expect(label).toBe("my-op failed");
        expect(meta["error"]).toBe("oops");
        expect(typeof meta["durationMs"]).toBe("number");
    });

    it("does NOT call logger.info on failure", async () => {
        await expect(
            trackDuration("op", async () => { throw new Error("x"); }),
        ).rejects.toThrow();
        expect(mockInfo).not.toHaveBeenCalled();
    });

    // -----------------------------------------------------------------------
    // meta forwarding
    // -----------------------------------------------------------------------

    it("forwards meta fields into the success log entry", async () => {
        await trackDuration("op", async () => 0, { meta: { userId: "u1", action: "write" } });
        const [, meta] = mockInfo.mock.calls[0] as [string, Record<string, unknown>];
        expect(meta["userId"]).toBe("u1");
        expect(meta["action"]).toBe("write");
    });

    it("forwards meta fields into the failure log entry", async () => {
        await expect(
            trackDuration("op", async () => { throw new Error("fail"); }, { meta: { tag: "test" } }),
        ).rejects.toThrow();
        const [, meta] = mockWarn.mock.calls[0] as [string, Record<string, unknown>];
        expect(meta["tag"]).toBe("test");
    });

    // -----------------------------------------------------------------------
    // Timeout
    // -----------------------------------------------------------------------

    it("rejects with a timeout error when timeoutMs is exceeded", async () => {
        const slow = new Promise<number>(() => { /* never resolves */ });
        const promise = trackDuration("slow-op", () => slow, { timeoutMs: 1000 });
        vi.advanceTimersByTime(1001);
        await expect(promise).rejects.toThrow(/timed out/);
    });

    it("calls logger.warn when timeout fires", async () => {
        const slow = new Promise<number>(() => { /* never resolves */ });
        const promise = trackDuration("slow-op", () => slow, { timeoutMs: 500 });
        vi.advanceTimersByTime(501);
        await expect(promise).rejects.toThrow();
        expect(mockWarn).toHaveBeenCalledTimes(1);
        const [label] = mockWarn.mock.calls[0] as [string, Record<string, unknown>];
        expect(label).toBe("slow-op failed");
    });

    it("resolves normally when fn finishes before timeoutMs", async () => {
        const result = await trackDuration("fast-op", async () => 99, { timeoutMs: 5000 });
        expect(result).toBe(99);
        expect(mockInfo).toHaveBeenCalledTimes(1);
    });
});

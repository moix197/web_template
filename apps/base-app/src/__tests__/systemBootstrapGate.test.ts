/**
 * Per-instance bootstrap gate: one in-flight run, a zero-query fast path
 * after success, bounded exponential backoff after failure, no work at build.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { onSystemBootstrapSuccess, resetSystemBootstrapGate, runBootstrapGate } from "@/lib/systemBootstrap";

beforeEach(() => {
    vi.useFakeTimers();
    resetSystemBootstrapGate();
    vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    resetSystemBootstrapGate();
});

describe("runBootstrapGate", () => {
    it("5 concurrent first calls share one core run", async () => {
        const core = vi.fn(async () => undefined);

        await Promise.all(Array.from({ length: 5 }, () => runBootstrapGate(core)));

        expect(core).toHaveBeenCalledTimes(1);
    });

    it("after success, 100 more calls never run the core again", async () => {
        const db = vi.fn();
        const core = vi.fn(async () => {
            db();
        });
        await runBootstrapGate(core);

        for (let i = 0; i < 100; i++) await runBootstrapGate(core);

        expect(core).toHaveBeenCalledTimes(1);
        expect(db).toHaveBeenCalledTimes(1);
    });

    it("rejects immediately inside the backoff window and retries after it", async () => {
        const core = vi.fn(async () => {
            throw new Error("boom");
        });

        await expect(runBootstrapGate(core)).rejects.toThrow("boom");
        expect(core).toHaveBeenCalledTimes(1);

        await expect(runBootstrapGate(core)).rejects.toThrow("boom");
        vi.advanceTimersByTime(999);
        await expect(runBootstrapGate(core)).rejects.toThrow("boom");
        expect(core).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(1);
        await expect(runBootstrapGate(core)).rejects.toThrow("boom");
        expect(core).toHaveBeenCalledTimes(2);
    });

    it("backoff doubles per failure and caps at 60 s", async () => {
        const core = vi.fn(async () => {
            throw new Error("boom");
        });
        const expectedWindows = [1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 60_000, 60_000];

        await expect(runBootstrapGate(core)).rejects.toThrow();
        for (const [index, window] of expectedWindows.entries()) {
            vi.advanceTimersByTime(window - 1);
            await expect(runBootstrapGate(core)).rejects.toThrow();
            expect(core).toHaveBeenCalledTimes(index + 1);
            vi.advanceTimersByTime(1);
            await expect(runBootstrapGate(core)).rejects.toThrow();
            expect(core).toHaveBeenCalledTimes(index + 2);
        }
    });

    it("a retry that succeeds opens the fast path", async () => {
        const core = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error("boom")).mockResolvedValue(undefined);

        await expect(runBootstrapGate(core)).rejects.toThrow();
        vi.advanceTimersByTime(1_000);
        await runBootstrapGate(core);
        await runBootstrapGate(core);

        expect(core).toHaveBeenCalledTimes(2);
    });

    it("never runs the core during next build", async () => {
        vi.stubEnv("NEXT_PHASE", "phase-production-build");
        const core = vi.fn(async () => undefined);

        await runBootstrapGate(core);

        expect(core).not.toHaveBeenCalled();
    });
});

describe("onSystemBootstrapSuccess", () => {
    it("runs once on the next success, and concurrent callers wait for it", async () => {
        const order: string[] = [];
        const listener = vi.fn(async () => {
            order.push("listener");
        });
        onSystemBootstrapSuccess(listener);
        const core = vi.fn(async () => undefined);

        await Promise.all([
            runBootstrapGate(core).then(() => order.push("a")),
            runBootstrapGate(core).then(() => order.push("b")),
        ]);
        await runBootstrapGate(core);

        expect(listener).toHaveBeenCalledTimes(1);
        expect(order[0]).toBe("listener");
    });

    it("does not run on failure, then runs on the later success", async () => {
        const listener = vi.fn(async () => undefined);
        onSystemBootstrapSuccess(listener);
        const core = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValue(undefined);

        await expect(runBootstrapGate(core)).rejects.toThrow("boom");
        expect(listener).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1000);
        await runBootstrapGate(core);

        expect(listener).toHaveBeenCalledTimes(1);
    });

    it("runs right away when the gate already succeeded", async () => {
        await runBootstrapGate(vi.fn(async () => undefined));
        const listener = vi.fn(async () => undefined);

        onSystemBootstrapSuccess(listener);

        expect(listener).toHaveBeenCalledTimes(1);
    });
});

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
    circuitBreaker,
    CircuitOpenError,
    getState,
    resetForTesting,
} from "../circuitBreaker";

// Default thresholds (matching env-var defaults in the module)
const THRESHOLD = 5;
const COOLDOWN_MS = 30_000;
const TIMEOUT_MS = 3_000;

const noop = async (): Promise<void> => {};
const throwing = async (): Promise<void> => {
    throw new Error("boom");
};

describe("circuitBreaker", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.stubEnv("CIRCUIT_BREAKER_FAILURE_THRESHOLD", String(THRESHOLD));
        vi.stubEnv("CIRCUIT_BREAKER_COOLDOWN_MS", String(COOLDOWN_MS));
        vi.stubEnv("OBSERVABILITY_WRITE_TIMEOUT_MS", String(TIMEOUT_MS));
        vi.stubEnv("OBSERVABILITY_WRITES_ENABLED", "true");
        resetForTesting();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
    });

    // -----------------------------------------------------------------------
    // Initial state
    // -----------------------------------------------------------------------

    it("starts in closed state with failureCount 0 and null lastTransitionAt", () => {
        const s = getState();
        expect(s.state).toBe("closed");
        expect(s.failureCount).toBe(0);
        expect(s.lastTransitionAt).toBeNull();
    });

    // -----------------------------------------------------------------------
    // Failures below threshold keep state closed
    // -----------------------------------------------------------------------

    it("stays closed after N-1 failures", async () => {
        for (let i = 0; i < THRESHOLD - 1; i++) {
            await expect(circuitBreaker.execute(throwing)).rejects.toThrow("boom");
        }
        expect(getState().state).toBe("closed");
        expect(getState().failureCount).toBe(THRESHOLD - 1);
    });

    // -----------------------------------------------------------------------
    // Nth failure opens the breaker
    // -----------------------------------------------------------------------

    // Regression: the count covered the whole process life, so a few failures
    // spread over days (or provoked by one user) switched the activity log off.
    it("only counts consecutive failures: a success resets the count", async () => {
        for (let round = 0; round < 3; round++) {
            for (let i = 0; i < THRESHOLD - 1; i++) {
                await expect(circuitBreaker.execute(throwing)).rejects.toThrow("boom");
            }
            await circuitBreaker.execute(noop);
            expect(getState()).toEqual(expect.objectContaining({ state: "closed", failureCount: 0 }));
        }
    });

    it("a write that was already running when the breaker opened does not close it", async () => {
        let finish = () => {};
        const slow = circuitBreaker.execute(() => new Promise<void>((resolve) => { finish = resolve; }));
        for (let i = 0; i < THRESHOLD; i++) {
            await expect(circuitBreaker.execute(throwing)).rejects.toThrow("boom");
        }
        finish();
        await slow;
        expect(getState().state).toBe("open");
    });

    it("transitions to open after N failures", async () => {
        for (let i = 0; i < THRESHOLD; i++) {
            await expect(circuitBreaker.execute(throwing)).rejects.toThrow();
        }
        expect(getState().state).toBe("open");
        expect(getState().lastTransitionAt).not.toBeNull();
    });

    // -----------------------------------------------------------------------
    // Open state — rejects immediately without calling fn
    // -----------------------------------------------------------------------

    it("rejects with CircuitOpenError when open and does not call fn", async () => {
        // Exhaust threshold to open
        for (let i = 0; i < THRESHOLD; i++) {
            await expect(circuitBreaker.execute(throwing)).rejects.toThrow();
        }

        const inner = vi.fn(noop);
        await expect(circuitBreaker.execute(inner)).rejects.toBeInstanceOf(CircuitOpenError);
        expect(inner).toHaveBeenCalledTimes(0);
    });

    it("CircuitOpenError has name === 'CircuitOpenError'", async () => {
        for (let i = 0; i < THRESHOLD; i++) {
            await expect(circuitBreaker.execute(throwing)).rejects.toThrow();
        }
        try {
            await circuitBreaker.execute(noop);
        } catch (err) {
            expect((err as CircuitOpenError).name).toBe("CircuitOpenError");
        }
    });

    // -----------------------------------------------------------------------
    // Cooldown expiry → half-open
    // -----------------------------------------------------------------------

    it("transitions to half-open after cooldown elapses", async () => {
        for (let i = 0; i < THRESHOLD; i++) {
            await expect(circuitBreaker.execute(throwing)).rejects.toThrow();
        }
        expect(getState().state).toBe("open");

        vi.advanceTimersByTime(COOLDOWN_MS + 1);

        // Next call should NOT throw CircuitOpenError — it enters half-open then
        // fails (throwing fn) and re-opens, but it must have called fn
        const inner = vi.fn(throwing);
        await expect(circuitBreaker.execute(inner)).rejects.toThrow("boom");
        expect(inner).toHaveBeenCalledTimes(1);
    });

    // -----------------------------------------------------------------------
    // half-open → closed on success
    // -----------------------------------------------------------------------

    it("resets to closed when half-open call succeeds", async () => {
        for (let i = 0; i < THRESHOLD; i++) {
            await expect(circuitBreaker.execute(throwing)).rejects.toThrow();
        }
        vi.advanceTimersByTime(COOLDOWN_MS + 1);

        await circuitBreaker.execute(noop);
        const s = getState();
        expect(s.state).toBe("closed");
        expect(s.failureCount).toBe(0);
    });

    // -----------------------------------------------------------------------
    // half-open → open on failure
    // -----------------------------------------------------------------------

    it("re-opens when half-open call fails", async () => {
        for (let i = 0; i < THRESHOLD; i++) {
            await expect(circuitBreaker.execute(throwing)).rejects.toThrow();
        }
        vi.advanceTimersByTime(COOLDOWN_MS + 1);

        await expect(circuitBreaker.execute(throwing)).rejects.toThrow("boom");
        // failureCount was above threshold and got +1 — state should be open
        expect(getState().state).toBe("open");
    });

    // -----------------------------------------------------------------------
    // Timeout race
    // -----------------------------------------------------------------------

    it("treats a slow fn as failure when timeout fires first", async () => {
        // fn resolves after TIMEOUT_MS + 500ms — timeout wins
        let resolveFn!: () => void;
        const slow = vi.fn(
            () =>
                new Promise<void>((resolve) => {
                    resolveFn = resolve;
                }),
        );

        // We run execute and advance timers to fire the timeout
        const executePromise = circuitBreaker.execute(slow);
        vi.advanceTimersByTime(TIMEOUT_MS + 1);

        await expect(executePromise).rejects.toThrow();

        // fn was called exactly once
        expect(slow).toHaveBeenCalledTimes(1);

        // Resolve fn late — should be silently discarded (no double-emit)
        resolveFn();

        // State reflects the failure
        expect(getState().failureCount).toBe(1);
    });

    it("does not emit unhandledRejection when fn rejects after timeout wins", async () => {
        const unhandled: unknown[] = [];
        const listener = (reason: unknown): void => {
            unhandled.push(reason);
        };
        process.on("unhandledRejection", listener);

        try {
            let rejectFn!: (err: Error) => void;
            const slowReject = vi.fn(
                () =>
                    new Promise<void>((_resolve, reject) => {
                        rejectFn = reject;
                    }),
            );

            const executePromise = circuitBreaker.execute(slowReject);
            vi.advanceTimersByTime(TIMEOUT_MS + 1);
            await expect(executePromise).rejects.toThrow();

            // Late rejection from fn — must be swallowed
            rejectFn(new Error("late boom"));

            // Flush microtasks + a macrotask so any unhandled rejection surfaces
            vi.useRealTimers();
            await new Promise((r) => setTimeout(r, 0));
            await new Promise((r) => setImmediate(r));

            expect(unhandled).toEqual([]);
        } finally {
            process.off("unhandledRejection", listener);
        }
    });

    it("counts timeout as failure and can open the breaker", async () => {
        for (let i = 0; i < THRESHOLD; i++) {
            const slow = new Promise<void>(() => {
                /* never resolves */
            });
            const executePromise = circuitBreaker.execute(() => slow);
            vi.advanceTimersByTime(TIMEOUT_MS + 1);
            await expect(executePromise).rejects.toThrow();
        }
        expect(getState().state).toBe("open");
    });

    // -----------------------------------------------------------------------
    // Kill switch
    // -----------------------------------------------------------------------

    it("returns immediately without calling fn when kill switch is off", async () => {
        vi.stubEnv("OBSERVABILITY_WRITES_ENABLED", "false");
        const inner = vi.fn(noop);
        await circuitBreaker.execute(inner);
        expect(inner).not.toHaveBeenCalled();
    });

    it("does not change state when kill switch is off", async () => {
        vi.stubEnv("OBSERVABILITY_WRITES_ENABLED", "false");
        const stateBefore = { ...getState() };
        await circuitBreaker.execute(throwing as unknown as () => Promise<void>);
        expect(getState()).toEqual(stateBefore);
    });

    // -----------------------------------------------------------------------
    // getState() reflects current state
    // -----------------------------------------------------------------------

    it("getState() reflects failureCount as it grows", async () => {
        for (let i = 1; i < THRESHOLD; i++) {
            await expect(circuitBreaker.execute(throwing)).rejects.toThrow();
            expect(getState().failureCount).toBe(i);
        }
    });

    // -----------------------------------------------------------------------
    // resetForTesting()
    // -----------------------------------------------------------------------

    it("resetForTesting() restores initial state regardless of current state", async () => {
        for (let i = 0; i < THRESHOLD; i++) {
            await expect(circuitBreaker.execute(throwing)).rejects.toThrow();
        }
        expect(getState().state).toBe("open");

        resetForTesting();

        const s = getState();
        expect(s.state).toBe("closed");
        expect(s.failureCount).toBe(0);
        expect(s.lastTransitionAt).toBeNull();
    });
});

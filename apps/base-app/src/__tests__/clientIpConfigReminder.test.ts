import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { startClientIpConfigReminder, stopClientIpConfigReminder } from "../lib/clientIpConfigReminder";

const HOUR = 60 * 60 * 1000;

describe("startClientIpConfigReminder", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        stopClientIpConfigReminder();
        vi.useRealTimers();
    });

    // Regression: the missing client-IP error was printed once per process.
    it("repeats the error at most once per hour while the problem holds", () => {
        const logError = vi.fn();
        startClientIpConfigReminder({ describeProblem: () => "PROBLEM", logError });

        vi.advanceTimersByTime(HOUR - 1);
        expect(logError).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(logError).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(2 * HOUR);
        expect(logError).toHaveBeenCalledTimes(3);
        expect(logError).toHaveBeenCalledWith("PROBLEM");
    });

    it("starts only one timer per process", () => {
        const logError = vi.fn();
        startClientIpConfigReminder({ describeProblem: () => "PROBLEM", logError });
        startClientIpConfigReminder({ describeProblem: () => "PROBLEM", logError });
        vi.advanceTimersByTime(HOUR);
        expect(logError).toHaveBeenCalledTimes(1);
    });

    it("does not start when the configuration is fine", () => {
        const logError = vi.fn();
        startClientIpConfigReminder({ describeProblem: () => null, logError });
        vi.advanceTimersByTime(3 * HOUR);
        expect(logError).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
    });

    it("stops once the problem is gone", () => {
        const logError = vi.fn();
        let problem: string | null = "PROBLEM";
        startClientIpConfigReminder({ describeProblem: () => problem, logError });
        problem = null;
        vi.advanceTimersByTime(HOUR);
        expect(logError).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
    });

    it("never keeps the process alive (timer is unref'd)", () => {
        const unref = vi.fn();
        const spy = vi.spyOn(globalThis, "setInterval").mockReturnValue({ unref } as unknown as ReturnType<typeof setInterval>);
        startClientIpConfigReminder({ describeProblem: () => "PROBLEM", logError: vi.fn() });
        expect(unref).toHaveBeenCalled();
        spy.mockRestore();
    });
});

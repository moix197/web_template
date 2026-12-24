import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useInflightManager } from "../hooks/useInflightManager";

function deferred<T>() {
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

describe("useInflightManager", () => {
    describe("deduplicateOrRun", () => {
        it("returns the same Promise for repeated calls on the same key", async () => {
            const { result } = renderHook(() => useInflightManager());
            const d = deferred<number>();
            const run = vi.fn(() => d.promise);

            const p1 = result.current.deduplicateOrRun("k1", run);
            const p2 = result.current.deduplicateOrRun("k1", run);

            expect(p1).toBe(p2);
            expect(run).toHaveBeenCalledTimes(1);
            d.resolve(42);
            expect(await p1).toBe(42);
        });

        it("cleans up the key after the promise resolves so subsequent calls re-run", async () => {
            const { result } = renderHook(() => useInflightManager());
            const first = deferred<number>();
            const second = deferred<number>();
            const run = vi
                .fn()
                .mockImplementationOnce(() => first.promise)
                .mockImplementationOnce(() => second.promise);

            const p1 = result.current.deduplicateOrRun("k1", run);
            first.resolve(1);
            expect(await p1).toBe(1);

            const p2 = result.current.deduplicateOrRun("k1", run);
            expect(run).toHaveBeenCalledTimes(2);
            second.resolve(2);
            expect(await p2).toBe(2);
        });

        it("cleans up the key after the promise rejects", async () => {
            const { result } = renderHook(() => useInflightManager());
            const first = deferred<number>();
            const second = deferred<number>();
            const run = vi
                .fn()
                .mockImplementationOnce(() => first.promise)
                .mockImplementationOnce(() => second.promise);

            const p1 = result.current.deduplicateOrRun("k1", run);
            first.reject(new Error("boom"));
            await expect(p1).rejects.toThrow("boom");

            const p2 = result.current.deduplicateOrRun("k1", run);
            expect(run).toHaveBeenCalledTimes(2);
            second.resolve(7);
            expect(await p2).toBe(7);
        });

        it("routes regular and system scopes to separate maps", async () => {
            const { result } = renderHook(() => useInflightManager());
            const regular = deferred<string>();
            const system = deferred<string>();
            const regularRun = vi.fn(() => regular.promise);
            const systemRun = vi.fn(() => system.promise);

            const pR = result.current.deduplicateOrRun("k", regularRun, "regular");
            const pS = result.current.deduplicateOrRun("k", systemRun, "system");
            expect(pR).not.toBe(pS);
            expect(regularRun).toHaveBeenCalledTimes(1);
            expect(systemRun).toHaveBeenCalledTimes(1);

            regular.resolve("r");
            system.resolve("s");
            expect(await pR).toBe("r");
            expect(await pS).toBe("s");
        });
    });

    describe("nextRequestId", () => {
        it("leaves the requests of other keys and scopes current", () => {
            const { result } = renderHook(() => useInflightManager());
            const sorted = result.current.nextRequestId("tasks::t1::A");
            const other = result.current.nextRequestId("tasks::t1::B");
            const system = result.current.nextRequestId("tasks::t1::A", "system");
            expect(result.current.isCurrentRequest("tasks::t1::A", sorted)).toBe(true);
            expect(result.current.isCurrentRequest("tasks::t1::B", other)).toBe(true);
            expect(result.current.isCurrentRequest("tasks::t1::A", system, "system")).toBe(true);
        });

        it.each([["everything", undefined], ["the category", "tasks"]])("never gives an id out again after clearing %s", (_name, category) => {
            const { result } = renderHook(() => useInflightManager());
            const old = result.current.nextRequestId("tasks::t1::none");
            result.current.clearInflight(category);
            expect(result.current.isCurrentRequest("tasks::t1::none", old)).toBe(false);
            result.current.nextRequestId("tasks::t1::none");
            expect(result.current.isCurrentRequest("tasks::t1::none", old)).toBe(false);
        });
    });

    describe("isCurrentRequest", () => {
        it("returns true for the most recent request id", () => {
            const { result } = renderHook(() => useInflightManager());
            const id = result.current.nextRequestId("tasks");
            expect(result.current.isCurrentRequest("tasks", id)).toBe(true);
        });

        it("returns false when a newer request has superseded this one", () => {
            const { result } = renderHook(() => useInflightManager());
            const stale = result.current.nextRequestId("tasks");
            result.current.nextRequestId("tasks");
            expect(result.current.isCurrentRequest("tasks", stale)).toBe(false);
        });

        it("returns false for unknown categories", () => {
            const { result } = renderHook(() => useInflightManager());
            expect(result.current.isCurrentRequest("missing", 1)).toBe(false);
        });
    });

    describe("clearInflight", () => {
        it("clears every scope when called without arguments", async () => {
            const { result } = renderHook(() => useInflightManager());
            const d = deferred<number>();
            result.current.deduplicateOrRun("a", () => d.promise);
            result.current.deduplicateOrRun("b", () => d.promise, "system");
            result.current.nextRequestId("tasks");

            result.current.clearInflight();

            const reRunRegular = vi.fn(() => d.promise);
            result.current.deduplicateOrRun("a", reRunRegular);
            expect(reRunRegular).toHaveBeenCalledTimes(1);

            expect(result.current.isCurrentRequest("tasks", 1)).toBe(false);
            // Nothing was resolved; wind down the pending promise to avoid unhandled rejection in CI
            d.resolve(0);
        });

        it("clearing a category removes its regular-scope inflight entries", async () => {
            const { result } = renderHook(() => useInflightManager());
            const d = deferred<number>();
            const runOnce = vi.fn(() => d.promise);
            result.current.deduplicateOrRun("tasks::t1::none", runOnce);
            result.current.clearInflight("tasks");

            const runAgain = vi.fn(() => d.promise);
            result.current.deduplicateOrRun("tasks::t1::none", runAgain);
            expect(runAgain).toHaveBeenCalledTimes(1);
            d.resolve(0);
        });

        it("clearing a category removes the matching system-scope entry", async () => {
            const { result } = renderHook(() => useInflightManager());
            const d = deferred<number>();
            const runOnce = vi.fn(() => d.promise);
            result.current.deduplicateOrRun("system.plans", runOnce, "system");
            result.current.clearInflight("plans");

            const runAgain = vi.fn(() => d.promise);
            result.current.deduplicateOrRun("system.plans", runAgain, "system");
            expect(runAgain).toHaveBeenCalledTimes(1);
            d.resolve(0);
        });
    });

    describe("markAnswered", () => {
        it("refuses an older request once a later one of the category answered", () => {
            const { result } = renderHook(() => useInflightManager());
            const older = result.current.nextRequestId("tasks::t1::A");
            const later = result.current.nextRequestId("tasks::t1::B");
            expect(result.current.markAnswered("tasks", later)).toBe(true);
            expect(result.current.markAnswered("tasks", older)).toBe(false);
            expect(result.current.markAnswered("projects", older)).toBe(true);
        });
    });

    describe("supersedeCategory", () => {
        it("abandons only the category's requests: a new one runs and the old id is not current", async () => {
            const { result } = renderHook(() => useInflightManager());
            const old = deferred<string>();
            const fresh = deferred<string>();
            const oldId = result.current.nextRequestId("tasks::t1::none");
            const oldRun = result.current.deduplicateOrRun("tasks::t1::none", () => old.promise);
            result.current.deduplicateOrRun("projects::t1::none", () => fresh.promise);

            expect(result.current.supersedeCategory("tasks")).toEqual(["tasks::t1::none"]);
            expect(result.current.isCurrentRequest("tasks::t1::none", oldId)).toBe(false);
            expect(result.current.isInflight("projects::t1::none")).toBe(true);

            const newRun = result.current.deduplicateOrRun("tasks::t1::none", () => fresh.promise);
            old.resolve("old");
            expect(await oldRun).toBe("old");
            // The old request's end leaves the new one registered.
            expect(result.current.deduplicateOrRun("tasks::t1::none", () => old.promise)).toBe(newRun);
            fresh.resolve("new");
            expect(await newRun).toBe("new");
        });
    });
});

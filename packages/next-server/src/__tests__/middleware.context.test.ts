import { describe, it, expect } from "vitest";
import {
    getRequestContext,
    tryGetRequestContext,
    runWithRequestContext,
} from "../middleware/context";
import type { RequestContext } from "../middleware/types";

function makeCtx(overrides: Partial<RequestContext> = {}): RequestContext {
    return {
        requestId: "req-1",
        method: "GET",
        req: new Request("https://example.com/"),
        body: null,
        searchParams: new URLSearchParams(),
        startedAt: Date.now(),
        state: new Map(),
        ...overrides,
    };
}

describe("getRequestContext / tryGetRequestContext", () => {
    it("getRequestContext throws when called outside scope", () => {
        expect(() => getRequestContext()).toThrow(
            "getRequestContext() called outside request scope"
        );
    });

    it("tryGetRequestContext returns undefined when called outside scope", () => {
        expect(tryGetRequestContext()).toBeUndefined();
    });

    it("getRequestContext returns the entered context", async () => {
        const ctx = makeCtx({ requestId: "abc-123" });
        await runWithRequestContext(ctx, async () => {
            expect(getRequestContext()).toBe(ctx);
            expect(getRequestContext().requestId).toBe("abc-123");
        });
    });

    it("tryGetRequestContext returns the entered context", async () => {
        const ctx = makeCtx();
        await runWithRequestContext(ctx, async () => {
            expect(tryGetRequestContext()).toBe(ctx);
        });
    });
});

describe("ALS propagation", () => {
    it("propagates context across an await boundary", async () => {
        const ctx = makeCtx({ requestId: "across-await" });
        await runWithRequestContext(ctx, async () => {
            await new Promise((r) => setTimeout(r, 1));
            expect(getRequestContext().requestId).toBe("across-await");
        });
    });

    it("propagates context through a deeply nested helper", async () => {
        async function outer() {
            await new Promise((r) => setTimeout(r, 0));
            return inner();
        }
        async function inner() {
            await new Promise((r) => setTimeout(r, 0));
            return getRequestContext().requestId;
        }

        const ctx = makeCtx({ requestId: "deep" });
        const result = await runWithRequestContext(ctx, outer);
        expect(result).toBe("deep");
    });

    it("isolates concurrent contexts (each runWithRequestContext sees its own)", async () => {
        const ctxA = makeCtx({ requestId: "A" });
        const ctxB = makeCtx({ requestId: "B" });

        const [a, b] = await Promise.all([
            runWithRequestContext(ctxA, async () => {
                await new Promise((r) => setTimeout(r, 5));
                return getRequestContext().requestId;
            }),
            runWithRequestContext(ctxB, async () => {
                await new Promise((r) => setTimeout(r, 1));
                return getRequestContext().requestId;
            }),
        ]);

        expect(a).toBe("A");
        expect(b).toBe("B");
    });

    it("returns the value produced inside the scope", async () => {
        const ctx = makeCtx();
        const value = await runWithRequestContext(ctx, async () => 42);
        expect(value).toBe(42);
    });

    it("clears the scope after the callback resolves", async () => {
        const ctx = makeCtx();
        await runWithRequestContext(ctx, async () => {
            expect(tryGetRequestContext()).toBe(ctx);
        });
        expect(tryGetRequestContext()).toBeUndefined();
    });

    it("clears the scope even when the callback throws", async () => {
        const ctx = makeCtx();
        await expect(
            runWithRequestContext(ctx, async () => {
                throw new Error("boom");
            })
        ).rejects.toThrow("boom");
        expect(tryGetRequestContext()).toBeUndefined();
    });
});

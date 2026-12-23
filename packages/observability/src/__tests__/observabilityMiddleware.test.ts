import { describe, it, expect, vi, beforeEach } from "vitest";
import { makeForwardedModel } from "./forwardedModelFake";
import {
    ACTIVITY_OUTCOME_STATE_KEY,
    createObservabilityMiddleware,
    type ObservabilityMiddlewareDeps,
    type RequestContext,
} from "../middleware/observabilityMiddleware";
import type { ObservabilityConfig } from "../middleware/types";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeCtx(overrides?: Partial<RequestContext>): RequestContext {
    return {
        requestId: "req-123",
        startedAt: Date.now() - 50,
        body: null as unknown,
        tenantId: "tenant-abc",
        userTenantId: "ut-xyz",
        userTenant: { _id: "ut-xyz", userId: "user-001", role: "member", tenantId: { _id: "tenant-abc", industry: "test" } },
        state: new Map<string, unknown>(),
        ...overrides,
    };
}

function makeCfg(overrides?: Partial<ObservabilityConfig>): ObservabilityConfig {
    return {
        category: "contacts",
        action: "create",
        ...overrides,
    };
}

function makeDeps(overrides?: Partial<ObservabilityMiddlewareDeps["writeActivityDeps"]>): ObservabilityMiddlewareDeps {
    return {
        writeActivityDeps: {
            getDataFromDb: vi.fn().mockResolvedValue([]),
            addItemToDb: vi.fn().mockResolvedValue({ _id: "new" }),
            circuitBreaker: {
                execute: vi.fn().mockImplementation(async (fn: () => Promise<void>) => {
                    await fn();
                }),
            },
            validateValues: vi.fn().mockImplementation(({ values }) => values),
            models: { userActivity: makeForwardedModel() },
            configs: {
                userActivity: {
                    forms: {
                        create: {
                            values: [
                                { name: "category", validation: "text" },
                                { name: "action", validation: "text" },
                                { name: "source", validation: "text" },
                                { name: "userId", validation: "text" },
                                { name: "userTenantId", validation: "text" },
                                { name: "requestId", validation: "text" },
                                { name: "durationMs", validation: "text" },
                                { name: "metadata", validation: "text" },
                            ],
                        },
                    },
                },
            },
            ...overrides,
        },
    };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("observabilityMiddleware", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    describe("before", () => {
        it("stashes category and action onto ctx.state", () => {
            const deps = makeDeps();
            const middleware = createObservabilityMiddleware(deps);
            const ctx = makeCtx();
            const cfg = makeCfg({ category: "appointments", action: "update" });

            middleware.before(ctx, cfg);

            expect(ctx.state.get("observability.category")).toBe("appointments");
            expect(ctx.state.get("observability.action")).toBe("update");
        });

        it("resolves 'body.category' from ctx.body", () => {
            const deps = makeDeps();
            const middleware = createObservabilityMiddleware(deps);
            const ctx = makeCtx({ body: { category: "weddings" } });
            const cfg = makeCfg({ category: "body.category" });

            middleware.before(ctx, cfg);

            expect(ctx.state.get("observability.category")).toBe("weddings");
        });

        it("falls back to 'unknown' when body.category is missing", () => {
            const deps = makeDeps();
            const middleware = createObservabilityMiddleware(deps);
            const ctx = makeCtx({ body: {} });
            const cfg = makeCfg({ category: "body.category" });

            middleware.before(ctx, cfg);

            expect(ctx.state.get("observability.category")).toBe("unknown");
        });
    });

    describe("after", () => {
        it("writes a record with correct fields", async () => {
            const deps = makeDeps();
            const middleware = createObservabilityMiddleware(deps);
            const ctx = makeCtx();
            const cfg = makeCfg({ category: "contacts", action: "create", meta: { extra: true } });

            middleware.after(ctx, { success: true }, cfg);

            // Give the fire-and-forget promise time to settle
            await vi.waitFor(() => {
                expect(deps.writeActivityDeps.addItemToDb).toHaveBeenCalled();
            });

            const validateCall = vi.mocked(deps.writeActivityDeps.validateValues).mock.calls[0]![0];
            expect(validateCall.values).toEqual(
                expect.objectContaining({
                    requestId: "req-123",
                    tenantId: "tenant-abc",
                    userTenantId: "ut-xyz",
                    userId: "user-001",
                    category: "contacts",
                    action: "create",
                    source: "server",
                    metadata: { extra: true },
                }),
            );
            expect(typeof validateCall.values.durationMs).toBe("number");
        });

        // Regression: the API handler turns errors into responses, so refused
        // and failed writes were recorded exactly like successful ones.
        it.each([
            ["a plain result", {}, undefined, "success"],
            ["200", new Response(null, { status: 200 }), undefined, "success"],
            ["403", new Response(null, { status: 403 }), undefined, "refused"],
            ["404", new Response(null, { status: 404 }), undefined, "refused"],
            ["500", new Response(null, { status: 500 }), undefined, "failed"],
            ["200 with failed items", new Response(null, { status: 200 }), "partial", "partial"],
            ["200 with a bogus route value", new Response(null, { status: 200 }), "bogus", "success"],
            ["500 even if the route reported partial", new Response(null, { status: 500 }), "partial", "failed"],
        ])("records the outcome of %s", async (_label, result, reported, outcome) => {
            const deps = makeDeps();
            const ctx = makeCtx();
            if (reported) ctx.state.set(ACTIVITY_OUTCOME_STATE_KEY, reported);

            createObservabilityMiddleware(deps).after(ctx, result, makeCfg());

            await vi.waitFor(() => expect(deps.writeActivityDeps.addItemToDb).toHaveBeenCalled());
            const validateCall = vi.mocked(deps.writeActivityDeps.validateValues).mock.calls[0]![0];
            expect(validateCall.values.outcome).toBe(outcome);
        });

        it("resolves 'body.category' in after hook", async () => {
            const deps = makeDeps();
            const middleware = createObservabilityMiddleware(deps);
            const ctx = makeCtx({ body: { category: "tasks" } });
            const cfg = makeCfg({ category: "body.category", action: "update" });

            middleware.after(ctx, {}, cfg);

            await vi.waitFor(() => {
                expect(deps.writeActivityDeps.addItemToDb).toHaveBeenCalled();
            });

            const validateCall = vi.mocked(deps.writeActivityDeps.validateValues).mock.calls[0]![0];
            expect(validateCall.values.category).toBe("tasks");
        });
    });

    describe("error", () => {
        it("writes a record with sanitized error metadata", async () => {
            const deps = makeDeps();
            const middleware = createObservabilityMiddleware(deps);
            const ctx = makeCtx();
            const cfg = makeCfg({ category: "contacts", action: "delete" });
            const err = new Error("Something went wrong");

            middleware.error(ctx, err, cfg);

            await vi.waitFor(() => {
                expect(deps.writeActivityDeps.addItemToDb).toHaveBeenCalled();
            });

            const validateCall = vi.mocked(deps.writeActivityDeps.validateValues).mock.calls[0]![0];
            expect(validateCall.values.category).toBe("contacts");
            expect(validateCall.values.action).toBe("delete");
            expect(validateCall.values.metadata).toEqual(
                expect.objectContaining({
                    error: expect.objectContaining({
                        message: "Something went wrong",
                        name: "Error",
                    }),
                }),
            );
        });

        it.each([
            [Object.assign(new Error("slow down"), { statusCode: 429 }), "refused"],
            [new Error("boom"), "failed"],
            ["string error", "failed"],
        ])("records the outcome of a thrown error", async (err, outcome) => {
            const deps = makeDeps();
            createObservabilityMiddleware(deps).error(makeCtx(), err, makeCfg());

            await vi.waitFor(() => expect(deps.writeActivityDeps.addItemToDb).toHaveBeenCalled());
            const validateCall = vi.mocked(deps.writeActivityDeps.validateValues).mock.calls[0]![0];
            expect(validateCall.values.outcome).toBe(outcome);
        });

        it("handles non-Error objects in error hook", async () => {
            const deps = makeDeps();
            const middleware = createObservabilityMiddleware(deps);
            const ctx = makeCtx();
            const cfg = makeCfg();

            middleware.error(ctx, "string error", cfg);

            await vi.waitFor(() => {
                expect(deps.writeActivityDeps.addItemToDb).toHaveBeenCalled();
            });

            const validateCall = vi.mocked(deps.writeActivityDeps.validateValues).mock.calls[0]![0];
            expect(validateCall.values.metadata).toEqual(
                expect.objectContaining({
                    error: expect.objectContaining({
                        message: "string error",
                        name: "Error",
                    }),
                }),
            );
        });

        it("never re-throws from error hook", () => {
            // Create deps where writeUserActivity will fail synchronously
            const deps = makeDeps();
            const middleware = createObservabilityMiddleware(deps);
            const ctx = makeCtx();
            const cfg = makeCfg();

            // error hook should never throw
            expect(() => {
                middleware.error(ctx, new Error("test"), cfg);
            }).not.toThrow();
        });

        it("merges cfg.meta with error metadata", async () => {
            const deps = makeDeps();
            const middleware = createObservabilityMiddleware(deps);
            const ctx = makeCtx();
            const cfg = makeCfg({ meta: { routeId: "custom-route" } });

            middleware.error(ctx, new Error("fail"), cfg);

            await vi.waitFor(() => {
                expect(deps.writeActivityDeps.addItemToDb).toHaveBeenCalled();
            });

            const validateCall = vi.mocked(deps.writeActivityDeps.validateValues).mock.calls[0]![0];
            expect(validateCall.values.metadata).toEqual(
                expect.objectContaining({
                    routeId: "custom-route",
                    error: expect.anything(),
                }),
            );
        });
    });

    describe("module structure", () => {
        it("has name 'observability'", () => {
            const deps = makeDeps();
            const middleware = createObservabilityMiddleware(deps);
            expect(middleware.name).toBe("observability");
        });

        it("has before, after, and error hooks", () => {
            const deps = makeDeps();
            const middleware = createObservabilityMiddleware(deps);
            expect(typeof middleware.before).toBe("function");
            expect(typeof middleware.after).toBe("function");
            expect(typeof middleware.error).toBe("function");
        });
    });
});

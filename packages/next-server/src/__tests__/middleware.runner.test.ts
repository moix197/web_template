import { describe, it, expect, vi } from "vitest";
import { runMiddlewareChain } from "../middleware/runner";
import { tryGetRequestContext } from "../middleware/context";
import type { MiddlewareModule, RequestContext } from "../middleware/types";

function makeRequest(url = "https://example.com/api/test?foo=bar"): Request {
    return new Request(url, { method: "GET" });
}

function spyModule(
    name: string,
    log: string[],
    opts: { throwInBefore?: boolean; throwInAfter?: boolean; throwInError?: boolean } = {}
): MiddlewareModule {
    return {
        name,
        async before() {
            log.push(`${name}:before`);
            if (opts.throwInBefore) throw new Error(`${name}:before threw`);
        },
        async after() {
            log.push(`${name}:after`);
            if (opts.throwInAfter) throw new Error(`${name}:after threw`);
        },
        async error() {
            log.push(`${name}:error`);
            if (opts.throwInError) throw new Error(`${name}:error threw`);
        },
    };
}

describe("runMiddlewareChain — ordering", () => {
    it("runs before hooks in registration order", async () => {
        const log: string[] = [];
        const modules = [spyModule("a", log), spyModule("b", log), spyModule("c", log)];

        await runMiddlewareChain({
            modules,
            configs: {},
            handler: async () => {
                log.push("handler");
                return { ok: true };
            },
            req: makeRequest(),
        });

        expect(log).toEqual([
            "a:before",
            "b:before",
            "c:before",
            "handler",
            "c:after",
            "b:after",
            "a:after",
        ]);
    });

    it("returns the handler result", async () => {
        const result = await runMiddlewareChain({
            modules: [],
            configs: {},
            handler: async () => ({ message: "hello" }),
            req: makeRequest(),
        });
        expect(result).toEqual({ message: "hello" });
    });

    it("runs no modules when chain is empty (default zero-behavior path)", async () => {
        const handler = vi.fn(async () => ({ ok: true }));
        await runMiddlewareChain({ modules: [], configs: {}, handler, req: makeRequest() });
        expect(handler).toHaveBeenCalledOnce();
    });
});

describe("runMiddlewareChain — short-circuit on before throw", () => {
    it("skips remaining before hooks, skips handler, runs error pass on visited modules in reverse", async () => {
        const log: string[] = [];
        const modules = [
            spyModule("a", log),
            spyModule("b", log, { throwInBefore: true }),
            spyModule("c", log),
        ];
        const handler = vi.fn(async () => ({ ok: true }));

        await expect(
            runMiddlewareChain({ modules, configs: {}, handler, req: makeRequest() })
        ).rejects.toThrow("b:before threw");

        expect(handler).not.toHaveBeenCalled();
        expect(log).toEqual([
            "a:before",
            "b:before",
            // c:before never ran, c:error never runs (c not visited)
            "b:error",
            "a:error",
        ]);
    });

    it("does not run any after hook when a before throws", async () => {
        const log: string[] = [];
        const modules = [spyModule("a", log), spyModule("b", log, { throwInBefore: true })];

        await expect(
            runMiddlewareChain({
                modules,
                configs: {},
                handler: async () => ({}),
                req: makeRequest(),
            })
        ).rejects.toThrow();

        expect(log).not.toContain("a:after");
        expect(log).not.toContain("b:after");
    });
});

describe("runMiddlewareChain — handler throw", () => {
    it("runs error pass on all visited modules in reverse, then re-throws", async () => {
        const log: string[] = [];
        const modules = [spyModule("a", log), spyModule("b", log)];

        await expect(
            runMiddlewareChain({
                modules,
                configs: {},
                handler: async () => {
                    log.push("handler");
                    throw new Error("handler boom");
                },
                req: makeRequest(),
            })
        ).rejects.toThrow("handler boom");

        expect(log).toEqual([
            "a:before",
            "b:before",
            "handler",
            "b:error",
            "a:error",
        ]);
    });

    it("does not run after hooks when handler throws", async () => {
        const log: string[] = [];
        const modules = [spyModule("a", log)];

        await expect(
            runMiddlewareChain({
                modules,
                configs: {},
                handler: async () => {
                    throw new Error("boom");
                },
                req: makeRequest(),
            })
        ).rejects.toThrow();

        expect(log).not.toContain("a:after");
    });
});

describe("runMiddlewareChain — after throw", () => {
    it("triggers error pass when an after throws and re-throws the after error", async () => {
        const log: string[] = [];
        const modules = [
            spyModule("a", log),
            spyModule("b", log, { throwInAfter: true }),
        ];

        await expect(
            runMiddlewareChain({
                modules,
                configs: {},
                handler: async () => {
                    log.push("handler");
                    return {};
                },
                req: makeRequest(),
            })
        ).rejects.toThrow("b:after threw");

        // a:after is skipped because b:after threw before its turn
        expect(log).toEqual([
            "a:before",
            "b:before",
            "handler",
            "b:after",
            "b:error",
            "a:error",
        ]);
    });
});

describe("runMiddlewareChain — secondary exception in error hook", () => {
    it("propagates the secondary exception thrown by an error hook", async () => {
        const log: string[] = [];
        const modules = [
            spyModule("a", log),
            spyModule("b", log, { throwInError: true }),
            spyModule("c", log, { throwInBefore: true }),
        ];

        // c:before throws → error pass starts (c was visited, then b, then a)
        // c:error runs OK, b:error throws — b's exception propagates,
        // a:error never runs.
        await expect(
            runMiddlewareChain({
                modules,
                configs: {},
                handler: async () => ({}),
                req: makeRequest(),
            })
        ).rejects.toThrow("b:error threw");

        expect(log).toEqual([
            "a:before",
            "b:before",
            "c:before",
            "c:error",
            "b:error",
            // a:error skipped — secondary exception aborts the loop
        ]);
    });
});

describe("runMiddlewareChain — context wiring", () => {
    it("populates RequestContext fields (method, req, searchParams, startedAt, state)", async () => {
        let captured: RequestContext | undefined;
        const req = makeRequest("https://example.com/api/test?foo=bar&n=2");

        await runMiddlewareChain({
            modules: [
                {
                    name: "capture",
                    before(ctx) {
                        captured = ctx;
                    },
                },
            ],
            configs: {},
            handler: async () => ({}),
            req,
        });

        expect(captured).toBeDefined();
        expect(captured!.method).toBe("GET");
        expect(captured!.req).toBe(req);
        expect(captured!.searchParams.get("foo")).toBe("bar");
        expect(captured!.searchParams.get("n")).toBe("2");
        expect(typeof captured!.startedAt).toBe("number");
        expect(captured!.state).toBeInstanceOf(Map);
        expect(captured!.body).toBeNull();
        expect(captured!.requestId).toBe("");
    });

    it("makes ctx accessible from the handler via tryGetRequestContext()", async () => {
        let inHandlerCtx: RequestContext | undefined;
        await runMiddlewareChain({
            modules: [],
            configs: {},
            handler: async () => {
                inHandlerCtx = tryGetRequestContext();
                return {};
            },
            req: makeRequest(),
        });
        expect(inHandlerCtx).toBeDefined();
        expect(inHandlerCtx!.method).toBe("GET");
    });

    it("passes per-module config from configs[module.name]", async () => {
        let seen: unknown;
        const mod: MiddlewareModule<{ foo: string }> = {
            name: "cfgcheck",
            before(_ctx, cfg) {
                seen = cfg;
            },
        };

        await runMiddlewareChain({
            modules: [mod],
            configs: { cfgcheck: { foo: "bar" } },
            handler: async () => ({}),
            req: makeRequest(),
        });

        expect(seen).toEqual({ foo: "bar" });
    });
});

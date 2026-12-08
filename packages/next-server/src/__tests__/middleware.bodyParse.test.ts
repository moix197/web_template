import { describe, it, expect } from "vitest";
import { bodyParse } from "../middleware/builtin/bodyParse";
import { requestId } from "../middleware/builtin/requestId";
import { runMiddlewareChain } from "../middleware/runner";
import type { RequestContext } from "../middleware/types";

function jsonRequest(body: unknown): Request {
    return new Request("https://example.com/api/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
    });
}

function rawRequest(opts: {
    body?: BodyInit;
    contentType?: string;
    contentLength?: string;
}): Request {
    const headers: Record<string, string> = {};
    if (opts.contentType) headers["content-type"] = opts.contentType;
    if (opts.contentLength) headers["content-length"] = opts.contentLength;
    return new Request("https://example.com/api/test", {
        method: "POST",
        headers,
        body: opts.body,
    });
}

function makeCtx(req: Request): RequestContext {
    const url = new URL(req.url);
    return {
        requestId: "",
        method: req.method.toUpperCase(),
        req,
        body: null,
        searchParams: url.searchParams,
        startedAt: Date.now(),
        state: new Map(),
    };
}

describe("bodyParse — JSON parsing", () => {
    it("parses a valid JSON body into ctx.body", async () => {
        const req = jsonRequest({ category: "tasks", title: "do thing" });
        const ctx = makeCtx(req);
        await bodyParse.before!(ctx, undefined);
        expect(ctx.body).toEqual({ category: "tasks", title: "do thing" });
    });

    it("parses arrays correctly", async () => {
        const req = jsonRequest([1, 2, 3]);
        const ctx = makeCtx(req);
        await bodyParse.before!(ctx, undefined);
        expect(ctx.body).toEqual([1, 2, 3]);
    });

    it("leaves the request the handler gets (ctx.req, body-capped) readable — handler can still call req.json()", async () => {
        const req = jsonRequest({ a: 1 });
        const ctx = makeCtx(req);
        await bodyParse.before!(ctx, undefined);

        // The runner hands ctx.req to the handler; it must still be readable
        const downstream = await ctx.req.json();
        expect(downstream).toEqual({ a: 1 });
        // And ctx.body is the same content
        expect(ctx.body).toEqual({ a: 1 });
    });
});

describe("bodyParse — null-safe paths", () => {
    it("sets ctx.body = null for multipart/form-data", async () => {
        const req = rawRequest({
            body: "garbage",
            contentType: "multipart/form-data; boundary=----xxx",
        });
        const ctx = makeCtx(req);
        await bodyParse.before!(ctx, undefined);
        expect(ctx.body).toBeNull();
    });

    it("sets ctx.body = null when content-length is 0", async () => {
        const req = new Request("https://example.com/api/test", {
            method: "POST",
            headers: { "content-type": "application/json", "content-length": "0" },
        });
        const ctx = makeCtx(req);
        await bodyParse.before!(ctx, undefined);
        expect(ctx.body).toBeNull();
    });

    it("sets ctx.body = null for malformed JSON", async () => {
        const req = rawRequest({
            body: "{ not json",
            contentType: "application/json",
        });
        const ctx = makeCtx(req);
        await bodyParse.before!(ctx, undefined);
        expect(ctx.body).toBeNull();
    });

    it("sets ctx.body = null when no content-type and no body", async () => {
        const req = new Request("https://example.com/api/test", { method: "GET" });
        const ctx = makeCtx(req);
        await bodyParse.before!(ctx, undefined);
        expect(ctx.body).toBeNull();
    });

    it("does not throw on text/plain bodies", async () => {
        const req = rawRequest({
            body: "hello world",
            contentType: "text/plain",
        });
        const ctx = makeCtx(req);
        await expect(bodyParse.before!(ctx, undefined)).resolves.toBeUndefined();
        expect(ctx.body).toBeNull();
    });

    it("does not consume req for non-JSON content-types (form-urlencoded)", async () => {
        const req = rawRequest({
            body: "a=1&b=2",
            contentType: "application/x-www-form-urlencoded",
        });
        const ctx = makeCtx(req);
        await bodyParse.before!(ctx, undefined);
        expect(ctx.body).toBeNull();
        // The handler's request (ctx.req) must still be readable since we never parsed it
        await expect(ctx.req.text()).resolves.toBe("a=1&b=2");
    });

    it("treats a literal JSON `null` body as no body (documented sentinel collision)", async () => {
        const req = rawRequest({
            body: "null",
            contentType: "application/json",
        });
        const ctx = makeCtx(req);
        await bodyParse.before!(ctx, undefined);
        // Literal `null` payload collides with the "no body" sentinel — this
        // is documented on `RequestContext.body` and on `bodyParse`.
        expect(ctx.body).toBeNull();
    });
});

describe("bodyParse — content-type variants", () => {
    it("parses application/json with charset suffix", async () => {
        const req = rawRequest({
            body: JSON.stringify({ ok: true }),
            contentType: "application/json; charset=utf-8",
        });
        const ctx = makeCtx(req);
        await bodyParse.before!(ctx, undefined);
        expect(ctx.body).toEqual({ ok: true });
    });

    it("is case-insensitive on content-type", async () => {
        const req = rawRequest({
            body: JSON.stringify({ ok: true }),
            contentType: "Application/JSON",
        });
        const ctx = makeCtx(req);
        await bodyParse.before!(ctx, undefined);
        expect(ctx.body).toEqual({ ok: true });
    });
});

describe("bodyParse — integration with runner", () => {
    it("the handler reads the parsed body via ctx", async () => {
        let seen: unknown;
        const req = jsonRequest({ category: "users", id: 7 });

        await runMiddlewareChain({
            modules: [bodyParse],
            configs: {},
            handler: async (_req, ctx) => {
                seen = ctx.body;
                return {};
            },
            req,
        });

        expect(seen).toEqual({ category: "users", id: 7 });
    });

    it("a downstream module sees the body parsed by bodyParse (parsed once)", async () => {
        const observed: unknown[] = [];
        const downstream = {
            name: "downstream",
            before(ctx: RequestContext) {
                observed.push(ctx.body);
            },
        };

        const req = jsonRequest({ x: 1 });
        await runMiddlewareChain({
            modules: [bodyParse, downstream],
            configs: {},
            handler: async (_req, ctx) => {
                observed.push(ctx.body);
                return {};
            },
            req,
        });

        expect(observed).toHaveLength(2);
        expect(observed[0]).toEqual({ x: 1 });
        expect(observed[1]).toEqual({ x: 1 });
        // Same reference — parsed exactly once
        expect(observed[0]).toBe(observed[1]);
    });
});

describe("requestId builtin", () => {
    it("assigns a UUID-shaped string to ctx.requestId", async () => {
        let captured = "";
        await runMiddlewareChain({
            modules: [requestId],
            configs: {},
            handler: async (_req, ctx) => {
                captured = ctx.requestId;
                return {};
            },
            req: new Request("https://example.com/api/test"),
        });
        // RFC4122 v4 shape (loose check — 8-4-4-4-12 hex, 36 chars)
        expect(captured).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        );
    });

    it("sets X-Request-Id header when handler returns a Response", async () => {
        let response: Response | undefined;
        let capturedRequestId: string | undefined;
        await runMiddlewareChain({
            modules: [requestId],
            configs: {},
            handler: async (_req, ctx) => {
                response = new Response("ok", { status: 200 });
                // capture the requestId for comparison
                capturedRequestId = ctx.requestId;
                return response;
            },
            req: new Request("https://example.com/api/test"),
        });
        expect(response).toBeDefined();
        expect(response!.headers.get("x-request-id")).toBe(capturedRequestId);
    });
});

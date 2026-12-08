import { afterEach, describe, expect, it, vi } from "vitest";
import { bodyParse, DEFAULT_JSON_MAX_BYTES, resolveJsonMaxBytes } from "../middleware/builtin/bodyParse";
import { composeMiddleware } from "../middleware/compose";
import { apiHandler } from "../api/handlers/handler";
import { BodyTooLargeError } from "../api/boundedRequestBody";
import type { MiddlewareModule, RequestContext } from "../middleware/types";

// bodyParse runs BEFORE auth: an anonymous client must not be able to make it
// buffer an unbounded JSON body.

function makeCtx(req: Request): RequestContext {
    return {
        requestId: "",
        method: "POST",
        req,
        body: null,
        searchParams: new URL(req.url).searchParams,
        startedAt: Date.now(),
        state: new Map(),
    };
}

function jsonOfSize(bytes: number): string {
    return JSON.stringify({ pad: "x".repeat(Math.max(0, bytes - 10)) });
}

// Chunked JSON body (no Content-Length) of `total` bytes, counting what was pulled.
function chunkedJson(total: number) {
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
            if (sent >= total) return controller.close();
            const n = Math.min(16 * 1024, total - sent);
            sent += n;
            controller.enqueue(new Uint8Array(n).fill(0x20));
        },
    });
    const req = new Request("https://example.com/api/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: stream,
        duplex: "half",
    } as RequestInit);
    return { req, sent: () => sent };
}

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("bodyParse JSON size cap", () => {
    it("defaults to 1 MiB, honours API_JSON_MAX_BYTES, and a route override wins", () => {
        expect(resolveJsonMaxBytes(undefined)).toBe(DEFAULT_JSON_MAX_BYTES);
        vi.stubEnv("API_JSON_MAX_BYTES", "2048");
        expect(resolveJsonMaxBytes(undefined)).toBe(2048);
        expect(resolveJsonMaxBytes({ maxBytes: 4096 })).toBe(4096);
        vi.stubEnv("API_JSON_MAX_BYTES", "nope");
        expect(resolveJsonMaxBytes(undefined)).toBe(DEFAULT_JSON_MAX_BYTES);
    });

    it("parses a body under the cap and leaves the handler's request unread", async () => {
        const req = new Request("https://example.com/api/test", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ a: 1 }),
        });
        const ctx = makeCtx(req);
        await bodyParse.before!(ctx, { maxBytes: 1024 });
        expect(ctx.body).toEqual({ a: 1 });
        expect(ctx.req.bodyUsed).toBe(false);
        await expect(ctx.req.json()).resolves.toEqual({ a: 1 });
    });

    it("rejects a declared oversized body without reading it", async () => {
        const body = jsonOfSize(2000);
        const req = new Request("https://example.com/api/test", {
            method: "POST",
            headers: { "content-type": "application/json", "content-length": String(body.length) },
            body,
        });
        await expect(bodyParse.before!(makeCtx(req), { maxBytes: 1024 })).rejects.toBeInstanceOf(BodyTooLargeError);
    });

    it("stops reading a chunked body without Content-Length past the cap", async () => {
        vi.stubEnv("API_JSON_MAX_BYTES", "4096");
        const { req, sent } = chunkedJson(50 * 1024 * 1024);

        await expect(bodyParse.before!(makeCtx(req), undefined)).rejects.toBeInstanceOf(BodyTooLargeError);
        expect(sent()).toBeLessThan(1024 * 1024);
    });

    it("keeps malformed JSON under the cap as null", async () => {
        const req = new Request("https://example.com/api/test", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: "{nope",
        });
        const ctx = makeCtx(req);
        await bodyParse.before!(ctx, undefined);
        expect(ctx.body).toBeNull();
    });
});

describe("composeMiddleware with an oversized JSON body", () => {
    it("answers 413 before auth or the handler run; the route override raises the cap", async () => {
        const authBefore = vi.fn();
        const auth: MiddlewareModule = { name: "auth", before: authBefore };
        const dispatch = vi.fn(async () => Response.json({ ok: true }));
        const body = jsonOfSize(3000);
        const post = () =>
            new Request("https://example.com/api/test", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body,
            });
        vi.stubEnv("API_JSON_MAX_BYTES", "1024");

        const rejected = await composeMiddleware({ dispatch, routeConfig: { auth: { action: "create" } }, extraModules: [auth] })(post());
        expect(rejected.status).toBe(413);
        expect(await rejected.json()).toEqual(expect.objectContaining({ err: true, message: "Request body is too large" }));
        expect(authBefore).not.toHaveBeenCalled();
        expect(dispatch).not.toHaveBeenCalled();

        const allowed = await composeMiddleware({
            dispatch,
            routeConfig: { auth: { action: "create" }, bodyParse: { maxBytes: 8192 } },
            extraModules: [auth],
        })(post());
        expect(allowed.status).toBe(200);
        expect(authBefore).toHaveBeenCalled();
    });
});

describe("composeMiddleware caps bodies the handler reads itself, whatever the content-type", () => {
    function chunkedText(total: number) {
        let sent = 0;
        const stream = new ReadableStream<Uint8Array>({
            pull(controller) {
                if (sent >= total) return controller.close();
                const n = Math.min(16 * 1024, total - sent);
                sent += n;
                controller.enqueue(new Uint8Array(n).fill(0x61));
            },
        });
        const req = new Request("https://example.com/api/anon", {
            method: "POST",
            headers: { "content-type": "text/plain" },
            body: stream,
            duplex: "half",
        } as RequestInit);
        return { req, sent: () => sent };
    }

    it("answers 413 for a chunked text/plain body past the cap; the handler never sees more than the cap", async () => {
        vi.stubEnv("API_JSON_MAX_BYTES", "4096");
        let seenBytes = 0;
        const dispatch = vi.fn(async (req: Request) => {
            const text = await req.text(); // anonymous handler reading the body itself
            seenBytes = text.length;
            return Response.json({ ok: true });
        });
        const { req, sent } = chunkedText(50 * 1024 * 1024);

        const res = await composeMiddleware({ dispatch, routeConfig: { rateLimit: false, auth: { action: "create" } }, extraModules: [] })(req);

        expect(res.status).toBe(413);
        expect(seenBytes).toBe(0);
        expect(sent()).toBeLessThan(1024 * 1024);
    });

    it("answers 413 for a declared oversized text/plain body before the handler runs", async () => {
        vi.stubEnv("API_JSON_MAX_BYTES", "1024");
        const dispatch = vi.fn(async () => Response.json({ ok: true }));
        const body = "a".repeat(2000);
        const req = new Request("https://example.com/api/anon", {
            method: "POST",
            headers: { "content-type": "text/plain", "content-length": String(body.length) },
            body,
        });

        const res = await composeMiddleware({ dispatch, routeConfig: { auth: { action: "create" } }, extraModules: [] })(req);

        expect(res.status).toBe(413);
        expect(dispatch).not.toHaveBeenCalled();
    });

    it("passes a text/plain body under the cap through to the handler intact", async () => {
        vi.stubEnv("API_JSON_MAX_BYTES", "1024");
        const dispatch = vi.fn(async (req: Request) => Response.json({ got: await req.text() }));
        const req = new Request("https://example.com/api/anon", {
            method: "POST",
            headers: { "content-type": "text/plain" },
            body: "hello",
        });

        const res = await composeMiddleware({ dispatch, routeConfig: { auth: { action: "create" } }, extraModules: [] })(req);

        expect(await res.json()).toEqual({ got: "hello" });
    });
});

describe("multipart content-type is capped unless the route opts in", () => {
    function chunkedMultipart(total: number) {
        let sent = 0;
        const stream = new ReadableStream<Uint8Array>({
            pull(controller) {
                if (sent >= total) return controller.close();
                const n = Math.min(16 * 1024, total - sent);
                sent += n;
                controller.enqueue(new Uint8Array(n).fill(0x61));
            },
        });
        const req = new Request("https://example.com/api/json-route", {
            method: "POST",
            headers: { "content-type": "multipart/form-data; boundary=x" },
            body: stream,
            duplex: "half",
        } as RequestInit);
        return { req, sent: () => sent };
    }

    it("answers 413 when a JSON route's handler reads a chunked oversized 'multipart' body", async () => {
        vi.stubEnv("API_JSON_MAX_BYTES", "4096");
        let seen = 0;
        const dispatch = vi.fn(async (req: Request) => {
            seen = (await req.text()).length; // e.g. a handler calling req.json() itself
            return Response.json({ ok: true });
        });
        const { req, sent } = chunkedMultipart(50 * 1024 * 1024);

        const res = await composeMiddleware({ dispatch, routeConfig: { auth: { action: "create" } }, extraModules: [] })(req);

        expect(res.status).toBe(413);
        expect(seen).toBe(0);
        expect(sent()).toBeLessThan(1024 * 1024);
    });

    it("answers 413 for a declared oversized 'multipart' body to a JSON route before the handler", async () => {
        vi.stubEnv("API_JSON_MAX_BYTES", "1024");
        const dispatch = vi.fn(async () => Response.json({ ok: true }));
        const body = "a".repeat(2000);
        const req = new Request("https://example.com/api/json-route", {
            method: "POST",
            headers: { "content-type": "multipart/form-data; boundary=x", "content-length": String(body.length) },
            body,
        });

        const res = await composeMiddleware({ dispatch, routeConfig: { auth: { action: "create" } }, extraModules: [] })(req);

        expect(res.status).toBe(413);
        expect(dispatch).not.toHaveBeenCalled();
    });

    it("leaves multipart untouched (no cap, unread) on a route that opts in", async () => {
        vi.stubEnv("API_JSON_MAX_BYTES", "1024");
        const req = new Request("https://example.com/api/upload", {
            method: "POST",
            headers: { "content-type": "multipart/form-data; boundary=x" },
            body: "a".repeat(5000),
        });
        const ctx = makeCtx(req);

        await bodyParse.before!(ctx, { multipart: true });

        expect(ctx.req).toBe(req);
        expect(ctx.body).toBeNull();
        expect(await ctx.req.text()).toHaveLength(5000);
    });
});

describe("chain-less paths still cap the body (no routeConfig, kill switch)", () => {
    function oversizedChunked(total: number) {
        let sent = 0;
        const stream = new ReadableStream<Uint8Array>({
            pull(controller) {
                if (sent >= total) return controller.close();
                const n = Math.min(16 * 1024, total - sent);
                sent += n;
                controller.enqueue(new Uint8Array(n).fill(0x61));
            },
        });
        const req = new Request("https://example.com/api/no-config", {
            method: "POST",
            headers: { "content-type": "text/plain" },
            body: stream,
            duplex: "half",
        } as RequestInit);
        return { req, sent: () => sent };
    }

    // A real apiHandler dispatch whose handler reads the body itself (like an un-migrated route).
    function readingDispatch(seen: { bytes: number }) {
        return apiHandler({
            POST: async (req: Request) => {
                seen.bytes = (await req.text()).length;
                return { ok: true };
            },
        });
    }

    it.each([
        ["routeConfig omitted", undefined],
        ["routeConfig with no populated keys", {}],
        ["rateLimit: false only", { rateLimit: false as const }],
    ])("%s: a chunked oversized body read by the handler is 413", async (_label, routeConfig) => {
        vi.stubEnv("API_JSON_MAX_BYTES", "4096");
        const seen = { bytes: 0 };
        const { req, sent } = oversizedChunked(50 * 1024 * 1024);

        const res = await composeMiddleware({ dispatch: readingDispatch(seen), routeConfig })(req);

        expect(res.status).toBe(413);
        expect(seen.bytes).toBe(0);
        expect(sent()).toBeLessThan(1024 * 1024);
    });

    it("routeConfig omitted: a declared oversized body is 413 before dispatch", async () => {
        vi.stubEnv("API_JSON_MAX_BYTES", "1024");
        const dispatch = vi.fn(async () => Response.json({ ok: true }));
        const body = "a".repeat(2000);
        const req = new Request("https://example.com/api/no-config", {
            method: "POST",
            headers: { "content-type": "application/json", "content-length": String(body.length) },
            body,
        });

        const res = await composeMiddleware({ dispatch })(req);

        expect(res.status).toBe(413);
        expect(dispatch).not.toHaveBeenCalled();
    });

    it("kill switch (MIDDLEWARE_ENABLED=false) still caps the body", async () => {
        vi.stubEnv("MIDDLEWARE_ENABLED", "false");
        vi.stubEnv("API_JSON_MAX_BYTES", "4096");
        const seen = { bytes: 0 };
        const { req } = oversizedChunked(50 * 1024 * 1024);

        const res = await composeMiddleware({
            dispatch: readingDispatch(seen),
            routeConfig: { auth: { action: "create" } },
        })(req);

        expect(res.status).toBe(413);
        expect(seen.bytes).toBe(0);
    });

    it("routeConfig omitted: a body under the cap reaches the handler intact", async () => {
        vi.stubEnv("API_JSON_MAX_BYTES", "1024");
        const dispatch = vi.fn(async (req: Request) => Response.json({ got: await req.text() }));
        const req = new Request("https://example.com/api/no-config", { method: "POST", body: "hello" });

        const res = await composeMiddleware({ dispatch })(req);

        expect(await res.json()).toEqual({ got: "hello" });
    });
});

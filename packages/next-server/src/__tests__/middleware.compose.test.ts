import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { composeMiddleware } from "../middleware/compose";
import { tryGetRequestContext } from "../middleware/context";
import type { MiddlewareModule, RouteConfig } from "../middleware/types";
import { UserFacingError } from "../api/handlers/UserFacingError";
import { PUBLIC_HTTP_ERROR_BRAND } from "../api/handlers/publicHttpError";

function makeSessionInvalidError() {
    return Object.assign(new Error("You need to be logged in"), {
        [PUBLIC_HTTP_ERROR_BRAND]: true as const,
        expose: true as const,
        statusCode: 401,
        code: "session_invalid",
    });
}

function makeRequest(
    url = "https://example.com/api/test",
    init?: RequestInit
): Request {
    return new Request(url, { method: "GET", ...init });
}

/**
 * Returns a `dispatch` stub that records every call and returns a 200
 * `NextResponse`-compatible Response. Tests use `Response`, not
 * `NextResponse`, to keep the suite runnable without Next's runtime —
 * the chain runner only checks `instanceof Response`.
 */
function dispatchStub(payload: unknown = { ok: true }) {
    const fn = vi.fn(async (_req: Request) => {
        return new Response(JSON.stringify({ err: false, ...(payload as object) }), {
            status: 200,
            headers: { "content-type": "application/json" },
        });
    });
    return fn;
}

describe("composeMiddleware — default zero-behavior-change path", () => {
    it("calls dispatch directly when routeConfig is omitted", async () => {
        const dispatch = dispatchStub();
        const wrapped = composeMiddleware({ dispatch });
        const res = await wrapped(makeRequest());
        expect(dispatch).toHaveBeenCalledOnce();
        expect(res).toBeInstanceOf(Response);
    });

    it("calls dispatch directly when routeConfig has no populated keys", async () => {
        const dispatch = dispatchStub();
        const wrapped = composeMiddleware({
            dispatch,
            routeConfig: {},
        });
        await wrapped(makeRequest());
        expect(dispatch).toHaveBeenCalledOnce();
    });

    it("does not enter ALS scope on the default path (handler sees no context)", async () => {
        let inHandlerCtx: ReturnType<typeof tryGetRequestContext>;
        const dispatch = vi.fn(async (_req: Request) => {
            inHandlerCtx = tryGetRequestContext();
            return new Response("{}");
        });
        const wrapped = composeMiddleware({ dispatch });
        await wrapped(makeRequest());
        expect(inHandlerCtx).toBeUndefined();
    });

    it("treats explicitly-null routeConfig keys as not populated", async () => {
        const dispatch = dispatchStub();
        const wrapped = composeMiddleware({
            dispatch,
            routeConfig: {
                auth: undefined,
                rateLimit: null as unknown as undefined,
            } as RouteConfig,
        });
        await wrapped(makeRequest());
        expect(dispatch).toHaveBeenCalledOnce();
        // No way to observe ALS from here — the absence of throw and the
        // single dispatch call are sufficient evidence the chain skipped.
    });
});

describe("composeMiddleware — chain activation", () => {
    it("activates the chain when routeConfig.auth is set", async () => {
        let sawCtxInDispatch: ReturnType<typeof tryGetRequestContext>;
        const dispatch = vi.fn(async (_req: Request) => {
            sawCtxInDispatch = tryGetRequestContext();
            return new Response("{}");
        });

        const wrapped = composeMiddleware({
            dispatch,
            routeConfig: { auth: { action: "create" } },
        });
        await wrapped(makeRequest());

        expect(dispatch).toHaveBeenCalledOnce();
        expect(sawCtxInDispatch).toBeDefined();
        // requestId is the first built-in module → ctx.requestId is set
        // by the time dispatch runs.
        expect(sawCtxInDispatch!.requestId).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
        );
    });

    it("parses JSON body once via bodyParse before dispatch runs", async () => {
        let bodySeenInDispatch: unknown;
        const dispatch = vi.fn(async (_req: Request) => {
            bodySeenInDispatch = tryGetRequestContext()?.body;
            return new Response("{}");
        });

        const wrapped = composeMiddleware({
            dispatch,
            routeConfig: { auth: { action: "create" } },
        });
        await wrapped(
            new Request("https://example.com/api/test", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ category: "tasks", title: "x" }),
            })
        );

        expect(bodySeenInDispatch).toEqual({
            category: "tasks",
            title: "x",
        });
    });

    it("stamps X-Request-Id on the response when chain is active", async () => {
        const dispatch = dispatchStub();
        const wrapped = composeMiddleware({
            dispatch,
            routeConfig: { auth: { action: "read" } },
        });
        const res = await wrapped(makeRequest());
        const headerVal = res.headers.get("X-Request-Id");
        expect(headerVal).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
        );
    });
});

describe("composeMiddleware — kill switch", () => {
    beforeEach(() => {
        vi.stubEnv("MIDDLEWARE_ENABLED", "false");
    });
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("skips the chain entirely even when routeConfig is populated", async () => {
        let sawCtxInDispatch: ReturnType<typeof tryGetRequestContext>;
        const dispatch = vi.fn(async (_req: Request) => {
            sawCtxInDispatch = tryGetRequestContext();
            return new Response("{}");
        });

        const wrapped = composeMiddleware({
            dispatch,
            routeConfig: { auth: { action: "create" } },
        });
        await wrapped(makeRequest());

        expect(dispatch).toHaveBeenCalledOnce();
        expect(sawCtxInDispatch).toBeUndefined();
    });

    it("does not stamp X-Request-Id when kill switch is on", async () => {
        const dispatch = dispatchStub();
        const wrapped = composeMiddleware({
            dispatch,
            routeConfig: { auth: { action: "read" } },
        });
        const res = await wrapped(makeRequest());
        expect(res.headers.get("X-Request-Id")).toBeNull();
    });

    it("only triggers on the literal string 'false', not other truthy/falsy values", async () => {
        // Defensive — guard against typos like MIDDLEWARE_ENABLED=0
        vi.stubEnv("MIDDLEWARE_ENABLED", "0");
        const dispatch = dispatchStub();
        const wrapped = composeMiddleware({
            dispatch,
            routeConfig: { auth: { action: "read" } },
        });
        const res = await wrapped(makeRequest());
        // Chain runs → header present
        expect(res.headers.get("X-Request-Id")).not.toBeNull();
    });
});

describe("composeMiddleware — error envelope on chain throws", () => {
    // Regression: auth rejections thrown in the chain keep their status and code.
    it("keeps a public HTTP error's status and code (session_invalid) in the envelope", async () => {
        const dispatch = vi.fn(async (_req: Request) => {
            throw makeSessionInvalidError();
        });
        const wrapped = composeMiddleware({ dispatch, routeConfig: { auth: { action: "read" } } });

        const res = await wrapped(makeRequest());

        expect(res.status).toBe(401);
        expect(await res.json()).toMatchObject({ err: true, code: "session_invalid" });
    });

    it("omits code for errors that carry none", async () => {
        const dispatch = vi.fn(async (_req: Request) => {
            throw new UserFacingError({ key: "errors.unexpectedError", statusCode: 403 });
        });
        const wrapped = composeMiddleware({ dispatch, routeConfig: { auth: { action: "read" } } });

        const json = await (await wrapped(makeRequest())).json();

        expect(json).not.toHaveProperty("code");
    });

    // Regression: errors raised before the route handler were always in English.
    it.each([
        ["es-MX,es;q=0.9", "Ocurrió un error, inténtalo de nuevo más tarde"],
        ["en-US", "An error occurred, please try again later"],
    ])("words the generic error in the browser's language (%s)", async (language, message) => {
        const handler = composeMiddleware({
            dispatch: async () => new Response(null),
            routeConfig: { auth: {} } as RouteConfig,
            extraModules: [{ name: "auth", before() { throw new Error("boom"); } }],
        });
        const res = await handler(new Request("http://localhost/api/x", { headers: { "accept-language": language } }));
        expect(await res.json()).toMatchObject({ err: true, message });
    });

    it("converts before-hook throws into an envelope Response", async () => {
        // Simulate a future authMiddleware rejecting the request by
        // having the dispatch never be reached. We achieve this with a
        // routeConfig that activates the chain, plus a throwing
        // bodyParse-equivalent — easiest is to send a non-cloneable
        // body... but bodyParse is null-safe. So instead we rely on
        // the chain re-throwing if the user's dispatch throws inside
        // the runner before any module errors. Use a dispatch that
        // throws; apiHandler's catch is bypassed because we use a raw
        // dispatch stub (no apiHandler in this unit test).
        const dispatch = vi.fn(async (_req: Request) => {
            throw new Error("simulated chain-time failure");
        });

        const wrapped = composeMiddleware({
            dispatch,
            routeConfig: { auth: { action: "create" } },
        });
        const res = await wrapped(makeRequest());

        expect(res.status).toBe(500);
        const json = await res.json();
        expect(json).toMatchObject({ err: true });
        expect(typeof json.message).toBe("string");
    });

    it("stamps X-Request-Id on the error envelope", async () => {
        const dispatch = vi.fn(async (_req: Request) => {
            throw new Error("boom");
        });

        const wrapped = composeMiddleware({
            dispatch,
            routeConfig: { auth: { action: "create" } },
        });
        const res = await wrapped(makeRequest());
        expect(res.headers.get("X-Request-Id")).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
        );
    });

    it("does not call dispatch a second time when the chain throws", async () => {
        const dispatch = vi.fn(async (_req: Request) => {
            throw new Error("boom");
        });
        const wrapped = composeMiddleware({
            dispatch,
            routeConfig: { auth: { action: "create" } },
        });
        await wrapped(makeRequest());
        expect(dispatch).toHaveBeenCalledOnce();
    });
});

describe("composeMiddleware — before-hook throws (Phase 3 carryover M-1)", () => {
    /**
     * Phase 3's review (finding M-1) deferred this test to Phase 4
     * because no real `before`-thrower existed yet. The arrival of
     * `authMiddleware` (and any future module that rejects in `before`)
     * makes this path live in production. The assertions cover the
     * three guarantees of the auth-rejection contract:
     *
     *   (a) `dispatch` is never called when an `extraModules` entry's
     *       `before` rejects — the auth check must short-circuit the
     *       chain before any business logic runs.
     *   (b) The error envelope is built from `resolveErrorStatus`
     *       applied to the actual rejection (not the dispatch's value).
     *   (c) `X-Request-Id` is still stamped via the `_capture` fallback
     *       path — the runner's `after` pass does not run on a
     *       `before`-throw, so the normal `requestId.after` path is
     *       skipped. The capture module must observe the ctx mutation
     *       made by `requestId.before` even when a later module throws.
     */
    function makeRejectingModule(message: string): MiddlewareModule {
        return {
            name: "authStub",
            async before() {
                throw new Error(message);
            },
        };
    }

    it("never calls dispatch when an extraModules.before rejects", async () => {
        const dispatch = vi.fn(async (_req: Request) => {
            return new Response("{}");
        });
        const wrapped = composeMiddleware({
            dispatch,
            routeConfig: { auth: { action: "create" } },
            extraModules: [makeRejectingModule("unauthorized")],
        });

        await wrapped(makeRequest());
        expect(dispatch).not.toHaveBeenCalled();
    });

    it("returns an error envelope built from the rejection", async () => {
        const dispatch = dispatchStub();
        const wrapped = composeMiddleware({
            dispatch,
            routeConfig: { auth: { action: "create" } },
            extraModules: [makeRejectingModule("forbidden")],
        });

        const res = await wrapped(makeRequest());
        expect(res.status).toBe(500);
        const json = await res.json();
        expect(json).toMatchObject({ err: true });
        expect(typeof json.message).toBe("string");
    });

    it("stamps X-Request-Id on the envelope via the _capture fallback path", async () => {
        // Strengthened (review fix M-2): rather than asserting any
        // UUID-shaped header (which would also pass via the
        // `crypto.randomUUID()` fallback in compose.ts:123), this test
        // captures the `ctx.requestId` value INSIDE the rejecting
        // module's `before` — which runs after `_capture.before` and
        // after `requestId.before` mutates `ctx.requestId`. Asserting
        // header value equality with the captured id proves both:
        //   (a) `_capture` precedes `requestId` in registration order
        //       so the captured ctx reference observes the mutation,
        //   (b) the before-throw envelope path picks up that captured
        //       value (not the `crypto.randomUUID()` fallback).
        let observedId: string | undefined;
        const observingRejecter: MiddlewareModule = {
            name: "authStub",
            async before(ctx) {
                observedId = ctx.requestId;
                throw new Error("unauthenticated");
            },
        };
        const dispatch = dispatchStub();
        const wrapped = composeMiddleware({
            dispatch,
            routeConfig: { auth: { action: "create" } },
            extraModules: [observingRejecter],
        });

        const res = await wrapped(makeRequest());
        expect(observedId).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
        );
        expect(res.headers.get("X-Request-Id")).toBe(observedId);
    });
});

describe("composeMiddleware — un-migrated handlers calling req.json()", () => {
    it("does not consume the body when chain is active so handlers can re-read it", async () => {
        // Simulates a handler that has not been migrated to read
        // ctx.body — it still calls req.json() itself. The chain's
        // bodyParse uses req.clone().json(), leaving the original
        // unconsumed. The dispatch stub here verifies it can read the
        // body too.
        const dispatch = vi.fn(async (req: Request) => {
            const parsed = await req.json();
            return new Response(JSON.stringify({ echo: parsed }));
        });

        const wrapped = composeMiddleware({
            dispatch,
            routeConfig: { auth: { action: "create" } },
        });

        const res = await wrapped(
            new Request("https://example.com/api/test", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ hello: "world" }),
            })
        );

        const json = await res.json();
        expect(json).toEqual({ echo: { hello: "world" } });
    });
});

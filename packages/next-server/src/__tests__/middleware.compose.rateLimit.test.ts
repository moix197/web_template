/**
 * Framework integration tests for Phase 2's `composeMiddleware` header-merge
 * extension. These tests verify that:
 *
 *  (1) A chain module that throws a `UserFacingError` subclass with a `headers`
 *      field produces a 429 response carrying all 4 rate-limit headers AND
 *      `X-Request-Id` — the two concerns coexist without collision.
 *
 *  (2) A plain `UserFacingError` (no `headers` field) thrown from the same chain
 *      produces the standard envelope with no extra rate-limit headers — the
 *      extension is strictly additive and does not break the existing path.
 *
 *  (3) ADVERSARIAL — a `UserFacingError` subclass whose `headers` map contains
 *      a stray `X-Request-Id` entry: the framework's stamped request id MUST
 *      survive unchanged. This locks the merge-order invariant (rate-limit headers
 *      merged FIRST, `X-Request-Id` stamp LAST → framework always wins).
 *
 * `RateLimitError` is NOT imported here — `@moix197/rate-limit` is not a
 * dependency of `@moix197/next-server`. Instead, a local `FakeRateLimitError`
 * subclass is constructed that matches the duck-type contract that
 * `composeMiddleware` reads. This keeps the suite self-contained and tests the
 * framework's generic `err.headers` mechanism, not the concrete error class.
 */
import { describe, it, expect, vi } from "vitest";
import { composeMiddleware } from "../middleware/compose";
import { UserFacingError } from "../api/handlers/UserFacingError";
import type { MiddlewareModule } from "../middleware/types";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRequest(url = "https://example.com/api/test"): Request {
    return new Request(url, { method: "GET" });
}

function dispatchStub(payload: unknown = { ok: true }) {
    return vi.fn(async (_req: Request) =>
        new Response(JSON.stringify({ err: false, ...(payload as object) }), {
            status: 200,
            headers: { "content-type": "application/json" },
        })
    );
}

/**
 * Local stand-in for `RateLimitError`. Has the same duck-type contract
 * (`statusCode = 429`, `headers: Record<string, string>`) that
 * `composeMiddleware` reads — without importing from `@moix197/rate-limit`.
 */
class FakeRateLimitError extends UserFacingError {
    readonly headers: Record<string, string>;
    constructor(headers?: Record<string, string>) {
        super("Rate limit exceeded. Retry after 60s.", 429);
        this.name = "FakeRateLimitError";
        this.headers = headers ?? {
            "X-RateLimit-Limit": "5",
            "X-RateLimit-Remaining": "0",
            "X-RateLimit-Reset": "1700000060",
            "Retry-After": "60",
        };
    }
}

function makeThrowingModule(err: Error): MiddlewareModule {
    return {
        name: "rateLimitStub",
        async before() {
            throw err;
        },
    };
}

// ---------------------------------------------------------------------------
// Test cases
// ---------------------------------------------------------------------------

describe("composeMiddleware — RateLimitError header pass-through (Phase 2)", () => {
    it("(1) produces 429 with all 4 rate-limit headers when FakeRateLimitError is thrown", async () => {
        const wrapped = composeMiddleware({
            dispatch: dispatchStub(),
            routeConfig: { rateLimit: { strategy: "fixed-window", limit: 5, windowMs: 10_000 } as any },
            extraModules: [makeThrowingModule(new FakeRateLimitError())],
        });

        const res = await wrapped(makeRequest());
        expect(res.status).toBe(429);
        expect(res.headers.get("X-RateLimit-Limit")).toBe("5");
        expect(res.headers.get("X-RateLimit-Remaining")).toBe("0");
        expect(res.headers.get("X-RateLimit-Reset")).toBe("1700000060");
        expect(res.headers.get("Retry-After")).toBe("60");
    });

    it("(1) X-Request-Id is present on the 429 response alongside rate-limit headers", async () => {
        const wrapped = composeMiddleware({
            dispatch: dispatchStub(),
            routeConfig: { rateLimit: { strategy: "fixed-window", limit: 5, windowMs: 10_000 } as any },
            extraModules: [makeThrowingModule(new FakeRateLimitError())],
        });

        const res = await wrapped(makeRequest());
        expect(res.status).toBe(429);
        expect(res.headers.get("X-Request-Id")).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
        );
    });

    it("(1) response body is the canonical { err: true, message } shape", async () => {
        const wrapped = composeMiddleware({
            dispatch: dispatchStub(),
            routeConfig: { rateLimit: { strategy: "fixed-window", limit: 5, windowMs: 10_000 } as any },
            extraModules: [makeThrowingModule(new FakeRateLimitError())],
        });

        const res = await wrapped(makeRequest());
        const json = await res.json();
        expect(json).toMatchObject({ err: true, message: expect.any(String) });
    });

    it("(2) plain UserFacingError (no headers field) produces standard envelope with no rate-limit headers", async () => {
        const plainErr = new UserFacingError("Not found", 404);
        const wrapped = composeMiddleware({
            dispatch: dispatchStub(),
            routeConfig: { auth: { action: "read" } },
            extraModules: [makeThrowingModule(plainErr)],
        });

        const res = await wrapped(makeRequest());
        expect(res.status).toBe(404);
        expect(res.headers.get("X-RateLimit-Limit")).toBeNull();
        expect(res.headers.get("X-RateLimit-Remaining")).toBeNull();
        expect(res.headers.get("X-RateLimit-Reset")).toBeNull();
        expect(res.headers.get("Retry-After")).toBeNull();
        // X-Request-Id is still stamped
        expect(res.headers.get("X-Request-Id")).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
        );
    });

    it("(2) plain UserFacingError still has { err: true, message } body", async () => {
        const plainErr = new UserFacingError("Forbidden", 403);
        const wrapped = composeMiddleware({
            dispatch: dispatchStub(),
            routeConfig: { auth: { action: "read" } },
            extraModules: [makeThrowingModule(plainErr)],
        });

        const res = await wrapped(makeRequest());
        const json = await res.json();
        expect(json).toMatchObject({ err: true, message: expect.any(String) });
    });

    it("(3) ADVERSARIAL: stray X-Request-Id in error.headers is overwritten by framework stamp", async () => {
        // The attacker supplies a headers map containing X-Request-Id.
        // The framework's stamp (from capturedCtx.requestId) must win because
        // the merge order is: rate-limit headers FIRST, X-Request-Id stamp LAST.
        const strayRequestId = "00000000-0000-0000-0000-adversarial999";
        const adversarialErr = new FakeRateLimitError({
            "X-RateLimit-Limit": "5",
            "X-RateLimit-Remaining": "0",
            "X-RateLimit-Reset": "1700000060",
            "Retry-After": "60",
            "X-Request-Id": strayRequestId, // stray entry
        });

        let capturedRequestId: string | undefined;
        const observingModule: MiddlewareModule = {
            name: "observer",
            async before(ctx) {
                capturedRequestId = ctx.requestId;
                // do not throw — let the next module throw
            },
        };
        const throwingModule = makeThrowingModule(adversarialErr);

        const wrapped = composeMiddleware({
            dispatch: dispatchStub(),
            routeConfig: { rateLimit: { strategy: "fixed-window", limit: 5, windowMs: 10_000 } as any },
            extraModules: [observingModule, throwingModule],
        });

        const res = await wrapped(makeRequest());
        const responseRequestId = res.headers.get("X-Request-Id");

        // The framework's own request id must survive — not the adversarial value.
        expect(responseRequestId).not.toBe(strayRequestId);
        // It should be a real UUID matching the captured ctx.requestId.
        expect(responseRequestId).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
        );
        expect(responseRequestId).toBe(capturedRequestId);
    });
});

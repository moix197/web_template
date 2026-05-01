import type { MiddlewareModule } from "../types";

/**
 * Built-in module: assigns a UUID to `ctx.requestId` and stamps the
 * `X-Request-Id` header on the outgoing response.
 *
 * The header stamp uses `instanceof Response` because route handlers
 * may return either a raw value (then wrapped by `apiHandler`) or an
 * already-built `Response`. When the result is a plain object we
 * cannot mutate response headers from here — `apiHandler` builds the
 * `NextResponse` after this hook runs. In that case we no-op; the
 * header still ends up on the response only when the handler builds
 * the `Response` itself, which is the documented contract.
 *
 * For the typical case (handler returns a value, `apiHandler` wraps),
 * the request id is still stored on `ctx` and downstream observability
 * code can include it in log lines without depending on the response
 * header being set here.
 */
export const requestId: MiddlewareModule = {
    name: "requestId",
    before(ctx) {
        ctx.requestId = crypto.randomUUID();
    },
    after(ctx, result) {
        if (result instanceof Response) {
            try {
                result.headers.set("X-Request-Id", ctx.requestId);
            } catch {
                // headers may be immutable on certain Response variants
            }
        }
    },
};

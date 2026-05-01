import { AsyncLocalStorage } from "node:async_hooks";
import type { RequestContext } from "./types";

/**
 * Single ALS instance for the entire framework. Coexisting with another
 * ALS store (e.g. one defined in a feature plan) is silently incorrect —
 * downstream code reading from the wrong store will see undefined context
 * with no error. The framework owns this store; feature modules read from
 * it via `getRequestContext()` rather than instantiating their own.
 */
const requestContextStore = new AsyncLocalStorage<RequestContext>();

/**
 * Enter the request scope. Every API route handler runs inside this
 * callback; the chain runner is responsible for calling it exactly once
 * per request, wrapping the entire forward → handler → after pipeline.
 */
export function runWithRequestContext<T>(
    ctx: RequestContext,
    fn: () => Promise<T>
): Promise<T> {
    return requestContextStore.run(ctx, fn);
}

/**
 * Read the current request context. Throws if called outside a request
 * scope — calling code that needs graceful fallback should use
 * `tryGetRequestContext()` instead.
 *
 * Edge runtime caveat: `AsyncLocalStorage` is unavailable on the edge
 * runtime. Routes that opt into `runtime = "edge"` cannot use this
 * framework; they must keep inline auth and skip `routeConfig`.
 */
export function getRequestContext(): RequestContext {
    const ctx = requestContextStore.getStore();
    if (!ctx) {
        throw new Error("getRequestContext() called outside request scope");
    }
    return ctx;
}

/**
 * Read the current request context, returning `undefined` if no scope is
 * active. Use this in code that may run both inside a request (HTTP
 * handler) and outside one (cron job, background worker, lifecycle hook
 * triggered by a non-HTTP path).
 */
export function tryGetRequestContext(): RequestContext | undefined {
    return requestContextStore.getStore();
}

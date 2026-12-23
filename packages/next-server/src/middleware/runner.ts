import { runWithRequestContext } from "./context";
import type { MiddlewareModule, RequestContext } from "./types";

export interface RunMiddlewareChainArgs<TResult = unknown> {
    /** Module list in registration order (forward pass order). */
    modules: MiddlewareModule[];
    /** Per-module config keyed by `module.name`. */
    configs: Record<string, unknown>;
    /** The actual route handler. May read `ctx` via `getRequestContext()`. */
    handler: (req: Request, ctx: RequestContext) => Promise<TResult>;
    /** The incoming request. */
    req: Request;
}

/**
 * Drives the middleware chain for a single request.
 *
 * Lifecycle:
 *  1. Build initial `RequestContext` and enter the ALS scope.
 *  2. Forward pass — for each module, call `before(ctx, cfg)` in
 *     registration order. A throw skips remaining `before` hooks and
 *     skips the handler entirely.
 *  3. Handler — runs only if no `before` threw. Result is captured.
 *  4. Reverse `after` pass — for each visited module (in reverse order),
 *     call `after(ctx, result, cfg)`. A throw here aborts subsequent
 *     `after` hooks and triggers the error pass.
 *  5. Error pass (only on throw) — for each visited module (in reverse
 *     order), call `error(ctx, err, cfg)`. Each call is wrapped so that
 *     a secondary exception does not mask the original error path; once
 *     the loop finishes, the original error is re-thrown.
 *
 * "Visited" = any module whose `before` started executing. A module
 * whose `before` was never reached (because an earlier `before` threw)
 * does not get its `error` hook fired.
 */
export async function runMiddlewareChain<TResult = unknown>({
    modules,
    configs,
    handler,
    req,
}: RunMiddlewareChainArgs<TResult>): Promise<TResult> {
    const ctx = buildInitialContext(req);

    return runWithRequestContext(ctx, async () => {
        const visited: MiddlewareModule[] = [];
        let beforeThrew = false;
        let beforeError: unknown;

        // Forward pass — `before` hooks
        for (const mod of modules) {
            visited.push(mod);
            try {
                await mod.before?.(ctx, configs[mod.name]);
            } catch (err) {
                beforeThrew = true;
                beforeError = err;
                break;
            }
        }

        if (beforeThrew) {
            await runErrorPass(visited, ctx, beforeError, configs);
            throw beforeError;
        }

        // Handler
        let result: TResult;
        try {
            // ctx.req, not req: bodyParse swaps in a body-capped request.
            result = await handler(ctx.req, ctx);
        } catch (err) {
            await runErrorPass(visited, ctx, err, configs);
            throw err;
        }

        // Reverse `after` pass
        for (const mod of [...visited].reverse()) {
            try {
                await mod.after?.(ctx, result, configs[mod.name]);
            } catch (err) {
                await runErrorPass(visited, ctx, err, configs);
                throw err;
            }
        }

        return result;
    });
}

/**
 * Builds the per-request context with default values. All other fields
 * (`userToken`, `tenantId`, etc.) are populated by middleware modules
 * during the forward pass.
 */
function buildInitialContext(req: Request): RequestContext {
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

/**
 * Reverse-order error pass. Each `error` hook is awaited individually;
 * if a hook itself throws, that secondary exception propagates out
 * immediately and any remaining `error` hooks do NOT fire — by design,
 * since suppressing secondary exceptions silently would hide bugs in
 * error handlers themselves.
 */
async function runErrorPass(
    visited: MiddlewareModule[],
    ctx: RequestContext,
    err: unknown,
    configs: Record<string, unknown>
): Promise<void> {
    for (const mod of [...visited].reverse()) {
        if (!mod.error) continue;
        await mod.error(ctx, err, configs[mod.name]);
    }
}

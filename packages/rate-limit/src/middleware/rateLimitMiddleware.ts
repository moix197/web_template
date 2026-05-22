import type { MiddlewareModule, RequestContext } from "@moix197/next-server";
import type { RateLimitDeps, RateLimitPolicy } from "../types.js";
import { rateLimit } from "../rateLimit.js";

/**
 * Extends `RateLimitPolicy` with an optional `deps` field for dependency
 * injection (primarily for testing). The `deps` field is not part of the
 * public `RateLimitPolicy` type so that route configs stay clean; it is
 * threaded through by the middleware to `rateLimit()` when present.
 */
export type RateLimitMiddlewareConfig = RateLimitPolicy & { deps?: RateLimitDeps };

/**
 * Middleware module that enforces rate limiting per the route's
 * `routeConfig.rateLimit` policy.
 *
 * The `before` hook calls `rateLimit(ctx.req, cfg)`. In enforce mode,
 * `rateLimit` throws `RateLimitError` when the limit is exceeded —
 * the error propagates to the chain's error pass and is converted to a
 * 429 response by `composeMiddleware`'s outer catch, which also merges
 * the `RateLimitError.headers` onto the response.
 *
 * No `after` or `error` hook — rate limiting has no teardown.
 */
export const rateLimitMiddleware: MiddlewareModule<RateLimitMiddlewareConfig> = {
  name: "rateLimit",
  async before(ctx: RequestContext, cfg: RateLimitMiddlewareConfig): Promise<void> {
    await rateLimit(ctx.req, cfg, cfg.deps);
  },
};

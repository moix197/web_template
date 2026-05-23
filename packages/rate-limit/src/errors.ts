import { UserFacingError } from "@moix197/next-server";

interface RateLimitErrorParams {
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfter: number;
}

/**
 * Thrown by `rateLimit()` when a request exceeds the configured limit
 * in enforce mode (`observe: false` or unset).
 *
 * The `headers` map carries all four rate-limit response headers.
 * `composeMiddleware`'s outer catch reads this field and merges the
 * headers onto the 429 response before stamping `X-Request-Id`.
 */
export class RateLimitError extends UserFacingError {
  readonly headers: Record<string, string>;

  constructor({ limit, remaining, resetAt, retryAfter }: RateLimitErrorParams) {
    super(`Rate limit exceeded. Retry after ${retryAfter}s.`, 429);
    this.name = "RateLimitError";
    this.headers = {
      "X-RateLimit-Limit": String(limit),
      "X-RateLimit-Remaining": String(remaining),
      "X-RateLimit-Reset": String(Math.floor(resetAt / 1000)),
      "Retry-After": String(retryAfter),
    };
  }
}

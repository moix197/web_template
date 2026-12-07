/**
 * Thrown synchronously at policy-construction or dispatch time when a
 * `RateLimitPolicy` is malformed (e.g. `rate < 1`, missing `burst`, etc.).
 * Not a request-level error — this indicates a programming mistake in the
 * route configuration, not a client being throttled.
 */
export class RateLimitPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RateLimitPolicyError";
  }
}

/**
 * What a `keyBy: ["ip"]` policy does when no client IP is known (no
 * `VERCEL`, no `RATE_LIMIT_TRUSTED_PROXY`). Without it the limit is skipped.
 */
export interface NoIpFallback {
  /**
   * Key by the authenticated tenant membership (`userTenantId` from the
   * request context, set by `authMiddleware`, which runs before the
   * rate-limit middleware) instead, keeping the policy's own limit. Requests
   * with no membership in the context fall through: unauthenticated ones,
   * and authenticated ones without tenant context (routes with no
   * `auth.tenantIdFrom`); with no `siteWideLimit` those are skipped.
   */
  byUser?: boolean;
  /**
   * Count every remaining no-IP request in ONE site-wide bucket with this
   * limit per window. For unauthenticated endpoints that send email or
   * write: bounds abuse when per-IP limits can't work. Size it well above
   * the per-IP limit so normal traffic of a small deployment is unaffected
   * (one client can exhaust it for everyone, so it is a backstop, not a
   * per-client limit). Not supported for token-bucket policies.
   */
  siteWideLimit?: number;
}

export interface RateLimitPolicyBase {
  limit: number;
  windowMs: number;
  keyBy?: Array<"userTenantId" | "tenantId" | "ip" | "apiKey" | "route" | string>;
  key?: string;
  prefix?: string;
  observe?: boolean;
  /**
   * Counter must be shared across instances (fixed-window only). Uses Redis
   * when healthy, otherwise the registered durable store
   * (`setDurableRateLimitStore`); never the per-process memory store. With
   * neither available, or when the durable store errors, `rateLimit` throws
   * (fail closed) instead of allowing the request.
   */
  durable?: boolean;
  /**
   * With `durable`: count only in the registered durable store, even while
   * Redis is healthy (Redis only when no durable store is registered). A
   * Redis flap then can't move the count between stores (each restarting
   * at 0, up to 2x the limit per flap). For low-volume, money- or
   * email-sensitive limits; every hit is a Mongo write.
   */
  pinDurableStore?: boolean;
  /** No-client-IP behaviour for `keyBy: ["ip"]` policies; see `NoIpFallback`. */
  noIpFallback?: NoIpFallback;
}

export type RateLimitPolicy =
  | (RateLimitPolicyBase & { strategy: "fixed-window" })
  | (RateLimitPolicyBase & { strategy: "sliding-window" })
  | (RateLimitPolicyBase & { strategy: "token-bucket"; burst: number; rate: number });

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfter: number;
}

export interface RateLimitStore {
  get(key: string): Promise<{ count: number; expiresAt: number } | null>;
  increment(key: string, windowMs: number, amount?: number): Promise<{ count: number; expiresAt: number }>;
}

export interface Clock { now(): number }
export interface RateLimitLogger { warn(msg: string, meta?: Record<string, unknown>): void }

/** The only ioredis method the Redis store calls (a full `Redis` client satisfies it). */
export type RedisEvalClient = Pick<import("ioredis").Redis, "eval">;

export interface RateLimitDeps {
  getRedis?: () => RedisEvalClient;
  isRedisHealthy?: () => Promise<boolean>;
  clock?: Clock;
  logger?: RateLimitLogger;
  store?: RateLimitStore;
  /** Overrides the registered durable store for `durable: true` policies (tests). */
  durableStore?: RateLimitStore;
  getRequestId?: () => string | undefined;
}

export type WebhookSource = "paypal" | "mercadopago" | "gmail" | "generic";

export interface WebhookRateLimitConfig {
  deriveKey(req: import("next/server").NextRequest): string;
  defaultPolicy: RateLimitPolicy;
}

/**
 * Canonical default rate-limit policy applied to every route that does not
 * specify its own policy. Fixed-window, 400 requests per minute, keyed by IP;
 * with no client IP, keyed by the authenticated membership (userTenantId)
 * when `authMiddleware` resolved one, else skipped.
 */
export const DEFAULT_RATE_LIMIT_POLICY: RateLimitPolicy = {
  strategy: "fixed-window",
  limit: 400,
  windowMs: 60_000,
  keyBy: ["ip"],
  noIpFallback: { byUser: true },
} as const;

/**
 * Union type for a rate-limit policy or the opt-out sentinel (`false`).
 * Use `false` to disable rate-limiting entirely on a route (e.g. health
 * checks, internal tooling). No type cast is required — `RouteConfig.rateLimit`
 * accepts this type directly.
 */
export type RateLimitPolicyOrOptOut = RateLimitPolicy | false;

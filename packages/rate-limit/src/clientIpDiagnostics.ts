import { isPrivateOrLoopbackIp, resolveTrustedProxyHops } from "./extractIp";

type Env = Record<string, string | undefined>;

/**
 * Startup problem with the client-IP configuration, or null. In production
 * (or with `RATE_LIMIT_REQUIRE_CLIENT_IP=true`) a deployment needs either
 * `VERCEL` or a valid `RATE_LIMIT_TRUSTED_PROXY` hop count: otherwise no
 * request has a client IP and every per-IP limit is skipped.
 */
export function describeClientIpConfigProblem(env: Env = process.env): string | null {
  const strict = env.RATE_LIMIT_REQUIRE_CLIENT_IP === "true";
  if (env.NODE_ENV !== "production" && !strict) return null;
  if (env.VERCEL || resolveTrustedProxyHops(env.RATE_LIMIT_TRUSTED_PROXY) > 0) return null;
  const raw = env.RATE_LIMIT_TRUSTED_PROXY?.trim();
  const invalid = raw && !["0", "false"].includes(raw.toLowerCase())
    ? `RATE_LIMIT_TRUSTED_PROXY="${raw.slice(0, 20)}" is not a valid hop count.`
    : "Neither VERCEL nor RATE_LIMIT_TRUSTED_PROXY is set.";
  return [
    "[rate-limit] PER-IP RATE LIMITS ARE DISABLED: no client IP can be determined.",
    `  ${invalid}`,
    "  Every keyBy:[\"ip\"] limit (global 400/min, auth, upload, webhooks) is skipped; unauthenticated",
    "  email/write endpoints fall back to one site-wide no-IP bucket per endpoint.",
    "  Fix: put the app behind a reverse proxy that APPENDS X-Forwarded-For",
    "    (nginx: proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;),",
    "    set RATE_LIMIT_TRUSTED_PROXY to the number of such proxies (1 for one nginx),",
    "    and bind the app port to localhost (APP_BIND_ADDRESS=127.0.0.1) or firewall it.",
    "  Set RATE_LIMIT_REQUIRE_CLIENT_IP=true to refuse to start in this state.",
  ].join("\n");
}

/**
 * Boot-time check: logs the problem at error level on every boot, or throws
 * when `RATE_LIMIT_REQUIRE_CLIENT_IP=true` (opt-in strict mode).
 */
export function checkClientIpConfiguration(
  env: Env = process.env,
  logError: (message: string) => void = console.error,
): void {
  const problem = describeClientIpConfigProblem(env);
  if (!problem) return;
  if (env.RATE_LIMIT_REQUIRE_CLIENT_IP === "true") throw new Error(problem);
  logError(problem);
}

// Consecutive requests resolving to one non-public address before warning.
const SAME_PRIVATE_IP_THRESHOLD = 20;
const proxyCheck = { done: false, lastIp: "", streak: 0 };

/** Exported ONLY for testing — not on the server barrel. */
export function __resetProxyMisconfigCheck(): void {
  Object.assign(proxyCheck, { done: false, lastIp: "", streak: 0 });
}

/**
 * Feeds one resolved client IP (hop count set). Returns a warning once when
 * the first requests all resolve to the same private / loopback address:
 * the proxy is not appending X-Forwarded-For (e.g. nginx sets only
 * X-Real-IP), so every client shares the proxy's bucket. Stops checking at
 * the first public address.
 */
export function noteResolvedClientIp(ip: string): string | null {
  if (proxyCheck.done || process.env.VERCEL || resolveTrustedProxyHops() === 0) return null;
  if (!isPrivateOrLoopbackIp(ip)) {
    proxyCheck.done = true;
    return null;
  }
  proxyCheck.streak = ip === proxyCheck.lastIp ? proxyCheck.streak + 1 : 1;
  proxyCheck.lastIp = ip;
  if (proxyCheck.streak < SAME_PRIVATE_IP_THRESHOLD) return null;
  proxyCheck.done = true;
  return (
    `rate limit: the last ${SAME_PRIVATE_IP_THRESHOLD} requests all resolved to client IP ${ip} ` +
    "(private/loopback): the reverse proxy is probably not appending X-Forwarded-For, so every " +
    "client shares one bucket. nginx: proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; " +
    "and check RATE_LIMIT_TRUSTED_PROXY matches the number of proxies"
  );
}

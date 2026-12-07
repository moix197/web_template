import { isIP } from "node:net";

/** Anything with Fetch-style headers (`Request`, `NextRequest`). */
export interface IpSource {
  headers: { get(name: string): string | null };
}

const MAX_IP_TEXT_LENGTH = 64;
const IPV4_WITH_PORT = /^(\d{1,3}(?:\.\d{1,3}){3}):\d{1,5}$/;
const BRACKETED_IPV6 = /^\[([^\]]+)\](?::\d{1,5})?$/;
const IPV4_MAPPED_HEX = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/;

/**
 * `RATE_LIMIT_TRUSTED_PROXY` as a hop count: how many reverse proxies in
 * front of the app append to `X-Forwarded-For`. Unset / "false" / "0" /
 * invalid → 0 (forwarded headers ignored); "true" → 1; "N" → N.
 */
export function resolveTrustedProxyHops(raw = process.env.RATE_LIMIT_TRUSTED_PROXY): number {
  const value = raw?.trim().toLowerCase() ?? "";
  if (value === "true") return 1;
  if (!/^\d{1,2}$/.test(value)) return 0;
  return Number(value);
}

/** Canonical IPv6 text (lowercase, compressed); IPv4-mapped addresses become IPv4. */
function canonicalIpv6(ip: string): string {
  const canonical = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  const mapped = IPV4_MAPPED_HEX.exec(canonical);
  if (!mapped) return canonical;
  const [high, low] = [parseInt(mapped[1], 16), parseInt(mapped[2], 16)];
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}

/**
 * Returns `raw` as a canonical IPv4 / IPv6 address, or null when it isn't
 * one. Strips a port (`1.2.3.4:80`, `[::1]:80`) and an IPv6 zone id.
 */
export function normalizeIp(raw: string | null | undefined): string | null {
  let value = raw?.trim() ?? "";
  if (value.length === 0 || value.length > MAX_IP_TEXT_LENGTH) return null;
  const bracketed = BRACKETED_IPV6.exec(value);
  if (bracketed) value = bracketed[1];
  else value = IPV4_WITH_PORT.exec(value)?.[1] ?? value;
  value = value.replace(/%.*$/, "");
  const version = isIP(value);
  if (version === 4) return value;
  if (version === 6) return canonicalIpv6(value);
  return null;
}

/**
 * Client address from `X-Forwarded-For` written by `hops` trusted proxies:
 * each appends the address it received the connection from, so the client
 * is the `hops`-th entry from the right. Entries further left were supplied
 * by the client and are never used.
 */
function clientFromForwardedFor(header: string, hops: number): string | null {
  const entries = header.split(",").map((entry) => entry.trim()).filter(Boolean);
  if (entries.length === 0) return null;
  return normalizeIp(entries[Math.max(0, entries.length - hops)]);
}

/**
 * The client IP used by every IP-keyed rate limit, or null when there is no
 * trustworthy, syntactically valid address.
 *
 * - `VERCEL` set: Vercel's `x-real-ip` (the platform overwrites it and
 *   `x-forwarded-for`; clients can't spoof either).
 * - `RATE_LIMIT_TRUSTED_PROXY=N` (or "true" = 1): the N-th
 *   `x-forwarded-for` entry from the right; `x-real-ip` only when the proxy
 *   sent no `x-forwarded-for`.
 * - Otherwise forwarded headers are ignored (a direct client could write
 *   them); only a runtime-provided `req.ip` is used.
 */
export function extractIp(req: IpSource): string | null {
  if (process.env.VERCEL) {
    return normalizeIp(req.headers.get("x-real-ip"))
      ?? clientFromForwardedFor(req.headers.get("x-forwarded-for") ?? "", 1);
  }
  const hops = resolveTrustedProxyHops();
  if (hops > 0) {
    const forwarded = req.headers.get("x-forwarded-for");
    if (forwarded) return clientFromForwardedFor(forwarded, hops);
    const real = normalizeIp(req.headers.get("x-real-ip"));
    if (real) return real;
  }
  // `ip` exists at runtime on some Next.js versions but not in the Request type.
  const runtimeIp = (req as { ip?: unknown }).ip;
  return typeof runtimeIp === "string" ? normalizeIp(runtimeIp) : null;
}

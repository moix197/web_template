import { BlockList, isIP } from "node:net";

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
  // Both capture groups always participate in a match.
  const [, highHex = "", lowHex = ""] = mapped;
  const [high, low] = [parseInt(highHex, 16), parseInt(lowHex, 16)];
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
  if (bracketed) value = bracketed[1] ?? value; // the group always participates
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
 * by the client and are never used. Fewer entries than hops means a proxy
 * did not append (misconfigured or bypassed): no trusted address, null.
 */
function clientFromForwardedFor(header: string, hops: number): string | null {
  const entries = header.split(",").map((entry) => entry.trim()).filter(Boolean);
  if (entries.length < hops) return null;
  return normalizeIp(entries[entries.length - hops]);
}

/**
 * The client IP used by every IP-keyed rate limit, or null when there is no
 * trustworthy, syntactically valid address.
 *
 * - `VERCEL` set: Vercel's `x-real-ip` (the platform overwrites it and
 *   `x-forwarded-for`; clients can't spoof either). Trusted blindly: never
 *   set `VERCEL` on a self-hosted deployment.
 * - `RATE_LIMIT_TRUSTED_PROXY=N` (or "true" = 1): the N-th
 *   `x-forwarded-for` entry from the right. The proxy MUST append to XFF
 *   (nginx: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`).
 *   Self-hosted Next.js always fills XFF (from the socket when absent), so
 *   the `x-real-ip` branch is effectively unreachable there: a proxy that
 *   only sets `X-Real-IP` makes every client resolve to the proxy's address.
 * - Otherwise forwarded headers are ignored (a direct client could write
 *   them); only a runtime-provided `req.ip` (absent on Next.js 15+) is used.
 *
 * Returns the full address (for logs); limiter keys use `ipRateLimitKey`.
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

/** "2001:db8:0:1:2:3:4:5" from a canonical (possibly "::"-compressed) IPv6. */
function expandIpv6(ip: string): string[] {
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  if (tail === undefined) return left;
  const right = tail ? tail.split(":") : [];
  return [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right];
}

/**
 * Limiter key for a client address: IPv4 as is, IPv6 by its /64 prefix
 * (one subscriber usually gets a whole /64, so per-/128 keys let a single
 * client rotate through billions of buckets).
 */
export function ipRateLimitKey(ip: string): string {
  if (isIP(ip) !== 6) return ip;
  const prefix = expandIpv6(ip).slice(0, 4).map((group) => parseInt(group, 16).toString(16));
  return `${prefix.join(":")}::/64`;
}

/** `extractIp` reduced to its limiter key (`ipRateLimitKey`), or null. */
export function clientIpKey(req: IpSource): string | null {
  const ip = extractIp(req);
  return ip === null ? null : ipRateLimitKey(ip);
}

const NON_PUBLIC_RANGES = new BlockList();
NON_PUBLIC_RANGES.addSubnet("10.0.0.0", 8, "ipv4");
NON_PUBLIC_RANGES.addSubnet("172.16.0.0", 12, "ipv4");
NON_PUBLIC_RANGES.addSubnet("192.168.0.0", 16, "ipv4");
NON_PUBLIC_RANGES.addSubnet("127.0.0.0", 8, "ipv4");
NON_PUBLIC_RANGES.addSubnet("169.254.0.0", 16, "ipv4");
NON_PUBLIC_RANGES.addSubnet("100.64.0.0", 10, "ipv4");
NON_PUBLIC_RANGES.addAddress("::1", "ipv6");
NON_PUBLIC_RANGES.addSubnet("fc00::", 7, "ipv6");
NON_PUBLIC_RANGES.addSubnet("fe80::", 10, "ipv6");

/** True for loopback, private, link-local and CGNAT addresses (a proxy's own, not a client's). */
export function isPrivateOrLoopbackIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 0) return false;
  return NON_PUBLIC_RANGES.check(ip, version === 4 ? "ipv4" : "ipv6");
}

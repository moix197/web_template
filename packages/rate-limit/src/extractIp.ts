import type { NextRequest } from "next/server";

/**
 * Extracts the client IP address from a Next.js request.
 *
 * Trust boundary: `x-forwarded-for` and `x-real-ip` headers are ONLY read
 * when `RATE_LIMIT_TRUSTED_PROXY=true` is set in the environment. Without
 * this opt-in, both forwarded headers are ignored entirely — a client
 * supplying a spoofed `x-forwarded-for` header cannot bypass an IP-keyed
 * rate limit.
 *
 * Only enable the trusted-proxy opt-in when the platform actually sits
 * behind a trusted reverse proxy (e.g. Vercel, AWS ALB, NGINX).
 */
export function extractIp(req: NextRequest): string {
  const trusted = process.env.RATE_LIMIT_TRUSTED_PROXY === "true";
  if (trusted) {
    const forwarded = req.headers.get("x-forwarded-for");
    if (forwarded) return firstForwardedIp(forwarded);
    const real = req.headers.get("x-real-ip");
    if (real) return real.trim();
  }
  // `ip` is present at runtime on some Next.js versions but not in all type definitions.
  return (req as unknown as { ip?: string }).ip ?? "unknown";
}

/** Returns the first (leftmost) IP from a comma-separated forwarded list. */
function firstForwardedIp(header: string): string {
  return header.split(",")[0].trim();
}

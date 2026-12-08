/**
 * CSRF guard for cookie-authenticated state-changing routes: true only when
 * the browser says the request came from one of our own origins.
 * Requires `Origin` (sent by every browser on POST) and rejects any
 * `Sec-Fetch-Site` other than "same-origin".
 */
function originOf(value: string | undefined): string | null {
    if (!value) return null;
    try {
        return new URL(value).origin;
    } catch {
        return null;
    }
}

function allowedOrigins(req: Request): Set<string> {
    const candidates = [
        req.url,
        process.env.NEXT_PUBLIC_APP_URL,
        process.env.AUTH_URL,
        process.env.NEXTAUTH_URL,
    ];
    return new Set(candidates.map(originOf).filter((o): o is string => o !== null));
}

export function isSameOriginRequest(req: Request): boolean {
    const fetchSite = req.headers.get("sec-fetch-site");
    if (fetchSite && fetchSite !== "same-origin") return false;
    const origin = req.headers.get("origin");
    if (!origin || origin === "null") return false;
    return allowedOrigins(req).has(origin);
}

// Deep import keeps this light for the proxy bundle (the helpers barrel pulls React modules).
import { isSafeRelativePath } from "@moix197/helpers/src/safeRelativePath";

/**
 * NextAuth `redirect` callback: same-origin only. Relative paths must pass
 * `isSafeRelativePath`; absolute URLs must match `baseUrl`'s origin.
 * Anything else lands on `/dashboard`.
 */
export function resolveAuthRedirect(url: string, baseUrl: string): string {
    if (isSafeRelativePath(url)) return `${baseUrl}${url}`;
    try {
        if (new URL(url).origin === new URL(baseUrl).origin) return url;
    } catch {
        // invalid URL -> fall through
    }
    return `${baseUrl}/dashboard`;
}

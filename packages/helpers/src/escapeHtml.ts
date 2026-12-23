const HTML_ESCAPES: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
};

/**
 * Escape a value for safe insertion into HTML text or a quoted attribute.
 * `null`/`undefined` become an empty string; everything else is stringified.
 */
export function escapeHtml(value: unknown): string {
    if (value === null || value === undefined) return "";
    return String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch); // regex only matches mapped chars
}

const SAFE_URL_SCHEMES = /^(https?:|mailto:)/i;

/**
 * Return `url` HTML-escaped for an href/src attribute when it is an absolute
 * http(s)/mailto URL or a root-relative path; otherwise return `fallback`.
 * Blocks `javascript:`, `data:` and similar schemes in email links.
 */
export function escapeHtmlUrl(url: unknown, fallback = "#"): string {
    if (typeof url !== "string") return fallback;
    const trimmed = url.trim();
    const isRootRelative = trimmed.startsWith("/") && !trimmed.startsWith("//");
    if (!SAFE_URL_SCHEMES.test(trimmed) && !isRootRelative) return fallback;
    return escapeHtml(trimmed);
}

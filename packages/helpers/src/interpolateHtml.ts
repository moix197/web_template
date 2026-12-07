import { getByPath } from "./utils";
import { escapeHtml } from "./escapeHtml";
import { sanitizeRichTextHtml } from "./sanitizeHtml";

const TRUSTED_HTML_PREFIX = "html:";

/**
 * Interpolate `{path}` placeholders into an HTML template, HTML-escaping every
 * value. Use this (not `interpolateString`) for email bodies and any other HTML
 * built from item data.
 *
 * Opt-in for rich text: `{html:path}` inserts the value as HTML after running
 * it through `sanitizeRichTextHtml`. Unresolved placeholders are left as-is,
 * matching `interpolateString`.
 *
 * Imported by path (`@moix197/helpers/src/interpolateHtml`) because it pulls
 * in sanitize-html.
 */
export function interpolateHtml(
    template: string,
    data: Record<string, any>,
): string {
    if (!template) return "";

    return template.replace(/\{([^}]+)\}/g, (match, rawPath: string) => {
        const path = rawPath.trim();
        const isTrustedHtml = path.startsWith(TRUSTED_HTML_PREFIX);
        const valuePath = isTrustedHtml ? path.slice(TRUSTED_HTML_PREFIX.length).trim() : path;
        const value = getByPath(data, valuePath);
        if (value === undefined) return match;
        return isTrustedHtml ? sanitizeRichTextHtml(String(value)) : escapeHtml(value);
    });
}

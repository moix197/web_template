/**
 * Replaces `{{token}}` placeholders in a template string with values from `vars`.
 *
 * - If a token has no matching key in `vars`, the literal `{{token}}` is left intact.
 * - Numeric values are coerced to strings.
 * - If `vars` is empty the template is returned unchanged.
 *
 * @example
 * interpolate("Hello, {{name}}!", { name: "Ana" })
 * // → "Hello, Ana!"
 *
 * interpolate("{{count}} records validated", { count: 42 })
 * // → "42 records validated"
 *
 * interpolate("Missing {{token}} here", {})
 * // → "Missing {{token}} here"
 */
export function interpolate(
    template: string,
    vars: Record<string, unknown>, // every value is stringified with String()
): string {
    if (Object.keys(vars).length === 0) return template;
    return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
        if (Object.prototype.hasOwnProperty.call(vars, key)) {
            return String(vars[key]);
        }
        return match;
    });
}

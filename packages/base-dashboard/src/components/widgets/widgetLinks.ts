import { getByPath } from "@moix197/helpers";

/** Placeholders that belong to a row, so the config-level pass must leave them intact. */
const ROW_PLACEHOLDER = "_id";

/**
 * Config-level `{name}` replacement for a link pattern: values come from
 * `context` (unset -> ""), but `{_id}` is kept for the per-row pass.
 */
export function interpolateLinkPattern(
    pattern: string,
    context: Readonly<Record<string, string | undefined>>,
): string {
    return pattern.replace(/\{(\w+)\}/g, (match, key: string) =>
        key === ROW_PLACEHOLDER ? match : (context[key] ?? ""),
    );
}

/** Per-row replacement: each `{field}` becomes the row's value of that field (missing -> ""). */
export function buildRowLink(pattern: string, row: unknown): string {
    return pattern.replace(/\{(\w+)\}/g, (_, key: string) => {
        const value = getByPath(row, key);
        return value === undefined || value === null ? "" : String(value);
    });
}

/**
 * The prefix a table's quick menu appends the row id to: the pattern
 * without its trailing `{_id}`.
 */
export function linkPrefixFromPattern(pattern: string | undefined): string | undefined {
    return pattern?.replace(/\{_id\}$/, "");
}

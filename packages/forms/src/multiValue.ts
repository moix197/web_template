/**
 * `list` with `item` appended, or `null` when `item` is already in it.
 * A value that is not a list (the initial `""` of a multi-value field in
 * create mode, or undefined) is an empty list. `list` is not mutated.
 */
export function appendUniqueItem(list: unknown, item: unknown): unknown[] | null {
    const current: unknown[] = Array.isArray(list) ? list : [];
    if (current.some((existing) => existing === item)) return null;
    return [...current, item];
}

/** An option's display value as text; `undefined` when it has none (never the text "undefined"). */
export function readDisplayText(value: unknown): string | undefined {
    return typeof value === "string" || typeof value === "number"
        ? String(value)
        : undefined;
}

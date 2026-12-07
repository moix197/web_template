/** First truthy value as a string (`a || b || ...` over record fields), or `undefined`. */
export function pickText(...values: readonly unknown[]): string | undefined {
    for (const value of values) {
        if (value) return String(value);
    }
    return undefined;
}

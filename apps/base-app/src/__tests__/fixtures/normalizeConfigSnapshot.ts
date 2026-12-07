/**
 * Serializes a config to a stable JSON-safe tree that keeps everything the
 * runtime can observe: key order, `undefined` values, functions (by name),
 * Dates (module-load timestamps, so only their presence), RegExps.
 */
export function normalizeConfigSnapshot(value: unknown): unknown {
    if (value === undefined) return "[undefined]";
    if (value === null || typeof value !== "object") {
        return typeof value === "function" ? `[Function ${value.name}]` : value;
    }
    if (value instanceof Date) return "[Date]";
    if (value instanceof RegExp) return `[RegExp ${value.toString()}]`;
    if (Array.isArray(value)) return value.map(normalizeConfigSnapshot);
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
        out[key] = normalizeConfigSnapshot(entry);
    }
    return out;
}

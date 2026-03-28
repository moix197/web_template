export function sanitize(obj: unknown, visited = new WeakSet()): unknown {
    if (obj === null || obj === undefined) return obj;

    if (typeof obj === "function") return "[Function]";
    if (typeof obj === "symbol") return "[Symbol]";
    if (typeof obj !== "object") return obj;

    if (visited.has(obj as object)) return "[Circular]";
    visited.add(obj as object);

    if (Array.isArray(obj)) {
        return obj.map((item) => sanitize(item, visited));
    }

    const result: Record<string, unknown> = {};
    for (const key of Object.keys(obj as object)) {
        result[key] = sanitize((obj as Record<string, unknown>)[key], visited);
    }
    return result;
}

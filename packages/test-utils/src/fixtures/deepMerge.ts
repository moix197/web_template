/** Nested plain objects may be partial too; arrays, dates and functions are replaced whole. */
export type DeepPartial<T> = T extends readonly unknown[] | Date | ((...args: never[]) => unknown)
    ? T
    : T extends object
      ? { [K in keyof T]?: DeepPartial<T[K]> }
      : T;

/**
 * Recursively merges `override` into `base`. Plain objects are merged
 * key-by-key; arrays and primitives are replaced. Intentionally tiny and
 * dependency-free so the fixtures subpath stays cheap to import.
 *
 * Used by factory helpers so callers can override nested defaults without
 * having to re-specify the full parent object.
 */
export function deepMerge<T extends object>(
    base: T,
    override?: DeepPartial<NoInfer<T>>,
): T {
    if (!override) return { ...base };

    const result: Record<string, unknown> = { ...(base as Record<string, unknown>) };

    for (const key of Object.keys(override)) {
        const ov = (override as Record<string, unknown>)[key];
        const bv = (base as Record<string, unknown>)[key];

        if (ov === undefined) continue;

        if (isPlainObject(ov) && isPlainObject(bv)) {
            result[key] = deepMerge(bv, ov);
        } else {
            result[key] = ov;
        }
    }

    return result as T;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (value === null || typeof value !== "object") return false;
    if (Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
}

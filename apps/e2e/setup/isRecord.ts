/** As in `@moix197/helpers`, whose entry point only a bundler can load. */
export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

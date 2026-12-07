/** Narrows to a non-null object (arrays included) so properties can be read as `unknown`. */
export function isObjectLike(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

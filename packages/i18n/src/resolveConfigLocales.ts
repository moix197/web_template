import { isLocaleObject } from "./isLocaleObject";
import { translateString } from "./t";

/**
 * Recursively walks a single config node and resolves any locale objects
 * to plain strings for the given locale.
 *
 * Walk rules:
 * - `null`/`undefined` -> returned unchanged
 * - function -> returned unchanged (icons, callbacks)
 * - locale object -> resolved via `translateString`
 * - array -> new array with each element walked
 * - plain object -> new object with each value walked
 * - primitives (string, number, boolean) -> returned unchanged
 */
function walkNode(node: unknown, locale: string): unknown {
    if (node == null) return node;
    if (typeof node === "function") return node;
    if (isLocaleObject(node)) {
        return translateString(node, locale);
    }
    if (Array.isArray(node)) {
        return node.map((element: unknown) => walkNode(element, locale));
    }
    if (typeof node === "object") {
        const result: Record<string, unknown> = {};
        const entries: [string, unknown][] = Object.entries(node);
        for (const [key, value] of entries) {
            result[key] = walkNode(value, locale);
        }
        return result;
    }
    return node;
}

/**
 * Deep-walks an entire configs object and resolves every locale object
 * to a plain string for the given locale.
 *
 * Plain string values pass through unchanged, so calling this on configs
 * that contain no locale objects is a safe no-op.
 *
 * @param configs - The enriched configs record (category name -> config object)
 * @param locale  - The target locale code (e.g. `"en"`, `"es"`)
 * @returns A new configs object with all locale objects resolved to strings
 *
 * @example
 * const resolved = resolveConfigLocales(enrichedConfigs, "es");
 */
export function resolveConfigLocales<T>(configs: T, locale: string): T {
    // Unchecked: the walk rebuilds the tree with only locale objects replaced by strings, so T
    // is the caller's static view (which still describes them as locale objects).
    return walkNode(configs, locale) as T;
}

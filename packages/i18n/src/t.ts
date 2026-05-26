import type { TranslatableString } from "./types";

/**
 * Resolves a translatable value to a plain string for the given locale.
 *
 * Resolution rules:
 * - `null`, `undefined`, or any non-string/non-object value returns `""`.
 * - A plain string is returned as-is (backward-compatible passthrough).
 * - A locale object returns `value[locale]`, falling back to `value["en"]`,
 *   then `""` if neither key exists.
 *
 * The return value is always a plain string, so JSX renders it as text
 * (no XSS risk).
 *
 * @param value  - The translatable value (string, locale object, or nullish)
 * @param locale - The target locale code (e.g. `"en"`, `"es"`)
 * @returns The resolved plain string
 *
 * @example
 * translateString("Name", "es");                              // "Name"
 * translateString({ en: "Name", es: "Nombre" }, "es");         // "Nombre"
 * translateString({ en: "Name", es: "Nombre" }, "fr");         // "Name" (en fallback)
 * translateString(null, "en");                                  // ""
 */
export function translateString(
    value: TranslatableString | null | undefined,
    locale: string,
): string {
    if (value == null) return "";

    if (typeof value === "string") return value;

    if (typeof value === "object") {
        return value[locale] ?? value["en"] ?? "";
    }

    return "";
}

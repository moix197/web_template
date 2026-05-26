/**
 * A string that may be either a plain (already-resolved) string or a
 * locale-keyed object mapping language codes to translated values.
 *
 * @example
 * // Plain string (backward-compatible, returned as-is by `t()`)
 * const label: TranslatableString = "Name";
 *
 * // Locale object (resolved by `t()` using the active locale)
 * const label: TranslatableString = { en: "Name", es: "Nombre" };
 */
export type TranslatableString = string | Record<string, string>;

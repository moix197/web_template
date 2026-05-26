/**
 * List of locale codes the platform actively supports.
 *
 * Used by `isLocaleObject` to distinguish real locale objects
 * (e.g. `{ en: "Name", es: "Nombre" }`) from non-locale plain objects
 * whose keys happen to be 2–3 lowercase letters (e.g. `{ iv: "abc" }`).
 *
 * Add new locale codes here when the platform expands to additional languages.
 */
export const SUPPORTED_LOCALES: readonly string[] = ["en", "es"] as const;

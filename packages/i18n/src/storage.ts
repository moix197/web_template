import {
    setLocalStorage,
    getLocalStorage,
    detectBrowserLocale,
} from "@moix197/helpers";

/**
 * Generates the user-specific localStorage key for locale preference.
 * Mirrors the `lastTenantSlug_${userId}` pattern from `@moix197/helpers`.
 */
function getUserLocaleKey(userId: string): string {
    return `userLocale_${userId}`;
}

/**
 * Retrieves the stored locale preference for a user from localStorage.
 *
 * @param userId - The user's system-level ID
 * @returns The stored locale string, or `null` if none is stored
 */
export function getLocaleFromStorage(userId: string): string | null {
    return getLocalStorage<string>(getUserLocaleKey(userId));
}

/**
 * Persists the user's locale preference to localStorage.
 *
 * @param userId - The user's system-level ID
 * @param locale - The locale code to save (e.g. `"en"`, `"es"`)
 * @returns `true` if save succeeded, `false` otherwise
 */
export function saveLocaleToStorage(userId: string, locale: string): boolean {
    return setLocalStorage(getUserLocaleKey(userId), locale);
}

/**
 * Detects the best locale for a user using a three-step fallback chain:
 * 1. localStorage (user's previously saved preference)
 * 2. `navigator.language` (browser preference, stripped to base language)
 * 3. `"en"` (ultimate default)
 *
 * Delegates browser locale detection to `detectBrowserLocale` from
 * `@moix197/helpers`, which already handles SSR safety and region stripping.
 *
 * @param userId - The user's system-level ID
 * @returns The resolved locale code
 */
export function detectLocale(userId: string): string {
    const stored = getLocaleFromStorage(userId);
    if (stored) return stored;

    return detectBrowserLocale();
}

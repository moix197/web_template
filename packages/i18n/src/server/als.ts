import { AsyncLocalStorage } from "node:async_hooks";

interface LocaleStore {
    locale: string;
}

/**
 * AsyncLocalStorage instance that carries the resolved locale for the
 * duration of a single request. Seeded by `apiHandler` from `Accept-Language`;
 * may be overridden mid-request by `refreshLocaleFromUserPreferences`.
 *
 * Not available in the Edge runtime — all routes using ALS-based locale
 * resolution must run in the Node.js runtime (no `export const runtime = "edge"`).
 */
export const localeAls = new AsyncLocalStorage<LocaleStore>();

/**
 * Runs `fn` within an ALS context where `getRequestLocale()` returns `locale`.
 * Nested `runWithLocale` calls create a new child context; the outer locale is
 * restored when the inner callback resolves.
 */
export function runWithLocale<T>(locale: string, fn: () => T): T {
    return localeAls.run({ locale }, fn);
}

/**
 * Returns the locale stored in the current ALS context, or `"en"` if called
 * outside any `runWithLocale` scope (e.g. during module-level initialisation
 * or in tests that do not set up the ALS context).
 */
export function getRequestLocale(): string {
    return localeAls.getStore()?.locale ?? "en";
}

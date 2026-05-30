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

/**
 * Mutates the current ALS store's locale in place.
 * When called inside a `runWithLocale` scope the mutation is immediately
 * visible to `getRequestLocale()` — including in the catch block of the
 * outer `runWithLocale` wrapper used by `apiHandler`. This is the
 * "throw-survival" property: because the store object itself is mutated
 * (not replaced), any code reading the store after the mutation — even
 * error handlers that unwind out of a nested scope — sees the updated
 * locale.
 *
 * Calling this function multiple times in the same request is safe —
 * it is a straight assignment; the last call wins.
 *
 * ALS stores are per-request by construction (`runWithLocale` creates a
 * new context per call chain). Mutating the store here cannot bleed into
 * a concurrent request running in a separate async chain.
 *
 * If called outside any `runWithLocale` scope (no store exists), this
 * is a no-op. No validation against SUPPORTED_LOCALES is performed —
 * consistent with `runWithLocale` which also does not validate.
 */
export function setRequestLocale(locale: string): void {
    const store = localeAls.getStore();
    if (store) {
        store.locale = locale;
    }
}

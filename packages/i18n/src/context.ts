"use client";

import React, { useContext } from "react";

import type { Locale } from "./supportedLocales";

// Re-export for existing importers; the canonical definition lives in
// supportedLocales.ts, derived from the runtime LOCALE_VALUES array.
export type { Locale };

interface LocaleContextValue {
    locale: Locale;
    setLocale: (locale: Locale) => void;
}

export const LocaleContext = React.createContext<LocaleContextValue>({
    locale: "en",
    setLocale: () => {},
});

/**
 * Thin hook wrapper over `useContext(LocaleContext)`.
 * Use inside any component wrapped by `LocaleProvider`.
 */
export function useLocale(): LocaleContextValue {
    return useContext(LocaleContext);
}

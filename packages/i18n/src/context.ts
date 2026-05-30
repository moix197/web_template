"use client";

import React, { useContext } from "react";

export type Locale = "en" | "es";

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

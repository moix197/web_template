"use client";

import React, { useContext } from "react";

interface LocaleContextValue {
    locale: string;
    setLocale: (locale: string) => void;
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

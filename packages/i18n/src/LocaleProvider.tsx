"use client";

import React, { useState } from "react";
import { LocaleContext, type Locale } from "./context";
import { useDocumentLanguage } from "./useDocumentLanguage";

interface LocaleProviderProps {
    children: React.ReactNode;
    /** The user's saved locale when the server already read it (default `"en"`). */
    initialLocale?: Locale;
}

/**
 * Locale provider for the dashboard.
 * Initializes to `initialLocale` (`"en"` by default) and exposes `{ locale, setLocale }` to any descendant
 * via `useLocale()`. The active locale is driven by `DashboardLocaleBridge`,
 * which reads the user's saved preference from `useUserPreferences()` and
 * calls `setLocale` once the preference resolves.
 */
export function LocaleProvider({ children, initialLocale = "en" }: LocaleProviderProps) {
    const [locale, setLocaleState] = useState<Locale>(initialLocale);
    useDocumentLanguage(locale);

    function setLocale(l: Locale): void {
        setLocaleState(l);
    }

    return (
        <LocaleContext.Provider value={{ locale, setLocale }}>
            {children}
        </LocaleContext.Provider>
    );
}

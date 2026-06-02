"use client";

import React, { useState } from "react";
import { LocaleContext, type Locale } from "./context";

interface LocaleProviderProps {
    children: React.ReactNode;
}

/**
 * Locale provider for the dashboard.
 * Initializes to `"en"` and exposes `{ locale, setLocale }` to any descendant
 * via `useLocale()`. The active locale is driven by `DashboardLocaleBridge`,
 * which reads the user's saved preference from `useUserPreferences()` and
 * calls `setLocale` once the preference resolves.
 */
export function LocaleProvider({ children }: LocaleProviderProps) {
    const [locale, setLocaleState] = useState<Locale>("en");

    function setLocale(l: Locale): void {
        setLocaleState(l);
    }

    return (
        <LocaleContext.Provider value={{ locale, setLocale }}>
            {children}
        </LocaleContext.Provider>
    );
}

"use client";

import React, { useState } from "react";
import { LocaleContext, type Locale } from "./context";

interface LocaleProviderProps {
    userId: string;
    children: React.ReactNode;
}

function toLocale(value: string): Locale {
    return value === "es" ? "es" : "en";
}

/**
 * Locale provider for the dashboard.
 * Initializes to `"en"` and exposes `{ locale, setLocale }` to any descendant
 * via `useLocale()`. The active locale is driven by `DashboardLocaleBridge`,
 * which reads the user's saved preference from `useUserPreferences()` and
 * calls `setLocale` once the preference resolves.
 *
 * `userId` is kept in the props interface for call-site compatibility;
 * it is no longer used internally (storage reads removed in Phase 1).
 * It will be removed entirely in Phase 2.
 */
export function LocaleProvider({ userId: _userId, children }: LocaleProviderProps) {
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

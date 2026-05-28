"use client";

import React, { useState } from "react";
import { LocaleContext } from "./context";
import { detectLocale, saveLocaleToStorage } from "./storage";

interface LocaleProviderProps {
    userId: string;
    children: React.ReactNode;
}

/**
 * Self-contained locale provider.
 * Initializes the locale via `detectLocale` (localStorage → browser → "en"),
 * persists changes via `saveLocaleToStorage`, and exposes `{ locale, setLocale }`
 * to any descendant via `useLocale()`.
 */
export function LocaleProvider({ userId, children }: LocaleProviderProps) {
    const [locale, setLocaleState] = useState<string>(() =>
        detectLocale(userId),
    );

    function setLocale(l: string): void {
        saveLocaleToStorage(userId, l);
        setLocaleState(l);
    }

    return (
        <LocaleContext.Provider value={{ locale, setLocale }}>
            {children}
        </LocaleContext.Provider>
    );
}

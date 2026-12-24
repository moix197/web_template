"use client";

import React, { useState } from "react";
import { LocaleContext, type Locale } from "./context";
import { useDocumentLanguage } from "./useDocumentLanguage";

interface PreAuthLocaleProviderProps {
    initialLocale: Locale;
    children: React.ReactNode;
}

/**
 * Client provider for pre-auth pages (`/login`, `/auth/verify`) that have no
 * `LocaleProvider` above them. Seeds `LocaleContext` with a server-resolved
 * `initialLocale` so `useLocale()` consumers render in the visitor's browser
 * language on first paint instead of falling through to the `"en"` default.
 *
 * Kept intentionally thin — it only wraps `LocaleContext.Provider`. The
 * authed dashboard continues to use the richer `LocaleProvider`.
 */
export function PreAuthLocaleProvider({ initialLocale, children }: PreAuthLocaleProviderProps) {
    const [locale, setLocaleState] = useState<Locale>(initialLocale);
    useDocumentLanguage(locale);

    function setLocale(next: Locale): void {
        setLocaleState(next);
    }

    return (
        <LocaleContext.Provider value={{ locale, setLocale }}>
            {children}
        </LocaleContext.Provider>
    );
}

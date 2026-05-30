"use client";

import { useEffect } from "react";
import { useUserPreferences } from "@moix197/base-dashboard";
import { useLocale, resolveLocaleFromPreference } from "@moix197/i18n";

/**
 * Bridge component that keeps the `LocaleProvider` in sync with the
 * user's saved `preferences.locale` from the database.
 *
 * Must be mounted INSIDE `<DashboardContext>` (which provides
 * `DashboardDataContext`, required by `useUserPreferences`) and INSIDE
 * `<LocaleProvider>` (which provides the `setLocale` function via `useLocale`).
 *
 * On first render it fires `setLocale` once the preference resolves, then
 * on every subsequent change to `preferences.locale`. The guard
 * `if (resolved !== locale)` prevents an infinite setState cycle when the
 * resolved locale already matches the current locale.
 *
 * Returns `null` — renders no DOM output.
 */
export function DashboardLocaleBridge(): null {
    const { preferences } = useUserPreferences();
    const { locale, setLocale } = useLocale();

    const resolved = resolveLocaleFromPreference(preferences?.locale);

    useEffect(() => {
        if (resolved !== locale) {
            setLocale(resolved);
        }
    }, [resolved, locale, setLocale]);

    return null;
}

"use client";

import { useEffect } from "react";
import { useTheme } from "@moix197/base-ui";
import { useUserPreferences } from "@moix197/dashboard";

/**
 * ThemeSyncer bridges `useUserPreferences` (from @moix197/dashboard) with
 * `ThemeProvider` (from @moix197/base-ui) in the app layer, avoiding a
 * circular dependency between the two packages.
 *
 * This component must be rendered inside:
 *  1. `ThemeProvider` (to access `setThemeValue` via `useTheme`)
 *  2. `DashboardDataContext` (to access `useUserPreferences`)
 *
 * It renders nothing — it only synchronises the stored theme preference to
 * the active theme context whenever the DB value resolves.
 */
export function ThemeSyncer() {
    const { preferences, isLoading } = useUserPreferences();
    const { setThemeValue } = useTheme();

    useEffect(() => {
        if (isLoading) return;
        const storedTheme = preferences.theme ?? "system";
        setThemeValue(storedTheme as "light" | "dark" | "system");
    // Apply once when loading resolves, and again if the preference changes.
    // `setThemeValue` is stable across renders (comes from context).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isLoading, preferences.theme]);

    return null;
}

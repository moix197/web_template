"use client";

import type { UserPreferences } from "@moix197/helpers";
import { detectBrowserLocale } from "@moix197/helpers";
import { SolidButton, SectionBorder } from "@moix197/base-ui";

interface UserPreferencesSettingsPanelProps {
    /** Current resolved preferences object (falls back to defaults when no doc exists). */
    preferences: UserPreferences;
    /** Callback to persist a preference change. Path uses dot-notation. */
    onUpdate: (path: string, value: unknown) => Promise<void>;
}

type ThemeOption = "light" | "dark" | "system";

const THEME_OPTIONS: { value: ThemeOption; label: string }[] = [
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
    { value: "system", label: "System" },
];

type LocaleOption = "en" | "es";

const LOCALE_OPTIONS: { value: LocaleOption; label: string }[] = [
    { value: "en", label: "English" },
    { value: "es", label: "Español" },
];

/**
 * Presentational panel for user preference settings.
 *
 * Accepts data and callbacks only — no business logic, redirects, or
 * direct data-fetching inside this component. The parent page owns the
 * data layer via `useUserPreferences`.
 */
export function UserPreferencesSettingsPanel({
    preferences,
    onUpdate,
}: UserPreferencesSettingsPanelProps) {
    const activeTheme: ThemeOption =
        (preferences.theme as ThemeOption) ?? "system";

    const detected = preferences.locale || detectBrowserLocale();
    const activeLocale: LocaleOption =
        LOCALE_OPTIONS.some((o) => o.value === detected)
            ? (detected as LocaleOption)
            : "en";

    return (
        <div className="space-y-4">
            <SectionBorder title="Theme" collapsible persistState={false} sectionId="prefs-theme">
                <div className="space-y-2">
                    <div className="flex gap-2">
                        {THEME_OPTIONS.map(({ value, label }) => (
                            <SolidButton
                                key={value}
                                onClick={() => onUpdate("theme", value)}
                                className={
                                    activeTheme === value
                                        ? "ring-2 ring-offset-1 ring-third-dark"
                                        : "opacity-60"
                                }
                                aria-pressed={activeTheme === value}
                            >
                                {label}
                            </SolidButton>
                        ))}
                    </div>
                    <p className="text-xs text-muted-foreground">
                        &ldquo;System&rdquo; follows your device&rsquo;s color scheme setting.
                    </p>
                </div>
            </SectionBorder>

            <SectionBorder title="Locale" collapsible persistState={false} sectionId="prefs-locale">
                <div className="space-y-2">
                    <div className="flex gap-2">
                        {LOCALE_OPTIONS.map(({ value, label }) => (
                            <SolidButton
                                key={value}
                                onClick={() => onUpdate("locale", value)}
                                className={
                                    activeLocale === value
                                        ? "ring-2 ring-offset-1 ring-third-dark"
                                        : "opacity-60"
                                }
                                aria-pressed={activeLocale === value}
                            >
                                {label}
                            </SolidButton>
                        ))}
                    </div>
                    <p className="text-xs text-muted-foreground">
                        Choose the language used throughout the app. When no preference is set,
                        your browser&rsquo;s default language is used.
                    </p>
                </div>
            </SectionBorder>
        </div>
    );
}

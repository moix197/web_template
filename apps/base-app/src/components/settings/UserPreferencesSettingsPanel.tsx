"use client";

import {
    type UserPreferences,
    type PreferencePatch,
    buildScalarPatch,
} from "@moix197/helpers";
import { SolidButton, SectionBorder } from "@moix197/base-ui";
import { uiStrings, useLocale } from "@moix197/i18n";

interface UserPreferencesSettingsPanelProps {
    /** Current resolved preferences object (falls back to defaults when no doc exists). */
    preferences: UserPreferences;
    /** Callback to persist a preference change via a {@link PreferencePatch}. */
    onUpdate: (patch: PreferencePatch) => Promise<void>;
}

type ThemeOption = "light" | "dark" | "system";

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
    const { locale } = useLocale();

    const THEME_OPTIONS: { value: ThemeOption; label: string }[] = [
        { value: "light", label: uiStrings.preferences.light[locale] },
        { value: "dark", label: uiStrings.preferences.dark[locale] },
        { value: "system", label: uiStrings.preferences.system[locale] },
    ];

    const activeTheme: ThemeOption =
        (preferences.theme as ThemeOption) ?? "system";

    const detected = preferences.locale || "en";
    const activeLocale: LocaleOption =
        LOCALE_OPTIONS.some((o) => o.value === detected)
            ? (detected as LocaleOption)
            : "en";

    return (
        <div className="space-y-4">
            <SectionBorder title={uiStrings.preferences.theme[locale]} collapsible persistState={false} sectionId="prefs-theme">
                <div className="space-y-2">
                    <div className="flex gap-2">
                        {THEME_OPTIONS.map(({ value, label }) => (
                            <SolidButton
                                key={value}
                                onClick={() => onUpdate(buildScalarPatch("theme", value))}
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
                        {uiStrings.preferences.systemThemeDesc[locale]}
                    </p>
                </div>
            </SectionBorder>

            <SectionBorder title={uiStrings.preferences.locale[locale]} collapsible persistState={false} sectionId="prefs-locale">
                <div className="space-y-2">
                    <div className="flex gap-2">
                        {LOCALE_OPTIONS.map(({ value, label }) => (
                            <SolidButton
                                key={value}
                                onClick={() => onUpdate(buildScalarPatch("locale", value))}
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
                        {uiStrings.preferences.localeDescription[locale]}
                    </p>
                </div>
            </SectionBorder>
        </div>
    );
}

"use client";

import type { UserPreferences } from "@moix197/helpers";

interface UserPreferencesSettingsPanelProps {
    /** Current resolved preferences object (falls back to defaults when no doc exists). */
    preferences: UserPreferences;
    /** Callback to persist a preference change. Path uses dot-notation. */
    onUpdate: (path: string, value: unknown) => Promise<void>;
}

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
    return (
        <div className="space-y-6">
            <div>
                <h2 className="text-xl font-semibold mb-1">User Preferences</h2>
                <p className="text-sm text-muted-foreground">
                    Manage your personal settings. Changes are saved to your account and
                    apply across all devices.
                </p>
            </div>

            {/* Theme preference (Phase 3 will add the selector UI) */}
            <div className="space-y-1">
                <p className="text-sm font-medium">Theme</p>
                <p className="text-sm text-muted-foreground">
                    Current: <span className="font-mono">{preferences.theme}</span>
                </p>
            </div>

            {/* Locale preference (Phase 4 will add the selector UI) */}
            <div className="space-y-1">
                <p className="text-sm font-medium">Locale</p>
                <p className="text-sm text-muted-foreground">
                    Current:{" "}
                    <span className="font-mono">
                        {preferences.locale || "(browser default)"}
                    </span>
                </p>
            </div>
        </div>
    );
}

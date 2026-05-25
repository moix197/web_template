"use client";

import { useUserPreferences } from "@moix197/dashboard";
import { UserPreferencesSettingsPanel } from "@/components/settings/UserPreferencesSettingsPanel";

/**
 * Thin route page for user preference settings.
 *
 * Data fetching is delegated to `useUserPreferences` (from @moix197/dashboard).
 * Rendering is delegated to `UserPreferencesSettingsPanel` (presentational only).
 *
 * Route: /dashboard/[tenantSlug]/settings/preferences
 */
export default function UserPreferencesPage() {
    const { preferences, isLoading, updatePreference } = useUserPreferences();

    if (isLoading) {
        return (
            <div className="p-4">
                <p className="text-sm text-muted-foreground">
                    Loading preferences…
                </p>
            </div>
        );
    }

    return (
        <div className="p-4 md:p-6 max-w-2xl">
            <UserPreferencesSettingsPanel
                preferences={preferences}
                onUpdate={updatePreference}
            />
        </div>
    );
}

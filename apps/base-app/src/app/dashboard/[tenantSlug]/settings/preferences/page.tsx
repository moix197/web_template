"use client";

import { useUserPreferences } from "@moix197/dashboard";
import { CategoryPageHeader } from "@moix197/base-ui";
import { FaUserCog } from "@react-icons/all-files/fa/FaUserCog";
import { UserPreferencesSettingsPanel } from "@/components/settings/UserPreferencesSettingsPanel";
import { uiStrings, useLocale } from "@moix197/i18n";

export default function UserPreferencesPage() {
    const { preferences, isLoading, updatePreference } = useUserPreferences();
    const { locale } = useLocale();

    if (isLoading) {
        return (
            <div className="flex-1 py-6 p-0 md:px-0 md:py-0">
                <CategoryPageHeader
                    icon={FaUserCog}
                    title={uiStrings.preferences.userPreferences[locale]}
                />
                <p className="text-sm text-muted-foreground">
                    {uiStrings.preferences.loadingPreferences[locale]}
                </p>
            </div>
        );
    }

    return (
        <main className="flex-1 py-6 p-0 md:px-0 md:py-0">
            <CategoryPageHeader
                icon={FaUserCog}
                title={uiStrings.preferences.userPreferences[locale]}
            />
            <div className="max-w-2xl">
                <UserPreferencesSettingsPanel
                    preferences={preferences}
                    onUpdate={updatePreference}
                />
            </div>
        </main>
    );
}

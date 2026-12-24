"use client";

import { useContext } from "react";
import { ListLoadError, useUserPreferences, DashboardDataContext } from "@moix197/dashboard";
import { CategoryPageHeader, SectionBorder } from "@moix197/base-ui";
import { BasicForm } from "@moix197/forms";
import { buildPreferencePatchFromFormData } from "@moix197/helpers";
import { FaUserCog } from "@react-icons/all-files/fa/FaUserCog";
import { uiStrings, useLocale } from "@moix197/i18n";
import { DailySummarySwitch } from "@/components/DailySummarySwitch";

/** Loads on its own, so it is there also when the workspace's preferences are not. */
const dailySummary = (
    <SectionBorder className="max-w-2xl">
        <DailySummarySwitch />
    </SectionBorder>
);

export default function UserPreferencesPage() {
    const { preferences, isLoading, failed, updatePreference } = useUserPreferences();
    const { config } = useContext(DashboardDataContext);
    const { locale } = useLocale();

    if (isLoading || failed) {
        return (
            <div className="flex-1 py-6 p-0 md:px-0 md:py-0">
                <CategoryPageHeader
                    icon={FaUserCog}
                    title={uiStrings.preferences.userPreferences[locale]}
                />
                {failed ? (
                    <ListLoadError hasRows={false} />
                ) : (
                    <p className="text-sm text-muted-foreground">
                        {uiStrings.preferences.loadingPreferences[locale]}
                    </p>
                )}
                {failed && dailySummary}
            </div>
        );
    }

    const formValues = config?.userPreferences?.forms?.update?.values ?? [];

    return (
        <main className="flex-1 py-6 p-0 md:px-0 md:py-0">
            <CategoryPageHeader
                icon={FaUserCog}
                title={uiStrings.preferences.userPreferences[locale]}
            />
            <SectionBorder className="max-w-2xl">
                <BasicForm
                    formValues={formValues}
                    operationType="update"
                    existingValues={{ preferences }}
                    cb={async (item: Record<string, unknown>) => {
                        const patch = buildPreferencePatchFromFormData(item);
                        // A null patch means the partial carried no
                        // preferences.* leaf (empty or a foreign field) —
                        // nothing to persist. The form's fields are all
                        // preferences.* selects, so this is a benign no-op.
                        if (!patch) return { err: false };
                        try {
                            await updatePreference(patch);
                            return { err: false };
                        } catch (e) {
                            return {
                                err: true,
                                message:
                                    e instanceof Error
                                        ? e.message
                                        : "Failed to save preference",
                            };
                        }
                    }}
                />
            </SectionBorder>
            {dailySummary}
        </main>
    );
}

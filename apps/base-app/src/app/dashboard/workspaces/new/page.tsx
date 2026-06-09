"use client";
import { BasicForm } from "@moix197/forms";
import React, { useContext, useMemo } from "react";
import { postCall } from "@moix197/base-ui";
import { useNotificationActions } from "@moix197/notifications";
import { DashboardDataContext } from "@moix197/dashboard";
import { useTenantData } from "@moix197/workspaces";
import { useRouter } from "next/navigation";
import { uiStrings, useLocale, interpolate } from "@moix197/i18n";
import { detectBrowserLanguage } from "@moix197/helpers";

const SUPPORTED_LANGUAGES = ["en", "es"] as const;
const SUPPORTED_TIMEZONES = [
    "UTC",
    "America/New_York",
    "America/Chicago",
    "America/Denver",
    "America/Los_Angeles",
    "America/Sao_Paulo",
    "Europe/London",
    "Europe/Madrid",
    "Europe/Paris",
    "Europe/Berlin",
    "Asia/Tokyo",
    "Asia/Shanghai",
    "Asia/Kolkata",
    "Australia/Sydney",
];

function NewTenantPage() {
    const category = "tenants";
    const { locale } = useLocale();
    const { showNotification } = useNotificationActions();
    const { getAllItems, config } = useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();
    const router = useRouter();

    const browserDefaults = useMemo(() => {
        const detectedLanguage = detectBrowserLanguage(
            navigator.languages ?? [],
            [...SUPPORTED_LANGUAGES],
        );
        const detectedTimezone = (() => {
            try {
                const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
                return SUPPORTED_TIMEZONES.includes(tz) ? tz : "UTC";
            } catch {
                return "UTC";
            }
        })();
        return { language: detectedLanguage, timezone: detectedTimezone };
    }, []);

    async function createNew(formItem: object) {
        const postItem = {
            category,
            activeTenant: activeTenant || null,
            data: formItem,
        };
        const result = await postCall("/api/create", postItem);
        showNotification(result);
        if (!result.err) {
            //attachItemToFrontData(category, result.value._id, formItem, result.err);
            await getAllItems("tenants");
            router.push(`/dashboard/${result?.value?.slug}`);
        }

        return result;
    }

    return (
        <div>
            {config[category]?.forms && (
                <main className="flex-1  p-6 ">
                    <BasicForm
                        formValues={config[category]?.forms["create"]?.values}
                        title={interpolate(uiStrings.common.newPrefix[locale], { singularName: config[category]?.data?.singularName ?? "" })}
                        btnText={"Create"}
                        operationType="create"
                        existingValues={browserDefaults}
                        config={config}
                        cb={async (item: any) => {
                            await createNew(item);
                        }}
                    ></BasicForm>
                </main>
            )}
        </div>
    );
}

export default NewTenantPage;

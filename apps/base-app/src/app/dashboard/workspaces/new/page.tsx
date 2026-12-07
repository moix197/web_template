"use client";
import { BasicForm, requireCreateFields } from "@moix197/forms";
import React, { useContext, useMemo } from "react";
import { postCall } from "@moix197/base-ui";
import { useNotificationActions } from "@moix197/notifications";
import { DashboardDataContext } from "@moix197/dashboard";
import { useTenantData } from "@moix197/workspaces";
import { useRouter } from "next/navigation";
import { uiStrings, useLocale, interpolate, SUPPORTED_LOCALES } from "@moix197/i18n";
import {
    detectBrowserLanguage,
    detectBrowserTimezone,
    TENANT_TIMEZONES,
} from "@moix197/helpers";

function NewTenantPage() {
    const category = "tenants";
    const { locale } = useLocale();
    const { showNotification } = useNotificationActions();
    const { getAllItems, config } = useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();
    const router = useRouter();

    const browserDefaults = useMemo(
        () => ({
            language: detectBrowserLanguage(
                globalThis.navigator?.languages,
                SUPPORTED_LOCALES,
            ),
            timezone: detectBrowserTimezone(TENANT_TIMEZONES),
        }),
        [],
    );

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
                        formValues={requireCreateFields(config[category]?.forms["create"]?.values)}
                        title={interpolate(uiStrings.common.newPrefix[locale], { singularName: config[category]?.data?.singularName ?? "" })}
                        btnText={"Create"}
                        operationType="create"
                        existingValues={browserDefaults}
                        config={config}
                        cb={async (item) => {
                            return await createNew(item);
                        }}
                    ></BasicForm>
                </main>
            )}
        </div>
    );
}

export default NewTenantPage;

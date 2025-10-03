"use client";
import {
    DashboardDataContext,
    useDashboardData,
} from "@moix197/base-dashboard";
import { MainWithTabs } from "@moix197/dashboard";
import { postCall, TitleXl } from "@moix197/base-ui";
import { useNotifications } from "@moix197/notifications";
import { useTenantData } from "@moix197/workspaces";
import { useParams } from "next/navigation";
import { useContext, useEffect, useState } from "react";

function OptionsPage() {
    const { tenantSlug } = useParams() as { tenantSlug: string };
    const [existingValues, setExistingValues] = useState<any>({});
    const { showNotification } = useNotifications();
    const { config, updateFrontData } = useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();

    useDashboardData("tenants", setExistingValues, { slug: tenantSlug });

    async function update(formItem: object, cat: string, item_id: string) {
        const postItem = {
            data: formItem,
            category: cat,
            activeTenant: activeTenant || null,
            id: item_id || existingValues?._id,
        };
        const result = await postCall("/api/update", postItem);
        updateFrontData("tenants", existingValues?._id, formItem, result.err);
        showNotification(result);
        return result;
    }

    return (
        <div>
            {existingValues?._id && (
                <main className="flex-1  py-6 p-0 md:p-6 flex flex-wrap">
                    <div className="w-full text-center mb-8">
                        <TitleXl>Manage your workspace</TitleXl>
                    </div>
                    <MainWithTabs
                        existingValues={existingValues}
                        category={"tenants"}
                        itemId={existingValues?._id}
                        updateCb={update}
                        config={config}
                        activeTenantId={activeTenant?._id}
                        relatedItemsAry={
                            config["tenants"]?.forms?.update?.related
                        }
                        arrayListItems={
                            config["tenants"]?.forms?.update?.arrayList
                        }
                    ></MainWithTabs>
                </main>
            )}
        </div>
    );
}

export default OptionsPage;

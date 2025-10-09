"use client";
import { useNotifications } from "@moix197/notifications";
import { MainWithTabs } from "@moix197/dashboard";
import { postCall } from "@moix197/base-ui";
import { TitleXl } from "@moix197/base-ui";
import { useParams, useRouter } from "next/navigation";
import React, { useContext, useEffect, useState } from "react";
import { useDashboardData } from "@moix197/dashboard";
import { DashboardDataContext } from "@moix197/dashboard";
import { useTenantData } from "@moix197/workspaces";

function Dashboard() {
    const { category, itemId, tab, tenantSlug } = useParams() as {
        category: string;
        itemId: string;
        tab?: string[];
        tenantSlug: string;
    };
    const [existingValues, setExistingValues] = useState<any>({});
    const { showNotification } = useNotifications();
    const { config, updateFrontData } = useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();
    const router = useRouter();

    // Extract active tab from URL (default to "general")
    const activeTab = tab?.[0] || "general";

    useDashboardData(category, setExistingValues, itemId);

    async function update(
        formItem: object,
        cat: string,
        item_id: string,
        arrayContext?: { arrayName: string; index: number },
        finalValues?: any
    ) {
        let processedFormItem = formItem;
        // Handle fieldList array updates

        if (arrayContext && finalValues) {
            // Get the existing array
            const existingArray = finalValues[arrayContext.arrayName];
            if (existingArray && existingArray[arrayContext.index]) {
                // Merge the partial update with the existing array item
                const existingItem = existingArray[arrayContext.index];
                const updatedItem = { ...existingItem, ...formItem };

                // Handle nested object merging (like location.name)
                for (const [key, value] of Object.entries(
                    formItem as Record<string, any>
                )) {
                    if (
                        typeof value === "object" &&
                        value !== null &&
                        !Array.isArray(value)
                    ) {
                        updatedItem[key] = { ...existingItem[key], ...value };
                    }
                }

                // Create new array with updated item
                const newArray = [...existingArray];
                newArray[arrayContext.index] = updatedItem;

                // Set the processed form item to update the entire array
                processedFormItem = { [arrayContext.arrayName]: newArray };
            }
        }
        const postItem = {
            data: processedFormItem,
            category: cat,
            activeTenant: activeTenant || null,
            id: item_id ? item_id : itemId,
        };
        const result = await postCall("/api/update", postItem);
        updateFrontData(category, itemId, processedFormItem, result.err);
        showNotification(result);
        return result;
    }

    function handleTabChange(newTabSlug: string) {
        router.push(
            `/dashboard/${tenantSlug}/${category}/${itemId}/${newTabSlug}`,
            { scroll: false }
        );
    }

    const Icon = config[category]?.data?.icon;
    return (
        <div>
            {existingValues && (
                <main className="flex-1  py-6 p-0 md:px-6 md:py-0 flex flex-wrap">
                    <div className="w-full flex justify-center items-center uppercase mb-8 gap-2  ">
                        <TitleXl>
                            Update {config[category]?.data?.singularName}
                        </TitleXl>
                        <div className="animate-pop">
                            {Icon && <Icon size={25} />}
                        </div>
                    </div>
                    <MainWithTabs
                        existingValues={existingValues}
                        category={category}
                        itemId={existingValues?._id}
                        updateCb={update}
                        config={config}
                        activeTenantId={activeTenant?._id}
                        relatedItemsAry={
                            config[category]?.forms?.update?.related
                        }
                        arrayListItems={
                            config[category]?.forms?.update?.arrayList
                        }
                        activeTab={activeTab}
                        onTabChange={handleTabChange}
                    ></MainWithTabs>
                </main>
            )}
        </div>
    );
}

export default Dashboard;

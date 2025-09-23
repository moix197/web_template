"use client";
import { useNotifications } from "@moix197/notifications";
import { MainWithTabs } from "@moix197/dashboard";
import { postCall } from "@moix197/base-ui";
import { TitleXl } from "@moix197/base-ui";
import { useParams } from "next/navigation";
import React, { useContext, useState } from "react";
import { useDashboardData } from "@moix197/dashboard";
import { DashboardDataContext } from "@moix197/dashboard";
import { useTenantData } from "@moix197/workspaces";

function Dashboard() {
    const { category, itemId } = useParams() as {
        category: string;
        itemId: string;
    };
    const [existingValues, setExistingValues] = useState({});
    const { showNotification } = useNotifications();
    const { config, updateFrontData } = useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();

    useDashboardData(category, setExistingValues, itemId);

    async function update(formItem: object, cat: string, item_id: string) {
        const postItem = {
            data: formItem,
            category: cat,
            activeTenant: activeTenant || null,
            id: item_id ? item_id : itemId,
        };
        const result = await postCall("/api/update", postItem);
        updateFrontData(category, itemId, formItem, result.err);
        showNotification(result);
        return result;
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
                        itemId={itemId}
                        updateCb={update}
                        config={config}
                        activeTenantId={activeTenant?._id}
                        relatedItemsAry={
                            config[category]?.forms?.update?.related
                        }
                        arrayListItems={
                            config[category]?.forms?.update?.arrayList
                        }
                    ></MainWithTabs>
                </main>
            )}
        </div>
    );
}

export default Dashboard;

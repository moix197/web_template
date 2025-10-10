"use client";
import { useNotifications } from "@moix197/notifications";
import { MainWithTabs } from "@moix197/dashboard";
import { postCall } from "@moix197/base-ui";
import { TitleXl } from "@moix197/base-ui";
import { useParams, useRouter } from "next/navigation";
import React, {
    useContext,
    useEffect,
    useState,
    useCallback,
    useMemo,
} from "react";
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
    const [mainRelatedData, setMainRelatedData] = useState<Record<string, any>>(
        {}
    );
    const [regularTabData, setRegularTabData] = useState<Record<string, any>>(
        {}
    );
    const { showNotification } = useNotifications();
    const { config, updateFrontData, getAllItems } =
        useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();
    const router = useRouter();

    // Extract active tab from URL (default to "general")
    const activeTab = tab?.[0] || "general";

    // Load main item data
    useDashboardData(category, setExistingValues, itemId);

    // Get related items that should show at main/mainTop
    const relatedItems = useMemo(
        () => config[category]?.forms?.update?.related || [],
        [config, category]
    );

    const showAtMainItems = useMemo(
        () =>
            relatedItems.filter(
                (item: any) => item.showAtMain || item.showAtMainTop
            ),
        [relatedItems]
    );

    const regularTabItems = useMemo(
        () =>
            relatedItems.filter(
                (item: any) => !item.showAtMain && !item.showAtMainTop
            ),
        [relatedItems]
    );

    // Load all showAtMain/showAtMainTop data using getAllItems from context
    useEffect(() => {
        if (
            !existingValues?._id ||
            activeTab !== "general" ||
            showAtMainItems.length === 0
        ) {
            setMainRelatedData({});
            return;
        }

        const loadMainRelatedData = async () => {
            const dataPromises = showAtMainItems.map(async (item: any) => {
                const filter = { [item.relatedValue]: existingValues._id };
                const data = await getAllItems(item.name, filter);
                return { name: item.name, data: data || [] };
            });

            const results = await Promise.all(dataPromises);

            const dataMap = results.reduce(
                (acc: Record<string, any>, { name, data }) => {
                    acc[name] = data;
                    return acc;
                },
                {}
            );

            setMainRelatedData(dataMap);
        };

        loadMainRelatedData();
    }, [existingValues?._id, activeTab, getAllItems, showAtMainItems]);

    // Load data for regular tabs (only for active tab)
    useEffect(() => {
        if (
            !existingValues?._id ||
            activeTab === "general" ||
            regularTabItems.length === 0
        ) {
            return;
        }

        // Find the active tab item
        const activeTabItem = regularTabItems.find(
            (item: any) => item.name === activeTab
        );

        if (!activeTabItem) return;

        const loadTabData = async () => {
            const filter = { [activeTabItem.relatedValue]: existingValues._id };
            const data = await getAllItems(activeTabItem.name, filter);

            setRegularTabData((prev) => ({
                ...prev,
                [activeTabItem.name]: data || [],
            }));
        };

        loadTabData();
    }, [existingValues?._id, activeTab, getAllItems, regularTabItems]);

    const update = useCallback(
        async (
            formItem: object,
            cat: string,
            item_id: string,
            arrayContext?: { arrayName: string; index: number },
            finalValues?: any
        ) => {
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
                            updatedItem[key] = {
                                ...existingItem[key],
                                ...value,
                            };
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
        },
        [activeTenant, category, itemId, updateFrontData, showNotification]
    );

    const handleTabChange = useCallback(
        (newTabSlug: string) => {
            router.push(
                `/dashboard/${tenantSlug}/${category}/${itemId}/${newTabSlug}`,
                { scroll: false }
            );
        },
        [router, tenantSlug, category, itemId]
    );

    const Icon = useMemo(
        () => config[category]?.data?.icon,
        [config, category]
    );

    const getRelatedItemsAndOrderByPosition = useCallback((relatedItems) => {
        const tempObj = { showAtMainTop: [], showAtMain: [], regular: [] };

        relatedItems.forEach((item) => {
            tempObj[
                item?.showAtMainTop
                    ? "showAtMainTop"
                    : item?.showAtMain
                    ? "showAtMain"
                    : "regular"
            ].push(item);
        });

        return tempObj;
    }, []);

    const relatedItemsAry = useMemo(
        () =>
            relatedItems.length > 0
                ? getRelatedItemsAndOrderByPosition(relatedItems)
                : [],
        [relatedItems, getRelatedItemsAndOrderByPosition]
    );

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
                        relatedItemsAry={relatedItemsAry}
                        arrayListItems={
                            config[category]?.forms?.update?.arrayList
                        }
                        mainRelatedData={mainRelatedData}
                        regularTabData={regularTabData}
                        activeTab={activeTab}
                        router={router}
                        onTabChange={handleTabChange}
                    ></MainWithTabs>
                </main>
            )}
        </div>
    );
}

export default Dashboard;

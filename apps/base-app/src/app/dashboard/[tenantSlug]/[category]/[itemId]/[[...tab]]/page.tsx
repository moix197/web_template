"use client";
import { useNotificationActions } from "@moix197/notifications";
import { MainWithTabs } from "@moix197/dashboard";
import { postCall } from "@moix197/base-ui";
import { TitleXl } from "@moix197/base-ui";
import { useParams } from "next/navigation";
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
import { useRouter } from "next/navigation";

function CategoryTabs() {
    const { category, itemId, tab, tenantSlug } = useParams() as {
        category: string;
        itemId: string;
        tab?: string[];
        tenantSlug: string;
    };

    const [existingValues, setExistingValues] = useState<any>({});
    const [mainRelatedData, setMainRelatedData] = useState<any>({});
    const [regularTabData, setRegularTabData] = useState<any>({});
    const [isLoadingMainRelated, setIsLoadingMainRelated] = useState(false);
    const [isLoadingRegularTab, setIsLoadingRegularTab] = useState(false);
    const { showNotification } = useNotificationActions();
    const { config, getAllItems, cacheVersion } =
        useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();
    const router = useRouter();

    // Extract active tab from URL (default to "general")
    const activeTab = tab?.[0] || "general";

    // Load main item data
    useDashboardData(category, setExistingValues, itemId);

    // Redirect if user loses access to this item
    useEffect(() => {
        // Only check after initial load (when we've attempted to fetch the item)
        // If existingValues is null/empty and we have an itemId, user lost access
        if (itemId && existingValues === null) {
            console.log(
                `[Access Removed] Redirecting from ${category}/${itemId} - no access`
            );
            router.push(`/dashboard/${tenantSlug}/${category}`);
        }
    }, [existingValues, itemId, category, tenantSlug, router]);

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

    // Load data for showAtMain/showAtMainTop items
    useEffect(() => {
        if (!existingValues?._id || showAtMainItems.length === 0) {
            setIsLoadingMainRelated(false);
            return;
        }

        if (activeTab !== "general") {
            setIsLoadingMainRelated(false);
            return;
        }

        const loadMainRelatedData = async () => {
            setIsLoadingMainRelated(true);
            const result: Record<string, any> = {};

            await Promise.all(
                showAtMainItems.map(async (item: any) => {
                    const filter = {
                        [item.relatedValue]:
                            existingValues[item?.passedValue] ||
                            existingValues._id,
                        ...(item?.aditionalDataForFetching
                            ? item?.aditionalDataForFetching
                            : {}),
                    };
                    const data = await getAllItems(
                        item.name,
                        filter,
                        null,
                        {
                            parentCategory: category,
                            parentItemId: existingValues._id,
                        }
                    );
                    result[item.name] = data || [];
                })
            );

            setMainRelatedData(result);
            setIsLoadingMainRelated(false);
        };

        loadMainRelatedData();
    }, [
        existingValues?._id,
        activeTab,
        getAllItems,
        showAtMainItems,
        cacheVersion,
    ]);

    // Load data for regular tabs (only for active tab)
    useEffect(() => {
        if (
            !existingValues?._id ||
            activeTab === "general" ||
            regularTabItems.length === 0
        ) {
            setIsLoadingRegularTab(false);
            return;
        }

        const activeTabItem = regularTabItems.find(
            (item: any) => item.name === activeTab
        );

        if (!activeTabItem) {
            setIsLoadingRegularTab(false);
            return;
        }

        const loadTabData = async () => {
            setIsLoadingRegularTab(true);
            if (activeTabItem.name == "weddings") {
                console.log("activeTabItem", activeTabItem);
                console.log("existingValues", existingValues);
            }
            const filter = {
                [activeTabItem.relatedValue]:
                    existingValues[activeTabItem?.passedValue] ||
                    existingValues._id,
                ...(activeTabItem?.aditionalDataForFetching
                    ? activeTabItem?.aditionalDataForFetching
                    : {}),
            };
            const data = await getAllItems(
                activeTabItem.name,
                filter,
                null,
                {
                    parentCategory: category,
                    parentItemId: existingValues._id,
                }
            );

            setRegularTabData((prev) => ({
                ...prev,
                [activeTabItem.name]: data || [],
            }));
            setIsLoadingRegularTab(false);
        };

        loadTabData();
    }, [
        existingValues?._id,
        activeTab,
        getAllItems,
        regularTabItems,
        cacheVersion,
    ]);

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
            // Don't call updateFrontData here - let websocket handle it for consistency
            // This prevents race conditions between local and websocket updates
            showNotification(result);
            return result;
        },
        [activeTenant, category, itemId, showNotification]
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
                        <div>{Icon && <Icon size={25} />}</div>
                    </div>
                    <MainWithTabs
                        existingValues={existingValues}
                        category={category}
                        itemId={existingValues?._id}
                        tenantSlug={tenantSlug}
                        updateCb={update}
                        config={config}
                        activeTenant={activeTenant}
                        activeTenantId={activeTenant?._id}
                        relatedItemsAry={relatedItemsAry}
                        arrayListItems={
                            config[category]?.forms?.update?.arrayList
                        }
                        mainRelatedData={mainRelatedData}
                        regularTabData={regularTabData}
                        activeTab={activeTab}
                        isLoadingMainRelated={isLoadingMainRelated}
                        isLoadingRegularTab={isLoadingRegularTab}
                    ></MainWithTabs>
                </main>
            )}
        </div>
    );
}

export default CategoryTabs;

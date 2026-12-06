"use client";
import { useNotificationActions } from "@moix197/notifications";
import { MainWithTabs } from "@moix197/dashboard";
import {
    CategoryPageHeader,
    postCall,
    SectionNavigator,
    TitleLg,
} from "@moix197/base-ui";
import { useParams } from "next/navigation";
import React, {
    useContext,
    useEffect,
    useState,
    useCallback,
    useMemo,
} from "react";
import { useDashboardData, useRelatedItemsData } from "@moix197/dashboard";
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
    const { showNotification } = useNotificationActions();
    const { config } = useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();
    const router = useRouter();

    // Extract active tab from URL (default to "general")
    const activeTab = tab?.[0] || "general";

    // Load main item data
    useDashboardData(category, setExistingValues, itemId);

    // Get related items config
    const relatedItems = useMemo(
        () => config[category]?.forms?.update?.related || [],
        [config, category],
    );

    // Load related items data using reusable hook
    const {
        mainRelatedData,
        regularTabData,
        isLoadingMainRelated,
        isLoadingRegularTab,
    } = useRelatedItemsData({
        relatedItems,
        parentCategory: category,
        parentItemId: existingValues?._id || null,
        parentItemData: existingValues,
        activeTab,
        depth: 0,
        maxDepth: 2,
        visitedCategories: [],
    });

    // Redirect if user loses access to this item
    useEffect(() => {
        // Only check after initial load (when we've attempted to fetch the item)
        // If existingValues is null/empty and we have an itemId, user lost access
        if (itemId && existingValues === null) {
            console.log(
                `[Access Removed] Redirecting from ${category}/${itemId} - no access`,
            );
            router.push(`/dashboard/${tenantSlug}/${category}`);
        }
    }, [existingValues, itemId, category, tenantSlug, router]);

    // Redirect to canonical seqId URL when arriving via _id
    useEffect(() => {
        if (!existingValues?._id) return;
        const seqId = existingValues?.seqId;
        if (seqId && String(itemId) !== String(seqId)) {
            const tabSuffix = activeTab !== "general" ? `/${activeTab}` : "";
            router.replace(`/dashboard/${tenantSlug}/${category}/${seqId}${tabSuffix}`);
        }
    // Keyed only on the loaded item's ids: adding itemId/activeTab could redirect back to a stale item while navigating between items
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [existingValues?._id, existingValues?.seqId]);

    const update = useCallback(
        async (
            formItem: object,
            cat: string,
            item_id: string,
            arrayContext?: { arrayName: string; index: number },
            finalValues?: any,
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
                        formItem as Record<string, any>,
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
        [activeTenant, itemId, showNotification],
    );

    const Icon = useMemo(
        () => config[category]?.data?.icon,
        [config, category],
    );

    const getRelatedItemsAndOrderByPosition = useCallback((
        relatedItems: Array<{ showAtMainTop?: boolean; showAtMain?: boolean }>,
    ) => {
        const tempObj: Record<
            "showAtMainTop" | "showAtMain" | "regular",
            typeof relatedItems
        > = { showAtMainTop: [], showAtMain: [], regular: [] };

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
        [relatedItems, getRelatedItemsAndOrderByPosition],
    );

    return (
        <div>
            {existingValues && (
                <main className="flex-1  py-6 p-0 md:px-0 md:py-0 flex flex-wrap">
                    {config[category]?.data?.singularName && (
                        <CategoryPageHeader
                            icon={Icon && Icon}
                            title={`${config[category]?.data?.singularName} - Update`}
                        ></CategoryPageHeader>
                    )}
                    {/*<div className="w-full flex justify-start items-center uppercase mb-6 gap-2  ">
                            <div>{Icon && <Icon size={25} />}</div>
                            <TitleLg>
                                {config[category]?.data?.singularName} - Update
                            </TitleLg>
                        </div>-*/}
                    <MainWithTabs
                        existingValues={existingValues}
                        category={category}
                        parentCategory=""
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

                    {/* Section Navigator - Floating "Jump to..." button for mobile */}
                    {/*<SectionNavigator showOnDesktop={false} />*/}
                </main>
            )}
        </div>
    );
}

export default CategoryTabs;

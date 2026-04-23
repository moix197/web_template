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
    const { config, bulkFetch } = useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();
    const router = useRouter();

    // Extract active tab from URL (default to "general")
    const activeTab = tab?.[0] || "general";

    // Align the detail-page main-item cache slot with the one `prefetchItemBundle`
    // writes on hover (`{ _id: itemId }`). Without the 4th arg, `useDashboardData`
    // hits the no-filter slot and re-fetches on mount.
    const idFilter = useMemo(() => ({ _id: itemId }), [itemId]);

    // Load main item data
    useDashboardData(category, setExistingValues, itemId, idFilter);

    // Get related items config
    const relatedItems = useMemo(
        () => config[category]?.forms?.update?.related || [],
        [config, category],
    );

    // Warm the detail-page cache on mount: one bulkFetch POST covers the
    // main item + all showAtMain/showAtMainTop related entries that do NOT
    // depend on `passedValue`. Entries with `passedValue` resolve their
    // filter from `parentItemData` and are left to `useRelatedItemsData`.
    const warmableRelated = useMemo(
        () =>
            relatedItems
                .filter(
                    (r: any) =>
                        (r?.showAtMain || r?.showAtMainTop) && !r?.passedValue,
                )
                .map((r: any) => ({
                    category: r.name,
                    filters: {
                        [r.relatedValue]: itemId,
                        ...(r.aditionalDataForFetching || {}),
                    },
                })),
        [relatedItems, itemId],
    );

    useEffect(() => {
        if (!category || !itemId) return;
        void bulkFetch([
            { category, filters: { _id: itemId } },
            ...warmableRelated,
        ]);
    }, [category, itemId, warmableRelated, bulkFetch]);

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
            router.replace(
                `/dashboard/${tenantSlug}/${category}/${seqId}${tabSuffix}`,
            );
        }
    }, [existingValues?._id, existingValues?.seqId]);

    const update = useCallback(
        async ({
            data,
            category: cat,
            itemId: item_id,
            arrayContext,
            parentValues,
        }: {
            data: any;
            category: string;
            itemId: string;
            arrayContext?: { arrayName: string; index: number };
            parentValues?: any;
        }) => {
            let processedData = data;

            if (arrayContext && parentValues) {
                const { arrayName, index } = arrayContext;
                const existingArray = parentValues[arrayName] || [];
                const existingItem = existingArray[index] || {};
                const updatedItem = { ...existingItem, ...data };

                for (const [key, value] of Object.entries(
                    data as Record<string, any>,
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

                const newArray = [...existingArray];
                newArray[index] = updatedItem;
                processedData = { [arrayName]: newArray };
            }

            const postItem = {
                data: processedData,
                category: cat,
                activeTenant: activeTenant || null,
                id: item_id || itemId,
            };
            const result = await postCall("/api/update", postItem);
            showNotification(result);
            return result;
        },
        [activeTenant, itemId, showNotification],
    );

    const Icon = useMemo(
        () => config[category]?.data?.icon,
        [config, category],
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

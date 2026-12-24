"use client";
import {
    notificationFromResponse,
    useNotificationActions,
} from "@moix197/notifications";
import { MainWithTabs, toAutoSaveResult } from "@moix197/dashboard";
import type { DashboardRelatedSection } from "@moix197/dashboard";
import {
    AlertBanner,
    CategoryPageHeader,
    postCall,
} from "@moix197/base-ui";
import { useParams } from "next/navigation";
import React, {
    useContext,
    useEffect,
    useState,
    useCallback,
    useMemo,
} from "react";
import {
    useDashboardData,
    useRelatedItemsData,
    useCategoryStatus,
    useRecordLists,
    findRow,
} from "@moix197/dashboard";
import { DashboardDataContext } from "@moix197/dashboard";
import { useTenantData } from "@moix197/workspaces";
import { uiStrings, useLocale } from "@moix197/i18n";
import { useRouter } from "next/navigation";
import { isRecord, readProperty } from "@moix197/helpers";
import type { DataRecord } from "@moix197/helpers";
import type { DashboardItem, UpdateCbOptions } from "@moix197/dashboard";

/** `rows` with `data` merged into row `index`; plain-object fields merge one level deep. */
function mergeIntoRow(rows: unknown[], data: DataRecord, index: number): unknown[] {
    const existingItem = rows[index] || {};
    // `Object.assign` copies own enumerable properties as the spreads did.
    const updatedItem: DataRecord = Object.assign<DataRecord, unknown, DataRecord>(
        {},
        existingItem,
        data,
    );

    for (const [key, value] of Object.entries(data)) {
        if (isRecord(value) && !Array.isArray(value)) {
            updatedItem[key] = Object.assign<DataRecord, unknown, DataRecord>(
                {},
                readProperty(existingItem, key),
                value,
            );
        }
    }

    const newRows = [...rows];
    newRows[index] = updatedItem;
    return newRows;
}

function CategoryTabs() {
    const { category, itemId, tab, tenantSlug } = useParams() as {
        category: string;
        itemId: string;
        tab?: string[];
        tenantSlug: string;
    };

    // The loaded item; `null` once the fetch finds none (access removed).
    const [existingValues, setExistingValues] = useState<DashboardItem | null>({});
    const { showNotification } = useNotificationActions();
    const { config, updateFrontData } = useContext(DashboardDataContext);
    const { noteLoaded, getRows, noteSaved } = useRecordLists();
    const { activeTenant } = useTenantData();
    const { locale } = useLocale();
    const router = useRouter();

    // Extract active tab from URL (default to "general")
    const activeTab = tab?.[0] || "general";

    // Load main item data
    useDashboardData(category, setExistingValues, itemId);
    useEffect(() => noteLoaded(existingValues), [existingValues, noteLoaded]);

    // Phase-aware status for the item category — used to disambiguate
    // "fetch in flight" from "fetch completed and item is absent" so the
    // redirect below only fires on confirmed not-found (never on error).
    // `filters` is `null` to match the null/undefined filter pair the
    // `useDashboardData` call above sends downstream (key: `category::tenant::none`).
    const itemStatus = useCategoryStatus(category, null);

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

    // Redirect if user loses access to this item.
    // Phase guard: only redirect when the fetch has completed successfully
    // AND the item is confirmed absent from the loaded array. Never redirect
    // on error — a network failure should surface an error, not silently
    // bounce the user out. `itemStatus.phase` is included in the dep array
    // intentionally so the effect re-runs on the `idle → loading → success`
    // transition and fires exactly once when the success state is reached.
    // Dual-path note: on hover-prefetch entry, `prefetchItemBundle` warms the
    // `_id`-filtered slot + item index — NOT this unfiltered list key — so
    // `itemStatus` stays `idle` and this effect is a no-op (item is read
    // synchronously from the index). The guard remains load-bearing for
    // direct-URL navigation, where `useDashboardData` runs the list fetch.
    useEffect(() => {
        if (!itemId) return;
        if (itemStatus.phase === "success" && existingValues === null) {
            console.log(
                `[Access Removed] Redirecting from ${category}/${itemId} - no access`,
            );
            router.push(`/dashboard/${tenantSlug}/${category}`);
        }
    }, [
        itemStatus.phase,
        existingValues,
        itemId,
        category,
        tenantSlug,
        router,
    ]);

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
    // Keyed only on the loaded item's ids: adding itemId/activeTab could redirect back to a stale item while navigating between items
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [existingValues?._id, existingValues?.seqId]);

    const update = useCallback(
        async ({
            data,
            category: cat,
            itemId: item_id,
            arrayContext,
            changeRows,
            parentValues,
        }: UpdateCbOptions) => {
            const id = item_id || itemId;
            const listName = parentValues ? (arrayContext ?? changeRows)?.arrayName : undefined;
            let rows: unknown[] | null = null;
            if (listName !== undefined) {
                const lastRows = getRows(id, parentValues, listName);
                if (arrayContext) {
                    const position = findRow(lastRows, arrayContext.row, arrayContext.index, arrayContext.count);
                    rows = position === -1 ? null : mergeIntoRow(lastRows, data, position);
                } else {
                    rows = changeRows?.change(lastRows) ?? null;
                }
                if (!rows) {
                    const gone = { err: true, message: uiStrings.errors.changedMeanwhile[locale] };
                    showNotification(gone);
                    return gone;
                }
            }

            const postItem = {
                data: listName !== undefined ? { [listName]: rows } : data,
                category: cat,
                activeTenant: activeTenant || null,
                id,
            };
            const result = await postCall("/api/update", postItem);
            showNotification(notificationFromResponse(result));
            if (listName !== undefined && rows && isRecord(result) && !result.err) {
                noteSaved(id, listName, rows);
                // Without live updates nothing else shows the new rows, here or on the next visit.
                updateFrontData(cat, String(id), { [listName]: rows }, false);
            }
            return toAutoSaveResult(result);
        },
        [activeTenant, itemId, locale, showNotification, getRows, noteSaved, updateFrontData],
    );

    const Icon = useMemo(
        () => config[category]?.data?.icon,
        [config, category],
    );

    const getRelatedItemsAndOrderByPosition = useCallback((
        relatedItems: readonly DashboardRelatedSection[],
    ) => {
        const tempObj: Record<
            "showAtMainTop" | "showAtMain" | "regular",
            DashboardRelatedSection[]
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

    if (itemStatus.phase === "error") {
        return (
            <div>
                <AlertBanner
                    type="error"
                    title="Unable to load item"
                    description={
                        itemStatus.error ||
                        "An error occurred while loading this item. Please try refreshing the page."
                    }
                />
            </div>
        );
    }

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
                        // "" before the tenant loads, as the tenant container passes it.
                        activeTenantId={activeTenant?._id ?? ""}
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

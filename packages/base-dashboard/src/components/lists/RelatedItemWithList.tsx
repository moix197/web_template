import { DraftPendingIndicator } from "./DraftPendingIndicator";
import { resolveInlineDraftBranch } from "@moix197/helpers";
import { MainWithTabs } from "../tabs/MainWithTabs";
import { ArrayList } from "./ArrayList";
import { RelatedListInput } from "@moix197/forms/src/components/RelatedListInput";
import { RelatedListInputGroup } from "@moix197/forms/src/components/RelatedListInputGroup";
import {
    postCall,
    ListSkeleton,
    SelectionGridRelatedWrapper,
    FileListDisplay,
    CommentList,
} from "@moix197/base-ui";
import { SolidButton } from "@moix197/base-ui";
import {
    notificationFromResponse,
    useNotificationActions,
} from "@moix197/notifications";
import { useContext, useMemo, useCallback } from "react";
import { readProperty, readPropertyStrict } from "@moix197/helpers";
import type { DataRecord } from "@moix197/helpers";
import { useRelatedItemsData } from "../../hooks/useRelatedItemsData";
import { DashboardDataContext } from "../../providers/DashboardDataContextProvider";
import type { ArrayListValues } from "./ArrayList";
import type { RelatedListGroup } from "@moix197/forms/src/types";
import type { DashboardItem } from "../../types/dashboard.types";
import type { UpdateCbFn } from "../../types/updateCb";
import type {
    DashboardConfigMap,
    DashboardFieldListSection,
    DashboardRelatedSection,
    RelatedPosition,
    RelatedSectionWithValues,
} from "../../types/sections.types";

/**
 * The record `resolveInlineDraftBranch` checks: only a string `status` can
 * match a pipeline status, so other values read as absent (same branch).
 */
function toDraftStatusRecord(
    values: ArrayListValues | undefined,
): { status?: string } | undefined {
    if (!values) return values;
    const status = readPropertyStrict(values, "status");
    return { status: typeof status === "string" ? status : undefined };
}

type RenderGroup = NonNullable<RelatedSectionWithValues["renderGroup"]>;

/** `tabs[name]`; like the strict read it replaces, a group without `tabs` throws. */
function readTabLabel(tabs: RenderGroup["tabs"], name: string): string | undefined {
    if (tabs === undefined) {
        throw new TypeError(`Cannot read properties of undefined (reading '${name}')`);
    }
    return tabs[name];
}

/**
 * `RelatedListInputGroup`'s `groupConfig`: the group's lists with their full
 * section configs.
 */
function buildRenderGroupConfig(
    renderGroup: RenderGroup,
    allRelatedItems: readonly RelatedSectionWithValues[],
): RelatedListGroup {
    return {
        name: renderGroup.id,
        label: renderGroup.label,
        lists: renderGroup.items.map((itemName: string) => {
            // Find the related item config from allRelatedItems
            const itemConfig = allRelatedItems.find(
                (item) => item.name === itemName,
            );
            return {
                name: itemName,
                tabLabel: readTabLabel(renderGroup.tabs, itemName),
                ...itemConfig, // Spread full config (label, actions, tables, etc.)
            };
        }),
    };
}

/** Rows per list of a render group. */
function buildRenderGroupRows(
    renderGroup: RenderGroup,
    allRelatedItems: readonly RelatedSectionWithValues[],
): Record<string, DashboardItem[]> {
    return renderGroup.items.reduce(
        (acc: Record<string, DashboardItem[]>, itemName: string) => {
            const itemConfig = allRelatedItems.find(
                (item) => item.name === itemName,
            );
            acc[itemName] = itemConfig?.values || [];
            return acc;
        },
        {},
    );
}

interface RelatedItemWithListProps {
    /** The related row (or, for `showAsArrayList`, all related rows). */
    existingValues: ArrayListValues | undefined;
    category: string;
    parentCategory: string;
    sectionTitle: string;
    config: DashboardConfigMap;
    updateCb: UpdateCbFn;
    relatedItemsAry: readonly DashboardRelatedSection[];
    arrayListItems: readonly DashboardFieldListSection[];
    /** Id of the related row (`undefined` when none is loaded). */
    itemId: string | undefined;
    relatedItem: RelatedSectionWithValues;
    /** Id of the parent record (`undefined` while none is loaded). */
    parentId: string | undefined;
    reloadData?: () => void;
    activeTenantId: string;
    tenantSlug: string;
    isLoading?: boolean;
    itemUrl?: string;
    allRelatedItems?: readonly RelatedSectionWithValues[]; // For group rendering
    depth?: number; // Current nesting depth
    maxDepth?: number; // Maximum allowed depth
    visitedCategories?: string[]; // Track visited categories for circular ref prevention
    hasOwnTab?: boolean;
    activeTab?: string; // Active tab for nested items
}

function RelatedItemWithList({
    existingValues,
    category,
    parentCategory,
    sectionTitle,
    config,
    updateCb,
    relatedItemsAry,
    arrayListItems,
    itemId,
    relatedItem,
    parentId,
    reloadData,
    activeTenantId,
    tenantSlug,
    itemUrl,
    isLoading = false,
    allRelatedItems = [],
    depth = 0,
    maxDepth = 2,
    visitedCategories = [],
    hasOwnTab,
    activeTab = "general",
}: RelatedItemWithListProps) {
    const { showNotification } = useNotificationActions();
    const { clearCategoryCache } = useContext(DashboardDataContext);

    // Determine if this item should load nested related items
    // Only for MainWithTabs layout (default case), not special layouts
    const shouldLoadNested = useMemo(() => {
        // Skip if has custom component
        if (relatedItem?.customComponent) return false;

        // Skip if part of a render group
        if (relatedItem?.partOfGroup) return false;

        // Skip if is a render group trigger
        if (relatedItem?.renderGroup) return false;

        // Skip if is a special list input
        if (relatedItem?.showListInput) return false;

        // Skip if is array list
        if (relatedItem?.showAsArrayList) return false;

        // Skip if max depth reached
        if (depth >= maxDepth) return false;

        // Skip if would create circular reference
        if (visitedCategories.includes(category)) return false;

        return true;
    }, [relatedItem, depth, maxDepth, visitedCategories, category]);

    // Fetch nested related items data for MainWithTabs layout
    const {
        mainRelatedData: nestedMainRelatedData,
        regularTabData: nestedRegularTabData,
        isLoadingMainRelated: isLoadingNestedMain,
        isLoadingRegularTab: isLoadingNestedTab,
    } = useRelatedItemsData({
        relatedItems: shouldLoadNested ? relatedItemsAry : [],
        parentCategory: category,
        parentItemId: itemId || null,
        parentItemData: existingValues || {},
        activeTab,
        depth: depth + 1,
        maxDepth,
        visitedCategories: [...visitedCategories, category],
    });

    // Transform flat array to structured object for MainWithTabs
    const getRelatedItemsAndOrderByPosition = useCallback((items: readonly DashboardRelatedSection[]) => {
        const tempObj: Record<RelatedPosition, DashboardRelatedSection[]> = { showAtMainTop: [], showAtMain: [], regular: [] };

        items.forEach((item) => {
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

    const structuredRelatedItems = useMemo(
        () =>
            relatedItemsAry.length > 0
                ? getRelatedItemsAndOrderByPosition(relatedItemsAry)
                : { showAtMainTop: [], showAtMain: [], regular: [] },
        [relatedItemsAry, getRelatedItemsAndOrderByPosition],
    );

    // Forms hand the created item over as `unknown`; `Object.assign` copies
    // its own enumerable properties exactly as the object spread did.
    async function createNew(formItem: unknown, category: string) {
        let tempObj: DataRecord = Object.assign<DataRecord, unknown>({}, formItem);
        tempObj[String(relatedItem.relatedValue)] = parentId;

        if (relatedItem?.additionalDataValues) {
            tempObj = { ...tempObj, ...relatedItem.additionalDataValues };
        }
        const postItem = {
            data: { ...tempObj, tenantId: activeTenantId },
            category,
        };

        const result = await postCall(
            config[category]?.dataSource?.create || "/api/create",
            postItem,
        );
        showNotification(notificationFromResponse(result));
        // Without live updates nothing else shows the new row.
        if (!readProperty(result, "err")) clearCategoryCache(category);
    }

    async function createRelatedItem() {
        let tempObj: DataRecord = {};
        tempObj[String(relatedItem.relatedValue)] = parentId;

        const postItem = { data: tempObj, category };

        const result = await postCall("/api/create", postItem);
        showNotification(notificationFromResponse(result));
        //reloadData();
    }

    // Show skeleton while loading
    /*if (isLoading) {
        return <ListSkeleton />;
    }*/

    // Forwarded to base-ui / forms props no honest type of these values
    // satisfies (see `ForeignPropValue`): file / comment / list-input rows
    // need fields `DashboardItem` does not promise, the section's fields are
    // typed unresolved, and the parent id is unset while none is loaded.
    const fileListParentId = parentId;
    const foreignRows = relatedItem?.values || [];
    const listInputRows = relatedItem?.values;
    const foreignSection = relatedItem;
    const foreignConfig = config;

    // Early return if part of a group (will be rendered by group trigger)
    if (relatedItem?.partOfGroup) {
        return null;
    }

    // Inline embed: compute what to show based on draft pipeline state.
    // Header actions (Approve/Send/Reject/Regenerate) now render inside the
    // form section header via GeneralTab's config-driven headerActions slot —
    // not as a floating row here. Only the pipeline-pending branch is handled inline.
    const branch = resolveInlineDraftBranch(toDraftStatusRecord(existingValues), []);
    const inlineEmbed = (() => {
        if (branch.kind === "pending") {
            return <DraftPendingIndicator status={branch.status} />;
        }
        // Terminal / actionable → form (header actions live in the section header)
        return (
            <>
                <MainWithTabs
                    existingValues={existingValues || []}
                    parentCategory={parentCategory}
                    category={category}
                    itemId={itemId}
                    tenantSlug={tenantSlug}
                    updateCb={updateCb}
                    config={config}
                    relatedItemsAry={structuredRelatedItems}
                    arrayListItems={arrayListItems}
                    activeTenantId={activeTenantId}
                    variant={
                        /*relatedItemsAry?.length > 0 ? "fullWidthSmall" :*/ "hiddenHeader"
                    }
                    mainRelatedData={nestedMainRelatedData}
                    regularTabData={nestedRegularTabData}
                    isLoadingMainRelated={isLoadingNestedMain}
                    isLoadingRegularTab={isLoadingNestedTab}
                    parentHasOwnTab={hasOwnTab}
                    activeTab={activeTab}
                    depth={depth + 1}
                />
            </>
        );
    })();

    return relatedItem?.customComponent === "FileListDisplay" ? (
        <FileListDisplay
            existingValues={foreignRows}
            rootName={relatedItem.rootName || category}
            itemId={fileListParentId}
            label={relatedItem.label || sectionTitle}
            allowUpload={relatedItem.allowUpload !== false}
            allowDelete={relatedItem.allowDelete !== false}
            activeTenantId={activeTenantId}
            category={category}
            parentCategory={parentCategory}
        />
    ) : relatedItem?.customComponent === "SelectionGrid" ? (
        <SelectionGridRelatedWrapper
            relatedItemData={foreignRows}
            relatedItem={foreignSection}
            activeTenantId={activeTenantId}
            reloadData={reloadData}
        />
    ) : relatedItem?.customComponent === "CommentList" ? (
        <CommentList
            relatedItemData={foreignRows}
            relatedItem={relatedItem}
            parentId={parentId}
            parentCategory={parentCategory}
        />
    ) : relatedItem?.renderGroup ? (
        <RelatedListInputGroup
            groupConfig={buildRenderGroupConfig(
                relatedItem.renderGroup,
                allRelatedItems,
            )}
            existingValues={buildRenderGroupRows(
                relatedItem.renderGroup,
                allRelatedItems,
            )}
            activeTenantId={activeTenantId}
            config={foreignConfig}
            updateCb={updateCb}
            createNew={createNew}
        />
    ) : relatedItem?.showListInput ? (
        <RelatedListInput
            existingValues={listInputRows}
            category={category}
            relatedItem={foreignSection}
            updateCb={updateCb}
            activeTenantId={activeTenantId}
            config={foreignConfig}
            parentId={parentId}
            createNew={createNew}
        />
    ) : relatedItem?.showAsArrayList ? (
        <ArrayList
            category={category}
            parentCategory={parentCategory}
            sectionTitle={sectionTitle}
            existingValues={relatedItem.values || []}
            arrayListItem={relatedItem}
            useDrawerToUpdate={relatedItem?.useDrawerToUpdate}
            formValues={config[category]?.forms?.create?.values || []}
            isRelated={true}
            updateCb={updateCb}
            newItemCb={createNew}
            activeTenantId={activeTenantId}
            itemUrl={itemUrl}
            isParentLoading={isLoading}
            displayMode={relatedItem?.itemsTable?.displayMode}
            allowDisplayModeToggle={relatedItem?.itemsTable?.allowDisplayModeToggle}
            groupBy={relatedItem?.itemsTable?.groupBy}
            groupOrder={relatedItem?.itemsTable?.groupOrder}
            allowGroupToggle={relatedItem?.itemsTable?.allowGroupToggle}
        ></ArrayList>
    ) : (
        inlineEmbed
    ); /*: (
        <div className="w-full">
            <SolidButton
                onClick={async () => {
                    await createRelatedItem();
                }}
            >
                Create {relatedItem.name}
            </SolidButton>
        </div>
    );*/
}

export { RelatedItemWithList };

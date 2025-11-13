import { MainWithTabs } from "../tabs/MainWithTabs";
import { ArrayList } from "./ArrayList";
import { RelatedListInput } from "@moix197/forms/src/components/RelatedListInput";
import { RelatedListInputGroup } from "@moix197/forms/src/components/RelatedListInputGroup";
import {
    postCall,
    ListSkeleton,
    SelectionGridRelatedWrapper,
    FileListDisplay,
} from "@moix197/base-ui";
import { SolidButton } from "@moix197/base-ui";
import { useNotificationActions } from "@moix197/notifications";
import { useEffect } from "react";

interface RelatedItemWithListProps {
    existingValues: any;
    category: string;
    sectionTitle: string;
    config: any;
    updateCb: any;
    relatedItemsAry: any[];
    arrayListItems: any[];
    itemId: string;
    relatedItem: any;
    parentId: string;
    reloadData?: any;
    activeTenantId: string;
    tenantSlug: string;
    isLoading?: boolean;
    itemUrl?: string;
    allRelatedItems?: any[]; // For group rendering
}

function RelatedItemWithList({
    existingValues,
    category,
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
}: RelatedItemWithListProps) {
    const { showNotification } = useNotificationActions();

    async function createNew(formItem: object, category: string) {
        let tempObj = { ...formItem } as Record<string, any>;
        tempObj[relatedItem.relatedValue] = parentId;

        if (relatedItem?.additionalDataValues) {
            tempObj = { ...tempObj, ...relatedItem.additionalDataValues };
        }
        const postItem = {
            data: { ...tempObj, tenantId: activeTenantId },
            category,
        };

        const result = await postCall(
            config[category]?.endpoints?.new || "/api/create",
            postItem
        );
        showNotification(result);
        //reloadData();
    }

    async function createRelatedItem() {
        let tempObj = {} as Record<string, any>;
        tempObj[relatedItem.relatedValue] = parentId;

        const postItem = { data: tempObj, category };

        const result = await postCall("/api/create", postItem);
        showNotification(result);
        //reloadData();
    }

    // Show skeleton while loading
    /*if (isLoading) {
        return <ListSkeleton />;
    }*/

    // Early return if part of a group (will be rendered by group trigger)
    if (relatedItem?.partOfGroup) {
        return null;
    }

    return relatedItem?.customComponent === "FileListDisplay" ? (
        <FileListDisplay
            existingValues={relatedItem.values || []}
            rootName={relatedItem.rootName || category}
            itemId={parentId}
            label={relatedItem.label || sectionTitle}
            allowUpload={relatedItem.allowUpload !== false}
            allowDelete={relatedItem.allowDelete !== false}
            activeTenantId={activeTenantId}
        />
    ) : relatedItem?.customComponent === "SelectionGrid" ? (
        <SelectionGridRelatedWrapper
            existingValues={relatedItem.values || []}
            relatedItemData={relatedItem.values || []}
            category={category}
            relatedItem={relatedItem}
            activeTenantId={activeTenantId}
            parentId={parentId}
            reloadData={reloadData}
        />
    ) : relatedItem?.renderGroup ? (
        <RelatedListInputGroup
            groupConfig={{
                name: relatedItem.renderGroup.id,
                label: relatedItem.renderGroup.label,
                lists: relatedItem.renderGroup.items.map((itemName: string) => {
                    // Find the related item config from allRelatedItems
                    const itemConfig = allRelatedItems.find((item: any) => item.name === itemName);
                    return {
                        name: itemName,
                        tabLabel: relatedItem.renderGroup.tabs[itemName],
                        ...itemConfig, // Spread full config (label, actions, tables, etc.)
                    };
                }),
            }}
            existingValues={
                relatedItem.renderGroup.items.reduce((acc: Record<string, any[]>, itemName: string) => {
                    const itemConfig = allRelatedItems.find((item: any) => item.name === itemName);
                    acc[itemName] = itemConfig?.values || [];
                    return acc;
                }, {})
            }
            activeTenantId={activeTenantId}
            config={config}
            updateCb={updateCb}
            createNew={createNew}
        />
    ) : relatedItem?.showListInput ? (
        <RelatedListInput
            existingValues={relatedItem.values}
            category={category}
            relatedItem={relatedItem}
            updateCb={updateCb}
            activeTenantId={activeTenantId}
            config={config}
            parentId={parentId}
            createNew={createNew}
        />
    ) : relatedItem?.showAsArrayList ? (
        <ArrayList
            category={category}
            sectionTitle={sectionTitle}
            existingValues={relatedItem.values || []}
            arrayListItem={relatedItem}
            useDrawerToUpdate={relatedItem?.useDrawerToUpdate}
            formValues={config[category]?.forms?.new || []}
            isRelated={true}
            updateCb={updateCb}
            newItemCb={createNew}
            activeTenantId={activeTenantId}
            itemUrl={itemUrl}
            isParentLoading={isLoading}
        ></ArrayList>
    ) : (
        <MainWithTabs
            existingValues={existingValues || []}
            category={category}
            itemId={itemId}
            tenantSlug={tenantSlug}
            updateCb={updateCb}
            config={config}
            relatedItemsAry={relatedItemsAry}
            arrayListItems={arrayListItems}
            activeTenantId={activeTenantId}
            variant={
                /*relatedItemsAry?.length > 0 ? "fullWidthSmall" :*/ "hiddenHeader"
            }
        ></MainWithTabs>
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

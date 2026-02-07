"use client";

import { useState } from "react";
import {
    SectionBorder,
    SolidButton,
    GenericModal,
    GenericTabs,
    GenericTabItem,
    Badge,
} from "@moix197/base-ui";
import { RelatedListInput } from "./RelatedListInput";

interface RelatedListInputGroupProps {
    groupConfig: any; // The parent config with groupedRelatedLists: true
    existingValues: Record<string, any[]>; // mainRelatedData object
    activeTenantId: string;
    config: any;
    category?: string;
    parentCategory?: string;
    updateCb: any;
    createNew?: (formItem: object, category: string) => Promise<void>;
}

// Map badge indicator colors to Badge component variants
function getBadgeVariant(
    color: string,
): "warning" | "success" | "failure" | "info" | "gray" {
    const variantMap: Record<
        string,
        "warning" | "success" | "failure" | "info" | "gray"
    > = {
        yellow: "warning",
        green: "success",
        red: "failure",
        blue: "info",
    };
    return variantMap[color] || "gray";
}

function RelatedListInputGroup({
    groupConfig,
    existingValues,
    activeTenantId,
    config,
    category,
    parentCategory,
    updateCb,
    createNew,
}: RelatedListInputGroupProps) {
    const [openModal, setOpenModal] = useState(false);
    const [activeTab, setActiveTab] = useState(0);

    // Calculate total count across all lists
    const totalCount =
        groupConfig.lists?.reduce((sum: number, list: any) => {
            const values = existingValues[list.name] || [];
            return sum + values.length;
        }, 0) || 0;

    // Calculate pending count and get badge indicator config
    let pendingCount = 0;
    let badgeIndicatorConfig: any = null;

    groupConfig.lists?.forEach((list: any) => {
        if (list.badgeIndicator) {
            const values = existingValues[list.name] || [];
            const matchingItems = values.filter(
                (item: any) =>
                    item[list.badgeIndicator.field] ===
                    list.badgeIndicator.value,
            );
            pendingCount += matchingItems.length;

            // Store the first badge indicator config found
            if (!badgeIndicatorConfig && matchingItems.length > 0) {
                badgeIndicatorConfig = list.badgeIndicator;
            }
        }
    });

    return (
        <div className="w-full">
            <SectionBorder>
                <SolidButton
                    className="w-full bg-fourth"
                    onClick={() => setOpenModal(true)}
                >
                    <span className="flex justify-between items-center w-full text-secondary hover:text-primary dark:hover:text-primary">
                        <span>
                            <span className="text-[10px]">review </span>
                            {groupConfig.label}
                        </span>
                        {pendingCount > 0 && badgeIndicatorConfig ? (
                            <Badge
                                color={getBadgeVariant(
                                    badgeIndicatorConfig.color,
                                )}
                                className="ml-2 text-md"
                            >
                                {pendingCount} {badgeIndicatorConfig.label}
                            </Badge>
                        ) : (
                            <Badge className="ml-2 text-md">{totalCount}</Badge>
                        )}
                    </span>
                </SolidButton>
            </SectionBorder>
            <GenericModal
                isOpen={openModal}
                onClose={() => setOpenModal(false)}
                size="2xl"
                className="min-h-[600px] flex flex-col justify-start"
                title={
                    <span className="flex items-center gap-3">
                        <span>{groupConfig.label}</span>
                        {pendingCount > 0 && badgeIndicatorConfig ? (
                            <Badge
                                color={getBadgeVariant(
                                    badgeIndicatorConfig.color,
                                )}
                                className="text-sm"
                            >
                                {pendingCount} {badgeIndicatorConfig.label}
                            </Badge>
                        ) : (
                            <Badge className="text-sm">{totalCount}</Badge>
                        )}
                    </span>
                }
            >
                <GenericTabs
                    activeTab={activeTab}
                    onTabChange={(tab) => setActiveTab(tab)}
                    variant="underline"
                    ariaLabel={groupConfig.label}
                >
                    {groupConfig.lists?.map((listConfig: any) => {
                        const listValues =
                            existingValues[listConfig.name] || [];
                        const listCount = listValues.length;

                        return (
                            <GenericTabItem
                                key={listConfig.name}
                                title={
                                    <span className="flex items-center gap-2">
                                        <span>
                                            {listConfig.tabLabel ||
                                                listConfig.label}
                                        </span>
                                        <Badge className="text-xs">
                                            {listCount}
                                        </Badge>
                                    </span>
                                }
                            >
                                <RelatedListInput
                                    existingValues={listValues}
                                    category={listConfig.name}
                                    relatedItem={listConfig}
                                    updateCb={updateCb}
                                    activeTenantId={activeTenantId}
                                    config={config}
                                    createNew={createNew}
                                    renderMode="embedded"
                                />
                            </GenericTabItem>
                        );
                    })}
                </GenericTabs>
            </GenericModal>
        </div>
    );
}

export { RelatedListInputGroup };

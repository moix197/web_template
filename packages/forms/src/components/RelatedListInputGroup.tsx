"use client";

import { useState } from "react";
import {
    SectionBorder,
    SolidButton,
    GenericModal,
    GenericTabs,
    GenericTabItem,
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

// Helper function to map badge colors to Tailwind classes
function getBadgeColorClasses(color: string): string {
    const colorMap: Record<string, string> = {
        yellow: "bg-yellow-500/20 text-yellow-400 border border-yellow-500/50",
        green: "bg-green-500/20 text-green-400 border border-green-500/50",
        red: "bg-red-500/20 text-red-400 border border-red-500/50",
        blue: "bg-blue-500/20 text-blue-400 border border-blue-500/50",
    };
    return (
        colorMap[color] ||
        "bg-gray-500/20 text-gray-400 border border-gray-500/50"
    );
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
                    list.badgeIndicator.value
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
                    <span className="flex justify-between items-center w-full text-secondary hover:text-primary dark:hover:text-secondary">
                        <span>
                            <span className="text-[10px]">review </span>
                            {groupConfig.label}
                        </span>
                        {pendingCount > 0 && badgeIndicatorConfig ? (
                            <span
                                className={`ml-2 px-3 py-1 rounded-full text-md font-medium ${getBadgeColorClasses(
                                    badgeIndicatorConfig.color
                                )}`}
                            >
                                {pendingCount} {badgeIndicatorConfig.label}
                            </span>
                        ) : (
                            <span className="ml-2 px-3 py-1 bg-primary rounded-full text-md text-secondary">
                                {totalCount}
                            </span>
                        )}
                    </span>
                </SolidButton>
            </SectionBorder>
            <GenericModal
                isOpen={openModal}
                onClose={() => setOpenModal(false)}
                size="2xl"
                title={
                    pendingCount > 0 && badgeIndicatorConfig
                        ? `${groupConfig.label} (${pendingCount} ${badgeIndicatorConfig.label})`
                        : `${groupConfig.label} (${totalCount})`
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
                                title={`${
                                    listConfig.tabLabel || listConfig.label
                                } (${listCount})`}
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

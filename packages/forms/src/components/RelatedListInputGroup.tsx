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
import type { UpdateCbFn } from "@moix197/dashboard";
import { RelatedListInput } from "./RelatedListInput";
import { toDisplayText } from "../utils";
import type {
    FormsConfigMap,
    RelatedItemRow,
    RelatedListGroup,
    RelatedListSection,
} from "../types";

interface RelatedListInputGroupProps {
    groupConfig: RelatedListGroup; // The parent config with groupedRelatedLists: true
    existingValues: Record<string, RelatedItemRow[]>; // mainRelatedData object
    activeTenantId: string;
    config: FormsConfigMap;
    category?: string;
    parentCategory?: string;
    updateCb: UpdateCbFn;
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
        groupConfig.lists?.reduce((sum: number, list) => {
            const values = existingValues[list.name] || [];
            return sum + values.length;
        }, 0) || 0;

    // Calculate pending count and get badge indicator config
    let pendingCount = 0;
    let badgeIndicatorConfig: RelatedListSection["badgeIndicator"] | null = null;

    for (const list of groupConfig.lists ?? []) {
        const indicator = list.badgeIndicator;
        if (indicator) {
            const values = existingValues[list.name] || [];
            const matchingItems = values.filter(
                (item) => item[indicator.field] === indicator.value,
            );
            pendingCount += matchingItems.length;

            // Store the first badge indicator config found
            if (!badgeIndicatorConfig && matchingItems.length > 0) {
                badgeIndicatorConfig = indicator;
            }
        }
    }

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
                    {groupConfig.lists?.map((listConfig) => {
                        const listValues =
                            existingValues[listConfig.name] || [];
                        const listCount = listValues.length;

                        return (
                            <GenericTabItem
                                key={listConfig.name}
                                title={
                                    <span className="flex items-center gap-2">
                                        <span>
                                            {toDisplayText(
                                                listConfig.tabLabel ||
                                                    listConfig.label,
                                            )}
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

"use client";

import { useState } from "react";
import { useDashboardData } from "../../hooks/useDashboardData";
import { SectionBorder, TableHover } from "@moix197/base-ui";

interface RecentItemsWidgetProps {
    title: string;
    category: string;
    limit?: number;
    filters?: Record<string, any>;
    displayFields: Array<{ key: string; label: string }>;
    linkPattern?: string;
    config?: any;
}

export function RecentItemsWidget({
    title,
    category,
    limit = 5,
    filters = {},
    displayFields,
    linkPattern,
    config,
}: RecentItemsWidgetProps) {
    const [items, setItems] = useState<any>(null);

    // Fetch data using existing hook
    useDashboardData(category, setItems, false, null, filters);

    const displayItems = items?.slice(0, limit) || [];
    const isEmpty = displayItems.length === 0;

    // Convert displayFields to TableHover's valuesToUse format and add QuickMenu
    const valuesToUse = [
        ...displayFields.map((f) => ({
            key: f.key,
            value: f.key,
            label: f.label,
        })),
        // Add QuickMenu column for edit/view navigation
        {
            key: "Actions",
            value: "actions",
            type: "quickMenu",
            className: "!col-span-2 sm:justify-center",
        },
    ];

    return (
        <SectionBorder title={title} collapsible={true} className="h-full">
            {isEmpty ? (
                <div className="text-center py-8 text-gray-500">
                    No items found
                </div>
            ) : (
                <TableHover
                    data={displayItems}
                    valuesToUse={valuesToUse}
                    itemUrl={linkPattern}
                    isRelated={false}
                    category={category}
                    config={config}
                />
            )}
        </SectionBorder>
    );
}

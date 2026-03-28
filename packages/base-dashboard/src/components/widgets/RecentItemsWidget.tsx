"use client";

import { useWidgetData } from "../../hooks/useWidgetData";
import { SectionBorder, TableHover } from "@moix197/base-ui";
import { WidgetSkeleton } from "./WidgetSkeleton";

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
    const state = useWidgetData(category, filters);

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

    if (state.status === "loading") {
        return (
            <SectionBorder title={title} collapsible={true} className="h-full">
                <WidgetSkeleton variant="list" rows={limit} />
            </SectionBorder>
        );
    }

    if (state.status === "empty") {
        return (
            <SectionBorder title={title} collapsible={true} className="h-full">
                <div className="text-center py-8 text-gray-500">
                    No items found
                </div>
            </SectionBorder>
        );
    }

    if (state.status === "error") {
        return (
            <SectionBorder title={title} collapsible={true} className="h-full">
                <div className="text-center py-8 text-gray-500">
                    Failed to load items
                </div>
            </SectionBorder>
        );
    }

    const displayItems = state.data.slice(0, limit);

    return (
        <SectionBorder title={title} collapsible={true} className="h-full">
            <TableHover
                data={displayItems}
                valuesToUse={valuesToUse}
                itemUrl={linkPattern}
                isRelated={false}
                category={category}
                config={config}
            />
        </SectionBorder>
    );
}

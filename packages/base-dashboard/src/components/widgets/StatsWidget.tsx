"use client";

import { useState, useMemo } from "react";
import { useDashboardData } from "../../hooks/useDashboardData";
import { SectionBorder } from "@moix197/base-ui";
import { getByPath } from "@moix197/helpers";
import * as FaIcons from "@react-icons/all-files/";

interface StatsWidgetProps {
    title: string;
    category: string;
    filters?: Record<string, any>;
    statType: "count" | "sum" | "average";
    field?: string; // Required for sum/average
    icon?: string; // Icon name like "FaBriefcase"
}

export function StatsWidget({
    title,
    category,
    filters = {},
    statType,
    field,
    icon,
}: StatsWidgetProps) {
    const [items, setItems] = useState<any>(null);

    // Fetch data using existing hook
    useDashboardData(category, setItems, false, null, filters);

    // Calculate stat
    const statValue = useMemo(() => {
        if (!items || items.length === 0) return 0;

        switch (statType) {
            case "count":
                return items.length;

            case "sum":
                if (!field) return 0;
                return items.reduce((sum: number, item: any) => {
                    const value = getByPath(item, field);
                    return sum + (Number(value) || 0);
                }, 0);

            case "average":
                if (!field || items.length === 0) return 0;
                const sum = items.reduce((total: number, item: any) => {
                    const value = getByPath(item, field);
                    return total + (Number(value) || 0);
                }, 0);
                return Math.round(sum / items.length);

            default:
                return 0;
        }
    }, [items, statType, field]);

    // Get icon component
    const IconComponent = icon ? (FaIcons as any)[icon] : null;

    return (
        <SectionBorder title={title} collapsible={true} className="h-full">
            <div className="flex items-center justify-between py-0">
                <div className="flex-1">
                    <div className="flex items-center  text-8xl font-bold text-gray-900 dark:text-white">
                        {statValue.toLocaleString()}
                    </div>
                    <div className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                        {statType === "count" && "Total items"}
                        {statType === "sum" && `Total ${field}`}
                        {statType === "average" && `Average ${field}`}
                    </div>
                </div>
                {IconComponent && (
                    <div className="text-4xl text-gray-400 dark:text-gray-600">
                        <IconComponent />
                    </div>
                )}
            </div>
        </SectionBorder>
    );
}

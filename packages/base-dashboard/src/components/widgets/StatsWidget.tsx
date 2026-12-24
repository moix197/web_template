"use client";

import { useMemo } from "react";
import { useWidgetData } from "../../hooks/useWidgetData";
import { SectionBorder } from "@moix197/base-ui";
import { getByPath, slugify } from "@moix197/helpers";
import { uiStrings, useLocale } from "@moix197/i18n";
import type { DashboardFilters, DashboardItem } from "../../types/dashboard.types";
import { ListLoadError } from "../ListLoadError";
import { WidgetSkeleton } from "./WidgetSkeleton";
import { getWidgetIcon } from "./widgetIcons";

interface StatsWidgetProps {
    title: string;
    /** Key of the box's stored folded state; from the title when left out. */
    sectionId?: string;
    category: string;
    filters?: DashboardFilters;
    /** Unset in a misconfigured widget (then no stat is computed). */
    statType?: "count" | "sum" | "average";
    field?: string; // Required for sum/average
    icon?: string; // Icon name like "FaBriefcase"
    /** Controlled persistence callbacks forwarded from useUserPreferences. */
    getPersistedState?: (sectionId: string) => boolean;
    onPersistState?: (sectionId: string, isOpen: boolean) => void;
}

export function StatsWidget({
    title,
    sectionId = slugify(title),
    category,
    filters = {},
    statType,
    field,
    icon,
    getPersistedState,
    onPersistState,
}: StatsWidgetProps) {
    const state = useWidgetData(category, filters);
    const { locale } = useLocale();

    // Calculate stat
    const statValue = useMemo(() => {
        if (state.status !== "loaded") return 0;
        const items = state.data;

        switch (statType) {
            case "count":
                return items.length;

            case "sum":
                if (!field) return 0;
                return items.reduce((sum: number, item: DashboardItem) => {
                    const value = getByPath(item, field);
                    return sum + (Number(value) || 0);
                }, 0);

            case "average":
                if (!field || items.length === 0) return 0;
                const total = items.reduce((acc: number, item: DashboardItem) => {
                    const value = getByPath(item, field);
                    return acc + (Number(value) || 0);
                }, 0);
                return Math.round(total / items.length);

            default:
                return 0;
        }
    }, [state, statType, field]);

    // Get icon component
    const IconComponent = getWidgetIcon(icon);

    const sectionBorderProps = {
        title,
        collapsible: true as const,
        sectionId,
        persistState: true as const,
        getPersistedState,
        onPersistState,
    };

    if (state.status === "loading") {
        return (
            <SectionBorder {...sectionBorderProps} className="h-full">
                <WidgetSkeleton variant="stat" />
            </SectionBorder>
        );
    }

    if (state.status === "error") {
        return (
            <SectionBorder {...sectionBorderProps} className="h-full">
                <ListLoadError hasRows={false} />
            </SectionBorder>
        );
    }

    return (
        <SectionBorder {...sectionBorderProps} className="h-full">
            {state.refreshFailed && <ListLoadError hasRows className="mb-4" />}
            <div className="flex items-center justify-between py-0">
                <div className="flex-1">
                    <div className="flex items-center  text-8xl font-bold text-gray-900 dark:text-white">
                        {statValue.toLocaleString(locale)}
                    </div>
                    <div className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                        {statType === "count" && uiStrings.common.totalItems[locale]}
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

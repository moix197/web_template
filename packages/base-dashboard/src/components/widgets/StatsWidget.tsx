"use client";

import { useMemo } from "react";
import type { ComponentType } from "react";
import { useWidgetData } from "../../hooks/useWidgetData";
import { SectionBorder } from "@moix197/base-ui";
import { getByPath, slugify } from "@moix197/helpers";
import type { DashboardFilters, DashboardItem } from "../../types/dashboard.types";
import { WidgetSkeleton } from "./WidgetSkeleton";
import * as FaIcons from "@react-icons/all-files/";

/**
 * `FaIcons[name]`. The package root re-exports only `IconBase`,
 * `IconContext` and `iconsManifest`, so `Fa*` names resolve to `undefined`
 * (see report). Non-components (the manifest) read as absent.
 */
function readIconExport(name: string): ComponentType | undefined {
    const iconExports: Readonly<Record<string, unknown>> = FaIcons;
    const candidate = iconExports[name];
    return isComponent(candidate) ? candidate : undefined;
}

function isComponent(value: unknown): value is ComponentType {
    return typeof value === "function";
}

interface StatsWidgetProps {
    title: string;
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
    category,
    filters = {},
    statType,
    field,
    icon,
    getPersistedState,
    onPersistState,
}: StatsWidgetProps) {
    // Stable sectionId derived from the widget title so box state is keyed consistently.
    const sectionId = slugify(title);
    const state = useWidgetData(category, filters);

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
    const IconComponent = icon ? readIconExport(icon) : null;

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
                <div className="text-center py-8 text-gray-500">
                    Failed to load stat
                </div>
            </SectionBorder>
        );
    }

    return (
        <SectionBorder {...sectionBorderProps} className="h-full">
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

"use client";

import React, { useMemo } from "react";
import { useWidgetData } from "../../hooks/useWidgetData";
import { useTenantTimezone } from "../../hooks/useTenantTimezone";
import { SectionBorder, toDateValue, toRenderableNode } from "@moix197/base-ui";
import { Link } from "@moix197/next-ui";
import { getByPath, slugify, formatInTenantTimezone } from "@moix197/helpers";
import type { DashboardFilters, DashboardItem } from "../../types/dashboard.types";
import { useLocale } from "@moix197/i18n";
import { WidgetSkeleton } from "./WidgetSkeleton";
import { buildRowLink } from "./widgetLinks";

interface UpcomingItemsWidgetProps {
    title: string;
    category: string;
    /** Unset in a misconfigured widget (items then have no date). */
    dateField: string | undefined;
    limit?: number;
    filters?: DashboardFilters;
    displayFields: Array<{ key: string; label: string; type?: string }>;
    linkPattern?: string;
    /** Controlled persistence callbacks forwarded from useUserPreferences. */
    getPersistedState?: (sectionId: string) => boolean;
    onPersistState?: (sectionId: string, isOpen: boolean) => void;
}

export function UpcomingItemsWidget({
    title,
    category,
    dateField,
    limit = 5,
    filters = {},
    displayFields,
    linkPattern,
    getPersistedState,
    onPersistState,
}: UpcomingItemsWidgetProps) {
    const state = useWidgetData(category, filters);
    const tenantTz = useTenantTimezone();
    const { locale } = useLocale();
    const sectionId = slugify(title);
    const sectionBorderProps = {
        title,
        collapsible: true as const,
        sectionId,
        persistState: true as const,
        getPersistedState,
        onPersistState,
    };

    // Sort by date field (upcoming = future dates first, sorted ascending)
    const displayItems = useMemo(() => {
        if (state.status !== "loaded") return [];

        const now = new Date();
        const sorted = [...state.data]
            .filter((item) => {
                const dateValue = getByPath(item, dateField);
                if (!dateValue) return false;
                const itemDate = toDateValue(dateValue);
                return itemDate >= now; // Only future dates
            })
            .sort((a, b) => {
                const dateA = toDateValue(getByPath(a, dateField));
                const dateB = toDateValue(getByPath(b, dateField));
                return dateA.getTime() - dateB.getTime(); // Ascending (soonest first)
            })
            .slice(0, limit);

        return sorted;
    }, [state, dateField, limit]);

    if (state.status === "loading") {
        return (
            <SectionBorder {...sectionBorderProps}>
                <WidgetSkeleton
                    variant="table"
                    rows={Math.min(limit, 3)}
                />
            </SectionBorder>
        );
    }

    if (state.status === "error") {
        return (
            <SectionBorder {...sectionBorderProps}>
                <div className="text-center py-8 text-gray-500">
                    Failed to load items
                </div>
            </SectionBorder>
        );
    }

    const isEmpty =
        state.status === "empty" || displayItems.length === 0;

    return (
        <SectionBorder {...sectionBorderProps}>
            {isEmpty ? (
                <div className="text-center py-8 text-gray-500">
                    No upcoming items
                </div>
            ) : (
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="border-b border-gray-200 dark:border-gray-700">
                                {displayFields.map((field) => (
                                    <th
                                        key={field.key}
                                        className="text-left py-2 px-3 font-semibold text-gray-700 dark:text-gray-300"
                                    >
                                        {field.label}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {displayItems.map((item: DashboardItem, index: number) => {
                                const itemLink = linkPattern
                                    ? buildRowLink(linkPattern, item)
                                    : null;

                                const rowContent = (
                                    <tr>
                                        {displayFields.map((field) => (
                                            <td
                                                key={field.key}
                                                className="py-3 px-3 text-secondary"
                                            >
                                                {(() => {
                                                    const raw = getByPath(
                                                        item,
                                                        field.key,
                                                    );
                                                    if (
                                                        field.type === "date" &&
                                                        raw
                                                    ) {
                                                        return formatInTenantTimezone(
                                                            toDateValue(raw),
                                                            tenantTz,
                                                            locale,
                                                        );
                                                    }
                                                    return toRenderableNode(raw) || "-";
                                                })()}
                                            </td>
                                        ))}
                                    </tr>
                                );

                                if (itemLink) {
                                    return (
                                        <Link
                                            key={item._id || index}
                                            href={itemLink}
                                            className="hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer border-b border-gray-100 dark:border-gray-800"
                                        >
                                            {rowContent}
                                        </Link>
                                    );
                                }

                                return (
                                    <React.Fragment key={item._id || index}>
                                        {rowContent}
                                    </React.Fragment>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </SectionBorder>
    );
}

"use client";

import { useMemo } from "react";
import { useWidgetData } from "../../hooks/useWidgetData";
import { useTenantTimezone } from "../../hooks/useTenantTimezone";
import { SectionBorder, toDateValue, toRenderableNode } from "@moix197/base-ui";
import { Link } from "@moix197/next-ui";
import { getByPath, slugify, formatInTenantTimezone } from "@moix197/helpers";
import type { DashboardFilters, DashboardItem } from "../../types/dashboard.types";
import { uiStrings, useLocale } from "@moix197/i18n";
import { ListLoadError } from "../ListLoadError";
import { WidgetSkeleton } from "./WidgetSkeleton";
import { buildRowLink } from "./widgetLinks";

interface UpcomingItemsWidgetProps {
    title: string;
    /** Key of the box's stored folded state; from the title when left out. */
    sectionId?: string;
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
    sectionId = slugify(title),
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
                <ListLoadError hasRows={false} />
            </SectionBorder>
        );
    }

    const displayValue = (item: DashboardItem, field: { key: string; type?: string }) => {
        const raw = getByPath(item, field.key);
        if (field.type === "date" && raw) {
            return formatInTenantTimezone(toDateValue(raw), tenantTz, locale);
        }
        return toRenderableNode(raw) || "-";
    };

    const isEmpty =
        state.status === "empty" || displayItems.length === 0;

    return (
        <SectionBorder {...sectionBorderProps}>
            {state.refreshFailed && <ListLoadError hasRows className="mb-4" />}
            {isEmpty ? (
                <div className="text-center py-8 text-muted-foreground">
                    {uiStrings.common.noUpcomingItems[locale]}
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

                                // The link goes inside each cell: a table row can't sit in an <a>
                                // (browsers move it out of the table when they parse the HTML).
                                return (
                                    <tr
                                        key={item._id || index}
                                        className={
                                            itemLink
                                                ? "hover:bg-gray-50 dark:hover:bg-gray-800 border-b border-gray-100 dark:border-gray-800"
                                                : undefined
                                        }
                                    >
                                        {displayFields.map((field, fieldIndex) => {
                                            const content = displayValue(item, field);
                                            return (
                                                <td key={field.key} className={itemLink ? "p-0 text-secondary" : "py-3 px-3 text-secondary"}>
                                                    {itemLink ? (
                                                        <Link
                                                            href={itemLink}
                                                            className="block py-3 px-3"
                                                            // One stop per row for the keyboard.
                                                            tabIndex={fieldIndex === 0 ? undefined : -1}
                                                        >
                                                            {content}
                                                        </Link>
                                                    ) : (
                                                        content
                                                    )}
                                                </td>
                                            );
                                        })}
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </SectionBorder>
    );
}

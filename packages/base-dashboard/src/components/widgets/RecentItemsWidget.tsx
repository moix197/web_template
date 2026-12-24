"use client";

import { useWidgetData } from "../../hooks/useWidgetData";
import { useTenantTimezone } from "../../hooks/useTenantTimezone";
import type { ComponentProps } from "react";
import { SectionBorder, TableHover } from "@moix197/base-ui";
import { slugify } from "@moix197/helpers";
import { uiStrings, useLocale } from "@moix197/i18n";
import type { DashboardFilters } from "../../types/dashboard.types";
import { ListLoadError } from "../ListLoadError";
import { WidgetSkeleton } from "./WidgetSkeleton";
import { linkPrefixFromPattern } from "./widgetLinks";

interface RecentItemsWidgetProps {
    title: string;
    /** Key of the box's stored folded state; from the title when left out. */
    sectionId?: string;
    category: string;
    limit?: number;
    filters?: DashboardFilters;
    displayFields: Array<{ key: string; label: string }>;
    linkPattern?: string;
    /** Category configs (locale-resolved), forwarded to the table's quick menu. */
    config?: ComponentProps<typeof TableHover>["config"];
    /** Controlled persistence callbacks forwarded from useUserPreferences. */
    getPersistedState?: (sectionId: string) => boolean;
    onPersistState?: (sectionId: string, isOpen: boolean) => void;
}

export function RecentItemsWidget({
    title,
    sectionId = slugify(title),
    category,
    limit = 5,
    filters = {},
    displayFields,
    linkPattern,
    config,
    getPersistedState,
    onPersistState,
}: RecentItemsWidgetProps) {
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
            <SectionBorder {...sectionBorderProps} className="h-full">
                <WidgetSkeleton variant="list" rows={limit} />
            </SectionBorder>
        );
    }

    if (state.status === "empty") {
        return (
            <SectionBorder {...sectionBorderProps} className="h-full">
                {state.refreshFailed && <ListLoadError hasRows className="mb-4" />}
                <div className="text-center py-8 text-muted-foreground">
                    {uiStrings.common.noItemsFound[locale]}
                </div>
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

    const displayItems = state.data.slice(0, limit);

    return (
        <SectionBorder {...sectionBorderProps} className="h-full">
            {state.refreshFailed && <ListLoadError hasRows className="mb-4" />}
            <TableHover
                data={displayItems}
                valuesToUse={valuesToUse}
                itemUrl={linkPrefixFromPattern(linkPattern)}
                isRelated={false}
                category={category}
                config={config}
                tenantTz={tenantTz}
            />
        </SectionBorder>
    );
}

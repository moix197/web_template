"use client";

import { useCallback } from "react";
import { RecentItemsWidget } from "./widgets/RecentItemsWidget";
import { StatsWidget } from "./widgets/StatsWidget";
import { UpcomingItemsWidget } from "./widgets/UpcomingItemsWidget";
import { useUserPreferences } from "../hooks/useUserPreferences";
import { getBoxState, buildBoxPatch, type BoxPatch } from "@moix197/helpers";

interface DashboardWidgetsProps {
    widgets: Array<{
        type: "recent" | "stats" | "upcoming";
        props: any;
        layout?: {
            className?: string;
        };
    }>;
    userTenantId?: string;
    tenantSlug: string;
    config?: any;
}

export function DashboardWidgets({
    widgets,
    userTenantId,
    tenantSlug,
    config,
}: DashboardWidgetsProps) {
    const { preferences, updatePreference } = useUserPreferences();

    // Stable callbacks — read/write box open-state via the preferences document.
    const getPersistedState = useCallback(
        (sectionId: string): boolean => getBoxState(preferences, sectionId),
        [preferences],
    );

    const onPersistState = useCallback(
        (sectionId: string, isOpen: boolean) => {
            // isOpen is the new expanded state from handleOpenChange.
            // closed = !isOpen → buildBoxPatch(sectionId, !isOpen) produces
            // the correct sparse patch: close → { value: false }, open → { unset: true }.
            const patch: BoxPatch = buildBoxPatch(sectionId, !isOpen);
            updatePreference(patch);
        },
        [updatePreference],
    );

    const widgetComponents = {
        recent: RecentItemsWidget,
        stats: StatsWidget,
        upcoming: UpcomingItemsWidget,
    };

    // Interpolate dynamic values in props
    const interpolateValue = (value: any, context: any): any => {
        if (typeof value === "string") {
            if (value.startsWith("{") && value.endsWith("}")) {
                const varName = value.slice(1, -1); // Remove { and }
                return context[varName];
            }
            // Replace {placeholder} in strings like URLs
            return value.replace(/\{(\w+)\}/g, (_, key) => context[key] || "");
        }
        if (typeof value === "object" && value !== null) {
            if (Array.isArray(value)) {
                return value.map((item) => interpolateValue(item, context));
            }
            const result: any = {};
            Object.keys(value).forEach((key) => {
                result[key] = interpolateValue(value[key], context);
            });
            return result;
        }
        return value;
    };

    const context = { userTenantId, tenantSlug };

    // Get className directly from layout config
    // Tailwind can detect classes in config files, so pass full class strings
    const getColSpanClass = (layout?: any): string => {
        return layout?.className || "";
    };

    return (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {widgets.map((widget, index) => {
                const WidgetComponent = widgetComponents[widget.type];
                if (!WidgetComponent) return null;

                // Interpolate all props recursively
                const interpolatedProps = interpolateValue(
                    widget.props,
                    context,
                );

                // Get col-span classes for responsive layout
                const colSpanClass = getColSpanClass(widget.layout);

                return (
                    <div
                        key={index}
                        className={`text-secondary ${colSpanClass || ""}`}
                    >
                        <WidgetComponent
                            {...interpolatedProps}
                            config={config}
                            getPersistedState={getPersistedState}
                            onPersistState={onPersistState}
                        />
                    </div>
                );
            })}
        </div>
    );
}

"use client";

import { useCallback, type ComponentProps, type ReactNode } from "react";
import type { DashboardFilters } from "../types/dashboard.types";
import { RecentItemsWidget } from "./widgets/RecentItemsWidget";
import { StatsWidget } from "./widgets/StatsWidget";
import { UpcomingItemsWidget } from "./widgets/UpcomingItemsWidget";
import { interpolateLinkPattern } from "./widgets/widgetLinks";
import { useUserPreferences } from "../hooks/useUserPreferences";
import {
    getBoxState,
    buildBoxPatch,
    readProperty,
    type BoxPatch,
} from "@moix197/helpers";

/** Values a widget prop can reference as `{name}` (whole value) or inside a string. */
type WidgetContext = Readonly<Record<string, string | undefined>>;

/** Widget layout from the home config. */
type WidgetLayout = { className?: string };

/**
 * `{name}` (the whole value) reads `context[name]`; other `{name}`s inside
 * the string are replaced (unset -> ""). Numbers and other scalars pass
 * through; arrays and objects are interpolated recursively.
 */
function interpolateValue(value: unknown, context: WidgetContext): unknown {
    if (typeof value === "string") return interpolateText(value, context);
    if (typeof value === "object" && value !== null) {
        if (Array.isArray(value)) {
            return value.map((item: unknown) => interpolateValue(item, context));
        }
        return interpolateRecord(value, context);
    }
    return value;
}

/** A string prop interpolated (see `interpolateValue`); a whole `{name}` may be unset. */
function interpolateText(value: string, context: WidgetContext): string | undefined {
    if (value.startsWith("{") && value.endsWith("}")) {
        const varName = value.slice(1, -1); // Remove { and }
        return context[varName];
    }
    // Replace {placeholder} in strings like URLs
    return value.replace(/\{(\w+)\}/g, (_: string, key: string) => context[key] || "");
}

function interpolateRecord(value: object, context: WidgetContext): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    Object.keys(value).forEach((key) => {
        result[key] = interpolateValue(readProperty(value, key), context);
    });
    return result;
}

/** An optional string prop interpolated. */
function interpolateOptional(
    value: string | undefined,
    context: WidgetContext,
): string | undefined {
    return value === undefined ? undefined : interpolateText(value, context);
}

/** A link pattern interpolated; its per-row `{_id}` is left for the widget. */
function interpolateOptionalLink(
    value: string | undefined,
    context: WidgetContext,
): string | undefined {
    return value === undefined ? undefined : interpolateLinkPattern(value, context);
}

/**
 * A required text prop interpolated. Only a whole `{name}` naming an unset
 * context value yields nothing (no home config does that); the widgets need
 * the text, so that misconfiguration throws here.
 */
function requireWidgetText(value: string, context: WidgetContext, prop: string): string {
    const text = interpolateText(value, context);
    if (text === undefined) {
        throw new TypeError(`Dashboard widget "${prop}" interpolated to undefined ("${value}")`);
    }
    return text;
}

type WidgetInputProps = DashboardWidgetDef["props"];
type DisplayFieldDef = NonNullable<WidgetInputProps["displayFields"]>[number];

/**
 * `displayFields` interpolated. The recent / upcoming widgets map over it,
 * so a missing list throws as that `.map` did.
 */
function requireDisplayFields(
    fields: WidgetInputProps["displayFields"],
    context: WidgetContext,
): { key: string; label: string; type?: string }[] {
    if (fields === undefined) {
        throw new TypeError("Cannot read properties of undefined (reading 'map')");
    }
    return fields.map((field: DisplayFieldDef) => ({
        ...field,
        key: requireWidgetText(field.key, context, "displayFields.key"),
        label: requireWidgetText(field.label, context, "displayFields.label"),
        type: interpolateOptional(field.type, context),
    }));
}

/** `filters` interpolated (whole-value placeholders such as `"{userTenantId}"` are common here). */
function interpolateFilters(
    filters: WidgetInputProps["filters"],
    context: WidgetContext,
): DashboardFilters | undefined {
    return filters === undefined ? undefined : interpolateRecord(filters, context);
}

/** A widget entry of the home config (`dashboardWidgets[role]`). */
export interface DashboardWidgetDef {
    type: "recent" | "stats" | "upcoming";
    props: {
        title: string;
        category: string;
        statType?: "count" | "sum" | "average";
        field?: string;
        icon?: string;
        limit?: number;
        dateField?: string;
        displayFields?: ReadonlyArray<{ key: string; label: string; type?: string }>;
        linkPattern?: string;
        filters?: Readonly<Record<string, unknown>>;
    };
    layout?: WidgetLayout;
}

interface DashboardWidgetsProps {
    widgets: readonly DashboardWidgetDef[];
    userTenantId?: string;
    tenantSlug: string;
    /** Category configs (locale-resolved), forwarded to the recent widget's quick menu. */
    config?: ComponentProps<typeof RecentItemsWidget>["config"];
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

    const context: WidgetContext = { userTenantId, tenantSlug };

    /**
     * The widget for `widget.type` with its props interpolated. Each widget
     * reads only its own props; `statType` and `limit` are typed literals /
     * numbers, which interpolation leaves as they are.
     */
    const renderWidget = (widget: DashboardWidgetDef): ReactNode => {
        const { props } = widget;
        // Read per known type, so an unknown type stays a no-op.
        const shared = () => ({
            title: requireWidgetText(props.title, context, "title"),
            category: requireWidgetText(props.category, context, "category"),
            filters: interpolateFilters(props.filters, context),
            getPersistedState,
            onPersistState,
        });
        switch (widget.type) {
            case "recent":
                return (
                    <RecentItemsWidget
                        {...shared()}
                        limit={props.limit}
                        displayFields={requireDisplayFields(props.displayFields, context)}
                        linkPattern={interpolateOptionalLink(props.linkPattern, context)}
                        config={config}
                    />
                );
            case "stats":
                return (
                    <StatsWidget
                        {...shared()}
                        statType={props.statType}
                        field={interpolateOptional(props.field, context)}
                        icon={interpolateOptional(props.icon, context)}
                    />
                );
            case "upcoming":
                return (
                    <UpcomingItemsWidget
                        {...shared()}
                        dateField={interpolateOptional(props.dateField, context)}
                        limit={props.limit}
                        displayFields={requireDisplayFields(props.displayFields, context)}
                        linkPattern={interpolateOptionalLink(props.linkPattern, context)}
                    />
                );
            default: {
                // An unknown type (untyped config) renders nothing, as before.
                const unknownType: never = widget.type;
                void unknownType;
                return null;
            }
        }
    };

    // Get className directly from layout config
    // Tailwind can detect classes in config files, so pass full class strings
    const getColSpanClass = (layout?: WidgetLayout): string => {
        return layout?.className || "";
    };

    return (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {widgets.map((widget, index) => {
                const widgetNode = renderWidget(widget);
                if (!widgetNode) return null;

                // Get col-span classes for responsive layout
                const colSpanClass = getColSpanClass(widget.layout);

                return (
                    <div
                        key={index}
                        className={`text-secondary ${colSpanClass || ""}`}
                    >
                        {widgetNode}
                    </div>
                );
            })}
        </div>
    );
}

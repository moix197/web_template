import { readProperty } from "@moix197/helpers/src/propertyAccess";
import type { DashboardFilters } from "../../types/dashboard.types";

// `{name}` placeholders of the home config's widgets. Free of React, so the
// server can resolve the same widget filters when it preloads the home page.

/** Values a widget prop can reference as `{name}` (whole value) or inside a string. */
export type WidgetContext = Readonly<Record<string, string | undefined>>;

/**
 * `{name}` (the whole value) reads `context[name]`; other `{name}`s inside
 * the string are replaced (unset -> ""). Numbers and other scalars pass
 * through; arrays and objects are interpolated recursively.
 */
export function interpolateValue(value: unknown, context: WidgetContext): unknown {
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
export function interpolateText(value: string, context: WidgetContext): string | undefined {
    if (value.startsWith("{") && value.endsWith("}")) {
        const varName = value.slice(1, -1); // Remove { and }
        return context[varName];
    }
    // Replace {placeholder} in strings like URLs
    return value.replace(/\{(\w+)\}/g, (_: string, key: string) => context[key] || "");
}

export function interpolateRecord(value: object, context: WidgetContext): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    Object.keys(value).forEach((key) => {
        result[key] = interpolateValue(readProperty(value, key), context);
    });
    return result;
}

/** `filters` interpolated (whole-value placeholders such as `"{userTenantId}"` are common here). */
export function interpolateFilters(
    filters: Readonly<Record<string, unknown>> | undefined,
    context: WidgetContext,
): DashboardFilters | undefined {
    return filters === undefined ? undefined : interpolateRecord(filters, context);
}

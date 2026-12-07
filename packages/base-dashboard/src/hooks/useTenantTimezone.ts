"use client";

import { useContext } from "react";
import { DashboardDataContext } from "../providers/DashboardDataContextProvider";
import { readProperty, resolveTenantTimezone } from "@moix197/helpers";

/**
 * Returns the active tenant's IANA timezone, falling back to "UTC" when the
 * tenant record is missing or carries no valid timezone.
 */
export function useTenantTimezone(): string {
    const ctx = useContext(DashboardDataContext);
    // Only `timezone` is read; a non-string value resolves to "UTC" either way.
    const timezone = readProperty(ctx?.activeTenant, "timezone");
    return resolveTenantTimezone(
        typeof timezone === "string" ? { timezone } : null,
    );
}

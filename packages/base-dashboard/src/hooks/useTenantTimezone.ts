"use client";

import { useContext } from "react";
import { DashboardDataContext } from "../providers/DashboardDataContextProvider";
import { resolveTenantTimezone } from "@moix197/helpers";

/**
 * Returns the active tenant's IANA timezone, falling back to "UTC" when the
 * tenant record is missing or carries no valid timezone.
 */
export function useTenantTimezone(): string {
    const ctx = useContext(DashboardDataContext);
    return resolveTenantTimezone(ctx?.activeTenant);
}

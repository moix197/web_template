"use client";

import { useMemo } from "react";
import { useCategoryList } from "./useCategoryList";
import type { DashboardFilters, DashboardItem } from "../types/dashboard.types";

/** `refreshFailed`: the rows were loaded earlier, and reading them again failed. */
export type WidgetState =
    | { status: "loading" }
    | { status: "loaded"; data: DashboardItem[]; refreshFailed: boolean }
    | { status: "empty"; refreshFailed: boolean }
    | { status: "error" };

/** A category list as a dashboard widget shows it. */
export function useWidgetData(
    category: string,
    filters?: DashboardFilters,
): WidgetState {
    const { rows, failed } = useCategoryList(category, filters);

    return useMemo(() => {
        if (rows === null) return { status: failed ? "error" : "loading" };
        return rows.length === 0
            ? { status: "empty", refreshFailed: failed }
            : { status: "loaded", data: rows, refreshFailed: failed };
    }, [rows, failed]);
}

"use client";

import { useState, useCallback } from "react";
import { useDashboardData } from "./useDashboardData";

export type WidgetState =
    | { status: "loading" }
    | { status: "loaded"; data: any[] }
    | { status: "empty" }
    | { status: "error"; error: string };

export function useWidgetData(
    category: string,
    filters?: Record<string, any>,
): WidgetState {
    const [state, setState] = useState<WidgetState>({ status: "loading" });

    const handleData = useCallback((data: any) => {
        if (data === null || data === undefined) {
            // Only show loading if we don't already have data
            // Prevents flickering on websocket reconnections
            setState((prev) =>
                prev.status === "loaded" || prev.status === "empty"
                    ? prev
                    : { status: "loading" },
            );
            return;
        }
        const items = Array.isArray(data) ? data : [data];
        setState(
            items.length === 0
                ? { status: "empty" }
                : { status: "loaded", data: items },
        );
    }, []);

    useDashboardData(category, handleData, false, null, filters ?? null);

    return state;
}

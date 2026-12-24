import { useCallback, useRef } from "react";
import type { DashboardItem } from "../types/dashboard.types";

/**
 * A read that failed answers `undefined`, which is not an empty list: the rows
 * last read for the same parent record stay.
 */
export function useLastRows() {
    const last = useRef<Partial<Record<string, DashboardItem[]>>>({});
    return useCallback((category: string, parentId: string, rows: DashboardItem[] | undefined): DashboardItem[] => {
        const key = `${category}:${parentId}`;
        if (rows) last.current[key] = rows;
        return rows ?? last.current[key] ?? [];
    }, []);
}

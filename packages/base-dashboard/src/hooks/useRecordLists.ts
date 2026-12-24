import { useCallback, useRef } from "react";
import { readProperty } from "@moix197/helpers";
import type { DataRecord } from "@moix197/helpers";
import { spreadIterable } from "../utils/listOps";

type Rows = unknown[];

/**
 * A list kept inside a record is saved as a whole. The form somebody types in may
 * still hold the list from before the last save, so a change starts from the rows
 * saved last, unless the page has loaded newer ones since.
 */
export function useRecordLists() {
    const lists = useRef({ loads: 0, loadedAt: new WeakMap<object, number>(), saved: new Map<string, { at: number; rows: Rows }>() });

    const loadedAt = useCallback((list: unknown): number => {
        if (typeof list !== "object" || list === null) return 0;
        const state = lists.current;
        const known = state.loadedAt.get(list);
        if (known !== undefined) return known;
        state.loads += 1;
        state.loadedAt.set(list, state.loads);
        return state.loads;
    }, []);

    /** Call it with every record the page loads. */
    const noteLoaded = useCallback((record: DataRecord | null) => {
        Object.values(record ?? {}).forEach(loadedAt);
    }, [loadedAt]);

    const getRows = useCallback((recordId: unknown, record: unknown, name: string): Rows => {
        const list = readProperty(record, name);
        const age = loadedAt(list);
        const saved = lists.current.saved.get(`${String(recordId)}:${name}`);
        return [...(saved && age <= saved.at ? saved.rows : spreadIterable(list || []))];
    }, [loadedAt]);

    const noteSaved = useCallback((recordId: unknown, name: string, rows: Rows) => {
        lists.current.saved.set(`${String(recordId)}:${name}`, { at: lists.current.loads, rows });
    }, []);

    return { noteLoaded, getRows, noteSaved };
}

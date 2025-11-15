import { Types } from "mongoose";

export interface DateEntry {
    _id?: Types.ObjectId;
    kind: string;
    label?: string;
    utc: Date;
    tz?: string;
    meta?: Record<string, any>;
}

/**
 * Get a date entry by kind from the dates array
 * @param dates - Array of date entries
 * @param kind - The kind of date to find (e.g., "lead", "booked", "event")
 * @returns The date entry or null if not found
 */
export function getDateByKind(
    dates: DateEntry[] | undefined,
    kind: string
): DateEntry | null {
    if (!dates || !Array.isArray(dates)) return null;
    return dates.find((d) => d.kind === kind) || null;
}

/**
 * Set or update a date entry by kind
 * @param dates - Array of date entries
 * @param kind - The kind of date to set
 * @param utc - The date value
 * @param label - Optional human-readable label
 * @param tz - Optional timezone (IANA format)
 * @param meta - Optional metadata
 * @returns Updated dates array
 */
export function setDateByKind(
    dates: DateEntry[] | undefined,
    kind: string,
    utc: Date,
    label?: string,
    tz?: string,
    meta?: Record<string, any>
): DateEntry[] {
    const dateArray = dates || [];
    const existingIndex = dateArray.findIndex((d) => d.kind === kind);

    const newEntry: DateEntry = {
        kind,
        utc,
        ...(label && { label }),
        ...(tz && { tz }),
        ...(meta && { meta }),
    };

    if (existingIndex >= 0) {
        // Update existing
        dateArray[existingIndex] = {
            ...dateArray[existingIndex],
            ...newEntry,
        };
    } else {
        // Add new
        dateArray.push(newEntry);
    }

    return dateArray;
}

/**
 * Remove a date entry by kind
 * @param dates - Array of date entries
 * @param kind - The kind of date to remove
 * @returns Updated dates array
 */
export function removeDateByKind(
    dates: DateEntry[] | undefined,
    kind: string
): DateEntry[] {
    if (!dates || !Array.isArray(dates)) return [];
    return dates.filter((d) => d.kind !== kind);
}

/**
 * Get the most recent date from the dates array
 * @param dates - Array of date entries
 * @returns The most recent date entry or null
 */
export function getLatestDate(
    dates: DateEntry[] | undefined
): DateEntry | null {
    if (!dates || !Array.isArray(dates) || dates.length === 0) return null;

    return dates.reduce((latest, current) => {
        const latestTime = new Date(latest.utc).getTime();
        const currentTime = new Date(current.utc).getTime();
        return currentTime > latestTime ? current : latest;
    });
}

/**
 * Get the earliest date from the dates array
 * @param dates - Array of date entries
 * @returns The earliest date entry or null
 */
export function getEarliestDate(
    dates: DateEntry[] | undefined
): DateEntry | null {
    if (!dates || !Array.isArray(dates) || dates.length === 0) return null;

    return dates.reduce((earliest, current) => {
        const earliestTime = new Date(earliest.utc).getTime();
        const currentTime = new Date(current.utc).getTime();
        return currentTime < earliestTime ? current : earliest;
    });
}

/**
 * Filter dates by kind pattern (regex)
 * @param dates - Array of date entries
 * @param pattern - Regular expression to match kind field
 * @returns Filtered array of date entries
 */
export function getDatesByPattern(
    dates: DateEntry[] | undefined,
    pattern: RegExp
): DateEntry[] {
    if (!dates || !Array.isArray(dates)) return [];
    return dates.filter((d) => pattern.test(d.kind));
}

/**
 * Sort dates array by utc timestamp
 * @param dates - Array of date entries
 * @param order - Sort order: "asc" or "desc"
 * @returns Sorted array (does not mutate original)
 */
export function sortDatesByTime(
    dates: DateEntry[] | undefined,
    order: "asc" | "desc" = "asc"
): DateEntry[] {
    if (!dates || !Array.isArray(dates)) return [];

    const sorted = [...dates].sort((a, b) => {
        const timeA = new Date(a.utc).getTime();
        const timeB = new Date(b.utc).getTime();
        return order === "asc" ? timeA - timeB : timeB - timeA;
    });

    return sorted;
}

/**
 * Get date value (utc) by kind as a Date object
 * @param dates - Array of date entries
 * @param kind - The kind of date to find
 * @returns Date object or null
 */
export function getDateValueByKind(
    dates: DateEntry[] | undefined,
    kind: string
): Date | null {
    const entry = getDateByKind(dates, kind);
    return entry ? new Date(entry.utc) : null;
}

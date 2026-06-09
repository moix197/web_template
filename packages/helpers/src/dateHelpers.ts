import type { Types } from "mongoose";
import { isValidIanaTimezone } from "./timezones";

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

/**
 * Calculate number of days between two dates
 * @param start - Start date
 * @param end - End date
 * @returns Number of days (integer, rounded up)
 */
export function calculateDaysBetween(start: Date, end: Date): number {
    const MS_PER_DAY = 1000 * 60 * 60 * 24;
    const diffMs = end.getTime() - start.getTime();
    return Math.ceil(diffMs / MS_PER_DAY);
}

export interface DateNotificationResult {
    /** Whether a notification should be sent */
    shouldNotify: boolean;
    /** The interval that triggered the notification (e.g., 7, 3, 1) */
    interval: number | null;
    /** Days remaining until target date */
    daysRemaining: number;
    /** Days remaining is exact match (not in buffer window) */
    isExactMatch: boolean;
}

/**
 * Check if a date-based notification should be sent
 *
 * Generic helper for sending notifications at intervals before a target date.
 * Useful for trial expiry, project deadlines, task due dates, invoice reminders, etc.
 *
 * @param targetDate - The date to check against (e.g., trial end date, project deadline)
 * @param intervals - Array of days before target to send notifications (e.g., [7, 3, 1])
 * @param sentNotifications - Array of intervals that have already been notified
 * @param bufferDays - Buffer for matching (default 1 day, accounts for job intervals)
 * @returns Object with shouldNotify flag, interval, and daysRemaining
 *
 * @example
 * // Trial expiry warnings at 7, 3, 1 days
 * const { shouldNotify, interval } = checkDateNotification(
 *     trialEndDate,
 *     [7, 3, 1],
 *     subscription.meta.trial.warningsSent
 * );
 * if (shouldNotify) {
 *     await sendWarningEmail(interval);
 *     await trackNotification(interval);
 * }
 *
 * @example
 * // Project deadline reminders
 * const { shouldNotify, interval, daysRemaining } = checkDateNotification(
 *     project.dueDate,
 *     [7, 3, 1],
 *     project.remindersSent
 * );
 * if (shouldNotify) {
 *     await sendProjectReminder(interval, daysRemaining);
 * }
 *
 * @example
 * // Invoice payment reminders with custom buffer
 * const { shouldNotify, interval } = checkDateNotification(
 *     invoice.dueDate,
 *     [14, 7, 3, 1],  // More intervals for invoices
 *     invoice.remindersSent,
 *     2  // 2-day buffer for daily-running jobs
 * );
 */
export function checkDateNotification(
    targetDate: Date,
    intervals: number[],
    sentNotifications: number[] = [],
    bufferDays: number = 1
): DateNotificationResult {
    const now = new Date();
    const daysRemaining = calculateDaysBetween(now, targetDate);

    // Check each interval
    for (const interval of intervals) {
        // Check if within window (±buffer)
        const inWindow =
            daysRemaining >= interval - bufferDays &&
            daysRemaining <= interval + bufferDays;

        // Check if not already sent
        const notSent = !sentNotifications.includes(interval);

        if (inWindow && notSent) {
            return {
                shouldNotify: true,
                interval,
                daysRemaining,
                isExactMatch: daysRemaining === interval,
            };
        }
    }

    return {
        shouldNotify: false,
        interval: null,
        daysRemaining,
        isExactMatch: false,
    };
}

/**
 * Resolves the IANA timezone for a tenant. Isomorphic — safe to use in both
 * server and client contexts. Returns 'UTC' for absent or invalid values.
 * @param tenant - The tenant record (or partial) holding an optional `timezone`
 * @returns The stored IANA timezone string, or "UTC" when absent/invalid
 */
export function resolveTenantTimezone(
    tenant: { timezone?: string } | null | undefined
): string {
    const tz = tenant?.timezone;
    if (typeof tz !== "string" || tz === "") return "UTC";
    return isValidIanaTimezone(tz) ? tz : "UTC";
}

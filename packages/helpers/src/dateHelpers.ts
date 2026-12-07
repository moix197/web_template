import type { Types } from "mongoose";
import { isValidIanaTimezone } from "./timezones";

export interface DateEntry {
    _id?: Types.ObjectId;
    kind: string;
    label?: string;
    utc: Date;
    tz?: string;
    meta?: Record<string, unknown>;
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
    meta?: Record<string, unknown>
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

/**
 * Reads back the wall-clock hour/minute that `instant` displays in `tz`.
 * Returns the values as a count of minutes-from-midnight plus the calendar
 * day fields, enabling exact offset math without parsing localized strings.
 */
function getTzParts(
    instant: Date,
    tz: string
): { year: number; month: number; day: number; hour: number; minute: number } {
    const fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
    });
    const parts = fmt.formatToParts(instant);
    const get = (type: string): number =>
        Number(parts.find((p) => p.type === type)?.value ?? "0");
    // Intl can emit "24" for midnight in hour12:false — normalize to 0.
    let hour = get("hour");
    if (hour === 24) hour = 0;
    return {
        year: get("year"),
        month: get("month"),
        day: get("day"),
        hour,
        minute: get("minute"),
    };
}

/**
 * Converts a "naively local" wall-clock Date into the UTC instant at which that
 * wall-clock time occurs in `tz`.
 *
 * `wallClock`'s UTC field values (`getUTCFullYear` … `getUTCMinutes`) are
 * interpreted as the user's intended wall-clock time in `tz`. The returned Date
 * is the absolute UTC instant for that wall-clock moment.
 *
 * Two-pass, DST-safe: a first-approximation offset is derived by formatting
 * `wallClock` in `tz`, then a correction pass re-formats the shifted candidate
 * and adjusts for any residual drift introduced by a DST transition between the
 * two instants.
 *
 * DST edge cases:
 * - **Spring-forward** (clocks skip): a wall time inside the skipped hour does
 *   not exist; the result lands on the post-gap instant (e.g. 02:30 on
 *   2024-03-10 in America/New_York → 2024-03-10T07:30:00Z, i.e. 03:30 EST).
 * - **Fall-back** (clocks repeat): an ambiguous wall time in the repeated hour
 *   ALWAYS resolves to the FIRST occurrence (pre-transition). Callers cannot
 *   distinguish the second occurrence (e.g. 01:30 on 2024-11-03 in
 *   America/New_York → 2024-11-03T05:30:00Z, EDT/UTC-4, never 06:30Z).
 *
 * Returns `wallClock` unchanged when `tz` is "UTC" or not a valid IANA zone.
 *
 * @param wallClock - Date whose UTC fields hold the intended wall-clock time
 * @param tz - IANA timezone the wall-clock time is expressed in
 * @returns UTC instant for that wall-clock time in `tz`
 */
export function zonedWallClockToUtc(wallClock: Date, tz: string): Date {
    if (tz === "UTC" || !isValidIanaTimezone(tz)) return wallClock;

    // Target wall-clock, taken from wallClock's UTC fields.
    const targetUtcMs = wallClock.getTime();

    // Pass 1: treat wallClock's instant as if it were already UTC, read what
    // that instant displays in tz, and derive the offset from the difference.
    const offsetMs = (candidate: Date): number => {
        const p = getTzParts(candidate, tz);
        const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
        // Compare only to whole-minute resolution (we ignore sub-minute fields).
        const candidateWall = Math.floor(candidate.getTime() / 60000) * 60000;
        return asUtc - candidateWall;
    };

    // Whole-minute resolution of the target wall-clock (sub-minute ignored).
    const targetWallMin = Math.floor(targetUtcMs / 60000) * 60000;

    // True when `candidate` displays exactly the target wall-clock in tz.
    const roundTrips = (candidate: Date): boolean => {
        const p = getTzParts(candidate, tz);
        const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
        return asUtc === targetWallMin;
    };

    const firstOffset = offsetMs(wallClock);
    let candidate = new Date(targetUtcMs - firstOffset);

    // Pass 2: the offset at `candidate` may differ from the offset at
    // `wallClock` if a DST boundary sits between them. Recompute and correct.
    const secondOffset = offsetMs(candidate);
    if (secondOffset !== firstOffset) {
        candidate = new Date(targetUtcMs - secondOffset);
    }

    // Round-trip verification. For a fall-back ambiguous time, `candidate`
    // already lands on the FIRST (pre-transition) occurrence — keep it.
    // For a spring-forward SKIPPED time, no instant displays the target
    // wall-clock; the corrected candidate sits on the pre-gap (EST) instant,
    // which is the wall-clock minus the post-gap offset. Re-apply the other
    // offset so the result lands on the post-gap instant (the plan contract).
    if (!roundTrips(candidate)) {
        const corrected = new Date(targetUtcMs - firstOffset);
        if (roundTrips(corrected)) {
            candidate = corrected;
        } else if (secondOffset !== firstOffset) {
            // Genuine spring-forward gap: neither offset round-trips. Choose
            // the post-gap instant (the larger UTC value of the two).
            const optA = new Date(targetUtcMs - firstOffset);
            const optB = new Date(targetUtcMs - secondOffset);
            candidate = optA.getTime() > optB.getTime() ? optA : optB;
        }
    }

    return candidate;
}

/**
 * Formats a UTC `Date` for display in `tz` using native `Intl.DateTimeFormat`.
 *
 * - When the value is exactly midnight UTC it is treated as an UNANCHORED pure
 *   calendar date (e.g. `shoot_sessions.date`, stored as `…T00:00:00.000Z`).
 *   It renders date-only in UTC so the stored calendar date displays
 *   identically for every viewer, with no timezone shift and no time.
 * - Otherwise, when the time-of-day in `tz` is exactly midnight (hours and
 *   minutes both 0 — an ANCHORED date-only entry stored at tenant-tz midnight)
 *   the output is date-only (`month: "short", day: "numeric", year: "numeric"`).
 * - Otherwise the output includes the time
 *   (`hour: "2-digit", minute: "2-digit"`).
 *
 * Returns `""` for an Invalid Date. Falls back to `utc.toLocaleDateString()`
 * when `tz` is invalid or `Intl` throws. Native `Intl` only — no timezone
 * library.
 *
 * @param utc - The UTC Date to render
 * @param tz - IANA timezone to render in
 * @param locale - BCP-47 locale for formatting (e.g. "en", "es")
 * @returns Localized date or datetime string
 */
export function formatInTenantTimezone(
    utc: Date,
    tz: string,
    locale: string
): string {
    if (isNaN(utc.getTime())) return "";
    if (!isValidIanaTimezone(tz)) return utc.toLocaleDateString();

    // Unanchored pure calendar date: stored as exactly midnight UTC. Render the
    // stored calendar day in UTC so it never shifts across viewers' timezones.
    const isUtcMidnight =
        utc.getUTCHours() === 0 &&
        utc.getUTCMinutes() === 0 &&
        utc.getUTCSeconds() === 0 &&
        utc.getUTCMilliseconds() === 0;
    if (isUtcMidnight) {
        return new Intl.DateTimeFormat(locale, {
            timeZone: "UTC",
            month: "short",
            day: "numeric",
            year: "numeric",
        }).format(utc);
    }

    try {
        const { hour, minute } = getTzParts(utc, tz);
        const isMidnight = hour === 0 && minute === 0;

        const options: Intl.DateTimeFormatOptions = isMidnight
            ? { timeZone: tz, month: "short", day: "numeric", year: "numeric" }
            : {
                  timeZone: tz,
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
              };

        return new Intl.DateTimeFormat(locale, options).format(utc);
    } catch {
        return utc.toLocaleDateString();
    }
}

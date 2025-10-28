/**
 * Period calculation utilities for subscription billing
 * Provider-agnostic helpers that work with PayPal, Stripe, MercadoPago, etc.
 */

/**
 * Calculate billing period end date based on interval
 * @param interval - day, week, month, year
 * @param intervalCount - number of intervals (e.g., 2 for bi-monthly)
 * @param startDate - start date (defaults to now)
 * @returns End date of the billing period
 */
export function calculatePeriodEnd(
    interval: string,
    intervalCount: number = 1,
    startDate?: Date
): Date {
    const start = startDate || new Date();
    const end = new Date(start);

    switch (interval) {
        case "day":
            end.setDate(start.getDate() + intervalCount);
            break;
        case "week":
            end.setDate(start.getDate() + 7 * intervalCount);
            break;
        case "month":
            end.setMonth(start.getMonth() + intervalCount);
            break;
        case "year":
            end.setFullYear(start.getFullYear() + intervalCount);
            break;
        default:
            // Default to 1 month if interval not recognized
            end.setMonth(start.getMonth() + 1);
    }

    return end;
}

/**
 * Calculate number of days between two dates
 * @param start - Start date
 * @param end - End date
 * @returns Number of days (integer)
 */
export function calculateDaysBetween(start: Date, end: Date): number {
    const MS_PER_DAY = 1000 * 60 * 60 * 24;
    const diffMs = end.getTime() - start.getTime();
    return Math.ceil(diffMs / MS_PER_DAY);
}

/**
 * Calculate total days in an interval
 * @param interval - day, week, month, year
 * @param intervalCount - number of intervals
 * @returns Approximate number of days in the interval
 */
export function calculateDaysInInterval(
    interval: string,
    intervalCount: number = 1
): number {
    switch (interval) {
        case "day":
            return intervalCount;
        case "week":
            return 7 * intervalCount;
        case "month":
            return 30 * intervalCount; // Approximate
        case "year":
            return 365 * intervalCount; // Approximate
        default:
            return 30; // Default to 1 month
    }
}

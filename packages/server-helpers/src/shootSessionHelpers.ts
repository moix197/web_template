/**
 * Pure helper functions for shoot session computations.
 * Extracted from Mongoose pre-validate hook for testability.
 */

interface StopInput {
    startAt?: Date | null;
    endAt?: Date | null;
    hours?: number | null;
}

interface ShootSessionAggregates {
    startAt: Date | undefined;
    endAt: Date | undefined;
    totalHours: number;
}

/**
 * Computes aggregate values from an array of stops.
 * - startAt: earliest stop.startAt
 * - endAt: latest stop.endAt
 * - totalHours: sum of all stop.hours
 */
export function computeShootSessionAggregates(
    stops: StopInput[],
): ShootSessionAggregates {
    if (!stops?.length) {
        return { startAt: undefined, endAt: undefined, totalHours: 0 };
    }

    const withStart = stops.filter(
        (s): s is StopInput & { startAt: Date } => s.startAt != null,
    );
    const withEnd = stops.filter(
        (s): s is StopInput & { endAt: Date } => s.endAt != null,
    );

    const startAt = withStart.length
        ? new Date(
              Math.min(...withStart.map((s) => new Date(s.startAt).getTime())),
          )
        : undefined;

    const endAt = withEnd.length
        ? new Date(
              Math.max(...withEnd.map((s) => new Date(s.endAt).getTime())),
          )
        : undefined;

    const totalHours = stops.reduce((sum, s) => sum + (s.hours || 0), 0);

    return { startAt, endAt, totalHours };
}

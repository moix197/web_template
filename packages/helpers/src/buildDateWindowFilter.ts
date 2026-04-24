/**
 * Build a MongoDB filter clause that selects records whose `dateField` falls
 * in an "upcoming" or "past" window relative to a caller-supplied `now`.
 *
 * Pure, synchronous, side-effect free. The caller owns `now` so callers /
 * tests stay deterministic; the function never reads the clock itself.
 *
 * @param dateField - Mongo field path to compare (e.g. `"eventDate"`).
 * @param mode - `"upcoming"` → `$gte: now`; `"past"` → `$lt: now`.
 * @param now - Reference instant for the window boundary.
 * @param excludeStatuses - Optional status values to exclude via `$nin`.
 *                          Empty or missing array → no status clause.
 * @returns A MongoDB filter object to `$and`-merge into a larger query.
 *
 * @throws If `dateField` is empty, `null`, or `undefined` — guards against
 *         accidentally injecting `{ undefined: ... }` into a Mongo query.
 * @throws If `dateField === "status"` — the returned clause also writes a
 *         `status` key when `excludeStatuses` is non-empty, so using
 *         `"status"` as the date field would silently clobber one clause
 *         with the other. Fail loudly instead.
 *
 * @remarks
 * Records where `dateField` is `null` or missing are excluded from
 * `"upcoming"` results: MongoDB's `$gte` / `$lt` do not match `null` or
 * missing values. This is the intended behavior — such records are neither
 * upcoming nor past.
 *
 * **Merge semantics for callers.** Merge the returned clause into a parent
 * filter via `$and` concatenation, not `Object.assign` / key-spread. A user
 * may already have a filter on the same `dateField` (e.g. a date-range
 * token handled by `parseFiltersAndSort`'s `_fieldTypes: "date"` branch),
 * and a key-level merge would silently replace one clause with the other.
 * Safe merge:
 *
 * ```ts
 * parentFilter.$and = [...(parentFilter.$and ?? []), clause];
 * ```
 *
 * @example
 * buildDateWindowFilter("eventDate", "upcoming", new Date("2026-04-24"));
 * // → { eventDate: { $gte: Date("2026-04-24") } }
 *
 * @example
 * buildDateWindowFilter("eventDate", "past", now, ["cancelled", "completed"]);
 * // → { eventDate: { $lt: now }, status: { $nin: ["cancelled", "completed"] } }
 */
export function buildDateWindowFilter(
    dateField: string,
    mode: "upcoming" | "past",
    now: Date,
    excludeStatuses?: string[]
): Record<string, unknown> {
    if (!dateField || typeof dateField !== "string") {
        throw new Error(
            "buildDateWindowFilter: `dateField` must be a non-empty string"
        );
    }

    if (dateField === "status") {
        throw new Error(
            'buildDateWindowFilter: `dateField` cannot be "status" — would collide with the status-exclusion clause'
        );
    }

    const operator = mode === "upcoming" ? "$gte" : "$lt";
    const clause: Record<string, unknown> = {
        [dateField]: { [operator]: now },
    };

    if (excludeStatuses && excludeStatuses.length > 0) {
        clause.status = { $nin: excludeStatuses };
    }

    return clause;
}

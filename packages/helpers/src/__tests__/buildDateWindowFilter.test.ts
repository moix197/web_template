import { describe, it, expect } from "vitest";
import { buildDateWindowFilter } from "../buildDateWindowFilter";

describe("buildDateWindowFilter", () => {
    const now = new Date("2026-04-24T12:00:00.000Z");

    it("upcoming mode without statuses returns only a $gte date clause", () => {
        const clause = buildDateWindowFilter("eventDate", "upcoming", now);

        expect(clause).toEqual({
            eventDate: { $gte: now },
        });
        expect(clause).not.toHaveProperty("status");
    });

    it("past mode without statuses returns only a $lt date clause", () => {
        const clause = buildDateWindowFilter("eventDate", "past", now);

        expect(clause).toEqual({
            eventDate: { $lt: now },
        });
        expect(clause).not.toHaveProperty("status");
    });

    it("upcoming mode with statuses includes both date and $nin clauses", () => {
        const clause = buildDateWindowFilter(
            "eventDate",
            "upcoming",
            now,
            ["cancelled", "completed"]
        );

        expect(clause).toEqual({
            eventDate: { $gte: now },
            status: { $nin: ["cancelled", "completed"] },
        });
    });

    it("past mode with statuses includes both date and $nin clauses", () => {
        const clause = buildDateWindowFilter(
            "dueAt",
            "past",
            now,
            ["archived"]
        );

        expect(clause).toEqual({
            dueAt: { $lt: now },
            status: { $nin: ["archived"] },
        });
    });

    it("throws when dateField is an empty string", () => {
        expect(() =>
            buildDateWindowFilter("", "upcoming", now)
        ).toThrow(/non-empty string/);
    });

    it("throws when dateField is undefined", () => {
        expect(() =>
            buildDateWindowFilter(undefined as unknown as string, "upcoming", now)
        ).toThrow(/non-empty string/);
    });

    it("throws when dateField is null", () => {
        expect(() =>
            buildDateWindowFilter(null as unknown as string, "upcoming", now)
        ).toThrow(/non-empty string/);
    });

    it('throws when dateField is "status" (would collide with status-exclusion clause)', () => {
        expect(() =>
            buildDateWindowFilter("status", "upcoming", now)
        ).toThrow(/cannot be "status"/);

        expect(() =>
            buildDateWindowFilter("status", "past", now, ["cancelled"])
        ).toThrow(/cannot be "status"/);
    });

    it("uses the exact `now` object passed in (no internal clock read)", () => {
        const fixed = new Date("2000-01-01T00:00:00.000Z");
        const clause = buildDateWindowFilter(
            "eventDate",
            "upcoming",
            fixed
        ) as { eventDate: { $gte: Date } };

        expect(clause.eventDate.$gte).toBe(fixed);
    });

    it("treats an empty excludeStatuses array the same as absent (no $nin clause)", () => {
        const clause = buildDateWindowFilter(
            "eventDate",
            "upcoming",
            now,
            []
        );

        expect(clause).toEqual({
            eventDate: { $gte: now },
        });
        expect(clause).not.toHaveProperty("status");
    });

    it("honors the configured dateField name (uses it as the Mongo key)", () => {
        const clause = buildDateWindowFilter("dueAt", "upcoming", now);

        expect(clause).toHaveProperty("dueAt");
        expect(clause).not.toHaveProperty("eventDate");
    });
});

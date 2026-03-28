import { describe, it, expect } from "vitest";
import {
    calculatePeriodEnd,
    calculateDaysBetween,
    calculateDaysInInterval,
} from "../helpers/periods";

describe("calculatePeriodEnd", () => {
    it("returns Feb 15 for monthly from Jan 15", () => {
        const start = new Date(2025, 0, 15); // Jan 15
        const result = calculatePeriodEnd("month", 1, start);
        expect(result.getFullYear()).toBe(2025);
        expect(result.getMonth()).toBe(1); // Feb
        expect(result.getDate()).toBe(15);
    });

    it("handles month-end overflow (Jan 31 + 1 month)", () => {
        const start = new Date(2025, 0, 31); // Jan 31
        const result = calculatePeriodEnd("month", 1, start);
        // JS Date: Jan 31 + 1 month = Mar 3 (Feb has 28 days in 2025)
        // The exact behavior depends on JS Date.setMonth overflow
        expect(result.getTime()).toBeGreaterThan(start.getTime());
    });

    it("returns Mar 15 for bi-monthly from Jan 15", () => {
        const start = new Date(2025, 0, 15); // Jan 15
        const result = calculatePeriodEnd("month", 2, start);
        expect(result.getMonth()).toBe(2); // Mar
        expect(result.getDate()).toBe(15);
    });

    it("returns Jan 8 for weekly from Jan 1", () => {
        const start = new Date(2025, 0, 1); // Jan 1
        const result = calculatePeriodEnd("week", 1, start);
        expect(result.getMonth()).toBe(0); // Jan
        expect(result.getDate()).toBe(8);
    });

    it("returns Jan 15 for bi-weekly from Jan 1", () => {
        const start = new Date(2025, 0, 1); // Jan 1
        const result = calculatePeriodEnd("week", 2, start);
        expect(result.getMonth()).toBe(0); // Jan
        expect(result.getDate()).toBe(15);
    });

    it("returns Jan 2 for daily from Jan 1", () => {
        const start = new Date(2025, 0, 1);
        const result = calculatePeriodEnd("day", 1, start);
        expect(result.getDate()).toBe(2);
    });

    it("returns Jan 6 for 5 days from Jan 1", () => {
        const start = new Date(2025, 0, 1);
        const result = calculatePeriodEnd("day", 5, start);
        expect(result.getDate()).toBe(6);
    });

    it("returns Jan 15 next year for yearly from Jan 15", () => {
        const start = new Date(2025, 0, 15);
        const result = calculatePeriodEnd("year", 1, start);
        expect(result.getFullYear()).toBe(2026);
        expect(result.getMonth()).toBe(0);
        expect(result.getDate()).toBe(15);
    });

    it("handles leap year (yearly from Feb 29 2024)", () => {
        const start = new Date(2024, 1, 29); // Feb 29, 2024 (leap year)
        const result = calculatePeriodEnd("year", 1, start);
        // 2025 is not a leap year, JS Date may roll to Mar 1
        expect(result.getFullYear()).toBe(2025);
        expect(result.getTime()).toBeGreaterThan(start.getTime());
    });

    it("defaults to 1 month for unknown interval", () => {
        const start = new Date(2025, 0, 15); // Jan 15
        const result = calculatePeriodEnd("biweekly", 1, start);
        expect(result.getMonth()).toBe(1); // Feb
        expect(result.getDate()).toBe(15);
    });

    it("uses current date when no startDate provided", () => {
        const before = new Date();
        const result = calculatePeriodEnd("month", 1);
        const after = new Date();
        // Result should be roughly 1 month from now
        expect(result.getTime()).toBeGreaterThan(before.getTime());
    });
});

describe("calculateDaysBetween", () => {
    it("returns 30 for Jan 1 to Jan 31", () => {
        const start = new Date(2025, 0, 1);
        const end = new Date(2025, 0, 31);
        expect(calculateDaysBetween(start, end)).toBe(30);
    });

    it("returns 0 for same day", () => {
        const date = new Date(2025, 0, 1);
        expect(calculateDaysBetween(date, date)).toBe(0);
    });

    it("returns 7 for cross-month (Jan 28 to Feb 4)", () => {
        const start = new Date(2025, 0, 28);
        const end = new Date(2025, 1, 4);
        expect(calculateDaysBetween(start, end)).toBe(7);
    });

    it("rounds up partial days with Math.ceil", () => {
        const start = new Date(2025, 0, 1, 0, 0, 0); // midnight
        const end = new Date(2025, 0, 2, 12, 0, 0); // noon next day = 1.5 days
        expect(calculateDaysBetween(start, end)).toBe(2);
    });

    it("returns negative value when end is before start", () => {
        const start = new Date(2025, 0, 10);
        const end = new Date(2025, 0, 5);
        expect(calculateDaysBetween(start, end)).toBeLessThan(0);
    });
});

describe("calculateDaysInInterval", () => {
    it("returns 1 for day interval", () => {
        expect(calculateDaysInInterval("day", 1)).toBe(1);
    });

    it("returns 7 for week interval", () => {
        expect(calculateDaysInInterval("week", 1)).toBe(7);
    });

    it("returns 30 for month interval", () => {
        expect(calculateDaysInInterval("month", 1)).toBe(30);
    });

    it("returns 365 for year interval", () => {
        expect(calculateDaysInInterval("year", 1)).toBe(365);
    });

    it("returns 60 for bi-monthly", () => {
        expect(calculateDaysInInterval("month", 2)).toBe(60);
    });

    it("returns 14 for bi-weekly", () => {
        expect(calculateDaysInInterval("week", 2)).toBe(14);
    });

    it("returns 30 for unknown interval", () => {
        expect(calculateDaysInInterval("unknown", 1)).toBe(30);
    });
});

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
    calculateProratedCharge,
    shouldProrate,
} from "../helpers/proration";

describe("calculateProratedCharge", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("returns full difference when at period start", () => {
        const periodStart = new Date(2025, 0, 1); // Jan 1
        const periodEnd = new Date(2025, 0, 31); // Jan 31
        vi.setSystemTime(periodStart);

        const result = calculateProratedCharge({
            oldPlanPrice: 10,
            newPlanPrice: 50,
            interval: "month",
            intervalCount: 1,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
        });

        expect(result.proratedAmount).toBe(40);
        expect(result.totalDays).toBe(30);
        expect(result.daysRemaining).toBe(30);
    });

    it("calculates mid-period upgrade ($10→$50, 25/30 days = $33.33)", () => {
        const periodStart = new Date(2025, 0, 1); // Jan 1
        const periodEnd = new Date(2025, 0, 31); // Jan 31
        vi.setSystemTime(new Date(2025, 0, 6)); // Jan 6 = 5 days in

        const result = calculateProratedCharge({
            oldPlanPrice: 10,
            newPlanPrice: 50,
            interval: "month",
            intervalCount: 1,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
        });

        expect(result.proratedAmount).toBe(33.33);
        expect(result.daysRemaining).toBe(25);
        expect(result.totalDays).toBe(30);
    });

    it("returns 0 when zero days remaining", () => {
        const periodStart = new Date(2025, 0, 1);
        const periodEnd = new Date(2025, 0, 31);
        vi.setSystemTime(periodEnd); // At period end

        const result = calculateProratedCharge({
            oldPlanPrice: 10,
            newPlanPrice: 50,
            interval: "month",
            intervalCount: 1,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
        });

        expect(result.proratedAmount).toBe(0);
        expect(result.daysRemaining).toBe(0);
    });

    it("clamps downgrade to 0 (Math.max prevents negatives)", () => {
        const periodStart = new Date(2025, 0, 1);
        const periodEnd = new Date(2025, 0, 31);
        vi.setSystemTime(new Date(2025, 0, 6)); // 5 days in

        const result = calculateProratedCharge({
            oldPlanPrice: 50,
            newPlanPrice: 10,
            interval: "month",
            intervalCount: 1,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
        });

        expect(result.proratedAmount).toBe(0);
    });

    it("returns 0 when same price", () => {
        const periodStart = new Date(2025, 0, 1);
        const periodEnd = new Date(2025, 0, 31);
        vi.setSystemTime(new Date(2025, 0, 15));

        const result = calculateProratedCharge({
            oldPlanPrice: 10,
            newPlanPrice: 10,
            interval: "month",
            intervalCount: 1,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
        });

        expect(result.proratedAmount).toBe(0);
        expect(result.dailyRate).toBe(0);
    });

    it("rounds proratedAmount to 2 decimal places", () => {
        const periodStart = new Date(2025, 0, 1);
        const periodEnd = new Date(2025, 0, 31);
        vi.setSystemTime(new Date(2025, 0, 6)); // 25 days remaining

        const result = calculateProratedCharge({
            oldPlanPrice: 10,
            newPlanPrice: 50,
            interval: "month",
            intervalCount: 1,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
        });

        const decimalPlaces = result.proratedAmount.toString().split(".")[1]?.length || 0;
        expect(decimalPlaces).toBeLessThanOrEqual(2);
    });

    it("rounds dailyRate to 4 decimal places", () => {
        const periodStart = new Date(2025, 0, 1);
        const periodEnd = new Date(2025, 0, 31);
        vi.setSystemTime(periodStart);

        const result = calculateProratedCharge({
            oldPlanPrice: 10,
            newPlanPrice: 50,
            interval: "month",
            intervalCount: 1,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
        });

        const decimalPlaces = result.dailyRate.toString().split(".")[1]?.length || 0;
        expect(decimalPlaces).toBeLessThanOrEqual(4);
    });

    it("returns all expected keys in result", () => {
        const periodStart = new Date(2025, 0, 1);
        const periodEnd = new Date(2025, 0, 31);
        vi.setSystemTime(periodStart);

        const result = calculateProratedCharge({
            oldPlanPrice: 10,
            newPlanPrice: 50,
            interval: "month",
            intervalCount: 1,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
        });

        expect(result).toHaveProperty("proratedAmount");
        expect(result).toHaveProperty("daysRemaining");
        expect(result).toHaveProperty("totalDays");
        expect(result).toHaveProperty("dailyRate");
    });
});

describe("shouldProrate", () => {
    it("returns true for upgrade (new > old)", () => {
        expect(shouldProrate({ price: 10 }, { price: 50 })).toBe(true);
    });

    it("returns false for downgrade (new < old)", () => {
        expect(shouldProrate({ price: 50 }, { price: 10 })).toBe(false);
    });

    it("returns false for same price", () => {
        expect(shouldProrate({ price: 10 }, { price: 10 })).toBe(false);
    });

    it("returns true for free to paid", () => {
        expect(shouldProrate({ price: 0 }, { price: 10 })).toBe(true);
    });

    it("returns false for paid to free", () => {
        expect(shouldProrate({ price: 10 }, { price: 0 })).toBe(false);
    });
});

/**
 * Pure unit tests for MP proration math (Phase 6).
 *
 * MercadoPago proration MUST produce the same output as PayPal proration because
 * BOTH call `calculateProratedCharge` from `helpers/proration.ts`. These tests
 * assert the helper's output against known values and verify boundary behaviour.
 *
 * Formula (from calculateProratedCharge):
 *   proratedAmount = (newPlanPrice - oldPlanPrice) × (daysRemaining / totalDays)
 *   daysRemaining  = Math.ceil((periodEnd - now) / MS_PER_DAY)
 *   totalDays      = Math.ceil((periodEnd - periodStart) / MS_PER_DAY)
 *
 * Known example (asserted in "Verification" section of Phase 6 plan):
 *   15 days remaining, oldPrice=100, newPrice=200, totalDays=30
 *   → proratedAmount = (200-100) × (15/30) = 50
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
    calculateProratedCharge,
} from "../helpers/proration";

describe("MP proration math — calculateProratedCharge", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    // -------------------------------------------------------------------------
    // Known example from the Phase 6 plan
    // -------------------------------------------------------------------------

    it("Phase 6 known example: 15 days remaining, old=100, new=200 → proratedAmount=50", () => {
        // Period: Jan 1 → Jan 31 (30 total days)
        // Now:    Jan 16 → 15 days remaining (Math.ceil((Jan31-Jan16)/86400000) = 15)
        const periodStart = new Date(2026, 0, 1);  // Jan 1
        const periodEnd   = new Date(2026, 0, 31); // Jan 31
        vi.setSystemTime(new Date(2026, 0, 16));   // Jan 16 → 15 days remain

        const result = calculateProratedCharge({
            oldPlanPrice: 100,
            newPlanPrice: 200,
            interval: "month",
            intervalCount: 1,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
        });

        // Exact formula: (200-100) × (15/30) = 50
        expect(result.proratedAmount).toBe(50);
        expect(result.daysRemaining).toBe(15);
        expect(result.totalDays).toBe(30);
    });

    // -------------------------------------------------------------------------
    // Boundary: same-day upgrade (daysRemaining = 0 → proratedAmount = 0)
    // -------------------------------------------------------------------------

    it("boundary: same-day upgrade — now equals periodEnd → daysRemaining=0, proratedAmount=0", () => {
        const periodStart = new Date(2026, 0, 1);
        const periodEnd   = new Date(2026, 0, 31);
        // Clock at period end → Math.ceil(0 / MS_PER_DAY) = 0
        vi.setSystemTime(periodEnd);

        const result = calculateProratedCharge({
            oldPlanPrice: 100,
            newPlanPrice: 500,
            interval: "month",
            intervalCount: 1,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
        });

        expect(result.daysRemaining).toBe(0);
        // Math.max(0, ...) clamps negative-or-zero products to 0
        expect(result.proratedAmount).toBe(0);
    });

    // -------------------------------------------------------------------------
    // Boundary: last day of period (1 day remaining)
    // -------------------------------------------------------------------------

    it("boundary: last day of period — 1 day remaining", () => {
        const periodStart = new Date(2026, 0, 1);  // Jan 1
        const periodEnd   = new Date(2026, 0, 31); // Jan 31
        // Jan 30 → Math.ceil((Jan31-Jan30)/86400000) = 1
        vi.setSystemTime(new Date(2026, 0, 30));   // Jan 30

        const result = calculateProratedCharge({
            oldPlanPrice: 100,
            newPlanPrice: 200,
            interval: "month",
            intervalCount: 1,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
        });

        expect(result.daysRemaining).toBe(1);
        // (200-100) × (1/30) = 3.33
        expect(result.proratedAmount).toBe(3.33);
        expect(result.totalDays).toBe(30);
    });

    // -------------------------------------------------------------------------
    // Standard mid-period upgrade (mirrors PayPal test case in proration.test.ts)
    // -------------------------------------------------------------------------

    it("mid-period upgrade: old=10, new=50, 25/30 days remaining → proratedAmount=33.33", () => {
        const periodStart = new Date(2026, 0, 1);  // Jan 1
        const periodEnd   = new Date(2026, 0, 31); // Jan 31
        vi.setSystemTime(new Date(2026, 0, 6));    // Jan 6 → 25 days remaining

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

    // -------------------------------------------------------------------------
    // Formula returns 0 for same prices (no charge)
    // -------------------------------------------------------------------------

    it("returns 0 proratedAmount when old and new prices are equal", () => {
        const periodStart = new Date(2026, 0, 1);
        const periodEnd   = new Date(2026, 0, 31);
        vi.setSystemTime(new Date(2026, 0, 16)); // 15 days remaining

        const result = calculateProratedCharge({
            oldPlanPrice: 150,
            newPlanPrice: 150,
            interval: "month",
            intervalCount: 1,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
        });

        expect(result.proratedAmount).toBe(0);
        expect(result.daysRemaining).toBe(15);
    });

    // -------------------------------------------------------------------------
    // Math.max(0,...) prevents negative amounts on downgrade
    // -------------------------------------------------------------------------

    it("clamps proratedAmount to 0 for downgrades (new < old)", () => {
        const periodStart = new Date(2026, 0, 1);
        const periodEnd   = new Date(2026, 0, 31);
        vi.setSystemTime(new Date(2026, 0, 16)); // 15 days remaining

        const result = calculateProratedCharge({
            oldPlanPrice: 200,
            newPlanPrice: 100,
            interval: "month",
            intervalCount: 1,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
        });

        expect(result.proratedAmount).toBe(0);
        expect(result.daysRemaining).toBe(15);
    });

    // -------------------------------------------------------------------------
    // Result always has at most 2 decimal places
    // -------------------------------------------------------------------------

    it("proratedAmount has at most 2 decimal places", () => {
        const periodStart = new Date(2026, 0, 1);
        const periodEnd   = new Date(2026, 0, 31);
        vi.setSystemTime(new Date(2026, 0, 16)); // 15 days remaining

        const result = calculateProratedCharge({
            oldPlanPrice: 100,
            newPlanPrice: 333,
            interval: "month",
            intervalCount: 1,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
        });

        const decimalPart = result.proratedAmount.toString().split(".")[1] ?? "";
        expect(decimalPart.length).toBeLessThanOrEqual(2);
    });

    // -------------------------------------------------------------------------
    // Result shape — all keys present
    // -------------------------------------------------------------------------

    it("returns all required result keys (proratedAmount, daysRemaining, totalDays, dailyRate)", () => {
        const periodStart = new Date(2026, 0, 1);
        const periodEnd   = new Date(2026, 0, 31);
        vi.setSystemTime(new Date(2026, 0, 16));

        const result = calculateProratedCharge({
            oldPlanPrice: 100,
            newPlanPrice: 200,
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

/**
 * Proration calculation utilities for subscription upgrades
 * Provider-agnostic helpers that work with PayPal, Stripe, MercadoPago, etc.
 */

import { calculateDaysBetween } from "./periods";

export interface ProratedChargeParams {
    oldPlanPrice: number;
    newPlanPrice: number;
    interval: string;
    intervalCount: number;
    currentPeriodStart: Date;
    currentPeriodEnd: Date;
}

export interface ProratedChargeResult {
    proratedAmount: number; // Amount to charge for remainder of period
    daysRemaining: number; // Days left in current billing period
    totalDays: number; // Total days in billing period
    dailyRate: number; // Daily rate for new plan
}

/**
 * Calculate prorated charge for subscription upgrade
 * Formula: (newPlanPrice - oldPlanPrice) × (daysRemaining / totalDays)
 *
 * Example:
 * - Old plan: $10/month, new plan: $50/month
 * - 25 days remaining out of 30-day billing cycle
 * - Proration: ($50 - $10) × (25/30) = $33.33
 *
 * @param params - Proration parameters
 * @returns Prorated charge details
 */
export function calculateProratedCharge(
    params: ProratedChargeParams
): ProratedChargeResult {
    const {
        oldPlanPrice,
        newPlanPrice,
        interval,
        intervalCount,
        currentPeriodStart,
        currentPeriodEnd,
    } = params;

    // Calculate days remaining in current billing period
    const now = new Date();
    const daysRemaining = calculateDaysBetween(now, currentPeriodEnd);
    const totalDays = calculateDaysBetween(
        currentPeriodStart,
        currentPeriodEnd
    );

    // Calculate price difference
    const priceDifference = newPlanPrice - oldPlanPrice;

    // Calculate daily rate for the difference
    const dailyRate = priceDifference / totalDays;

    // Calculate prorated amount
    const proratedAmount = priceDifference * (daysRemaining / totalDays);

    return {
        proratedAmount: Math.max(0, Number(proratedAmount.toFixed(2))),
        daysRemaining,
        totalDays,
        dailyRate: Number(dailyRate.toFixed(4)),
    };
}

/**
 * Determine if proration is needed
 * @param oldPlan - Current active plan
 * @param newPlan - Plan user wants to switch to
 * @returns true if upgrade (needs proration), false otherwise
 */
export function shouldProrate(oldPlan: { price: number }, newPlan: { price: number }): boolean {
    // Prorate only for upgrades (new price > old price)
    return newPlan.price > oldPlan.price;
}

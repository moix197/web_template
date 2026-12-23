import { describe, it, expect } from "vitest";
import { isPaidPeriodSwitch } from "../billingPeriod";

const monthly = { price: 10, interval: "month", intervalCount: 1 };
const yearly = { price: 100, interval: "year", intervalCount: 1 };
const free = { price: 0, interval: "unlimited" };

describe("isPaidPeriodSwitch", () => {
    it.each([
        ["monthly to yearly", monthly, yearly],
        ["yearly to monthly", yearly, monthly],
        ["another interval count", monthly, { ...monthly, intervalCount: 12 }],
        ["a legacy row without interval (monthly) to yearly", { price: 10 }, yearly],
        ["prices stored as text", { ...monthly, price: "10" }, { ...yearly, price: "100" }],
    ])("is true for %s", (_label, current, target) => {
        expect(isPaidPeriodSwitch(current, target)).toBe(true);
    });

    it.each([
        ["the same period", monthly, { ...monthly, price: 30 }],
        ["a missing count, which means 1", { price: 10, interval: "month" }, monthly],
        ["a paid unlimited plan, billed monthly", { price: 5, interval: "unlimited" }, monthly],
        ["12 months and 1 year", { price: 90, interval: "month", intervalCount: 12 }, yearly],
        ["free to paid (new subscription)", free, yearly],
        ["paid to free (cancellation)", yearly, free],
        ["no current plan", null, yearly],
        ["no target", monthly, undefined],
    ])("is false for %s", (_label, current, target) => {
        expect(isPaidPeriodSwitch(current, target)).toBe(false);
    });
});

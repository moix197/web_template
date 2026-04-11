import { describe, it, expect } from "vitest";
import { loadPaypalFixture, listPaypalFixtures } from "@moix197/payments/testing";

describe("loadPaypalFixture", () => {
    it("loads a fixture by name and returns parsed JSON", () => {
        const result = loadPaypalFixture("billing-subscription-activated");

        expect(result).toEqual(
            expect.objectContaining({
                event_type: "BILLING.SUBSCRIPTION.ACTIVATED",
            }),
        );
    });

    it("works with explicit .json extension", () => {
        const result = loadPaypalFixture("billing-subscription-activated.json");

        expect(result).toEqual(
            expect.objectContaining({
                event_type: "BILLING.SUBSCRIPTION.ACTIVATED",
            }),
        );
    });

    it("throws a clear error for a missing fixture", () => {
        expect(() => loadPaypalFixture("nonexistent-fixture")).toThrow(
            /file not found/i,
        );
    });
});

describe("listPaypalFixtures", () => {
    it("returns the list of captured fixture names", () => {
        const fixtures = listPaypalFixtures();

        expect(Array.isArray(fixtures)).toBe(true);
        // All 6 handled events must be present as fixtures
        expect(fixtures).toEqual(
            expect.arrayContaining([
                "billing-subscription-activated",
                "billing-subscription-cancelled",
                "billing-subscription-suspended",
                "payment-sale-completed",
                "payment-capture-completed",
                "payment-capture-denied",
            ]),
        );
    });

    it("does not include the .json extension in names", () => {
        const fixtures = listPaypalFixtures();

        for (const name of fixtures) {
            expect(name).not.toMatch(/\.json$/);
        }
    });
});

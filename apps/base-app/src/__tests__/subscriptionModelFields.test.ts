import { describe, it, expect } from "vitest";
import Subscription from "../data/models/Subscription.model";

// Regression: payments wrote lastBilledAt, which the schema lacked, so mongoose dropped it.
describe("Subscription model fields written by @moix197/payments", () => {
    it.each(["lastBilledAt", "paypalCancelledAt"])("keeps %s (Date, default null)", (field) => {
        const path = Subscription.schema.path(field);
        expect(path?.instance).toBe("Date");
        const doc = new Subscription({});
        expect(doc.get(field)).toBeNull();
    });

    it("does not define the dropped providerCancelledAt", () => {
        expect(Subscription.schema.path("providerCancelledAt")).toBeUndefined();
    });
});

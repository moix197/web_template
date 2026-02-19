import { describe, it, expect } from "vitest";
import { mapIntervalToProvider } from "../helpers/subscription";

describe("mapIntervalToProvider", () => {
    it("returns MONTH for PayPal month", () => {
        expect(mapIntervalToProvider("month", "paypal")).toBe("MONTH");
    });

    it("returns YEAR for PayPal year", () => {
        expect(mapIntervalToProvider("year", "paypal")).toBe("YEAR");
    });

    it("returns monthly for MercadoPago month", () => {
        expect(mapIntervalToProvider("month", "mercadopago")).toBe("monthly");
    });

    it("returns yearly for MercadoPago year", () => {
        expect(mapIntervalToProvider("year", "mercadopago")).toBe("yearly");
    });

    it("falls back to uppercase for unknown interval", () => {
        expect(mapIntervalToProvider("week", "paypal")).toBe("WEEK");
    });
});

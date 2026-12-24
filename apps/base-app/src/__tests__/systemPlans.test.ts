import { describe, expect, it } from "vitest";
import type { ProductPlan } from "@moix197/helpers";
import { buildSystemPlans } from "@/lib/systemPlans";

const pro: ProductPlan = { code: "PRO", name: "Pro", description: "For clinics", price: 30, discount: 10, interval: "month", entitlements: ["Reminders"] };

describe("the plans a new database starts with", () => {
    it("are core's two when the product lists none", () => {
        expect(buildSystemPlans()).toEqual([
            { code: "FREE", name: "Free Tier", price: 0, discount: 0, totalPrice: 0, interval: "unlimited" },
            { code: "PREMIUMT", name: "Premium Team Tier", price: 250, discount: 20, totalPrice: 200, interval: "month" },
        ]);
    });

    it("are the free one and the product's own when it lists some", () => {
        const [free, ...paid] = buildSystemPlans([pro]);
        expect(free).toMatchObject({ code: "FREE", price: 0 });
        expect(paid).toEqual([{ code: "PRO", name: "Pro", desc: "For clinics", price: 30, discount: 10, totalPrice: 27, interval: "month", entitlements: ["Reminders"] }]);
        expect(buildSystemPlans([])).toHaveLength(1);
    });

    it.each<[string, readonly ProductPlan[], RegExp]>([
        ["a priced FREE", [{ ...pro, code: "FREE" }], /core's free plan/],
        ["the same code twice", [pro, pro], /used twice/],
        ["a code with other characters", [{ ...pro, code: "pro plan" }], /capital letters/],
        ["no price", [{ ...pro, price: 0 }], /more than 0/],
        ["a price that is not a number", [{ ...pro, price: Number.NaN }], /more than 0/],
        ["a full discount", [{ ...pro, discount: 100 }], /discount/],
    ])("startup stops on %s", (_name, plans, message) => {
        expect(() => buildSystemPlans(plans)).toThrow(message);
    });
});

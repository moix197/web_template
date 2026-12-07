import { describe, it, expect } from "vitest";
import {
    extractDisplayValues,
    isDowngrade,
} from "../components/generic/utils/computeItemState";
import { buildDeletePresetBody } from "../components/filters/presetRequests";
import type { GridItem } from "../components/generic/types/selectionGridTypes";

function makeItem(overrides: Record<string, unknown> = {}): GridItem {
    return { _id: "p1", name: "Plan", ...overrides } as GridItem;
}

describe("isDowngrade", () => {
    it("compares string prices numerically", () => {
        expect(isDowngrade(makeItem({ price: "9" }), makeItem({ price: "10" }), "price")).toBe(true);
        expect(isDowngrade(makeItem({ price: "10" }), makeItem({ price: "9" }), "price")).toBe(false);
    });

    it("is false for equal or non-numeric prices", () => {
        expect(isDowngrade(makeItem({ price: "10" }), makeItem({ price: 10 }), "price")).toBe(false);
        expect(isDowngrade(makeItem({ price: "free" }), makeItem({ price: "10" }), "price")).toBe(false);
    });

    it("is false without a current item or price field", () => {
        expect(isDowngrade(makeItem(), undefined, "price")).toBe(false);
        expect(isDowngrade(makeItem(), makeItem(), undefined)).toBe(false);
    });
});

describe("extractDisplayValues price", () => {
    const displayConfig = { titleField: "name", priceField: "price", currencyField: "cur" };

    it("is null (nothing rendered) when the price field is missing", () => {
        expect(extractDisplayValues(makeItem(), displayConfig).price).toBeNull();
    });

    it("keeps a zero price and reads a missing currency as empty", () => {
        const values = extractDisplayValues(makeItem({ price: 0 }), displayConfig);
        expect(values.price).toBe(0);
        expect(values.currency).toBe("");
    });
});

describe("buildDeletePresetBody", () => {
    it("sends the tenant record, not text", () => {
        const body = buildDeletePresetBody("x1", { _id: "t1" });
        expect(body).toEqual({ category: "filterPresets", id: "x1", activeTenant: { _id: "t1" } });
        expect(buildDeletePresetBody("x1", undefined).activeTenant).toBeNull();
    });
});

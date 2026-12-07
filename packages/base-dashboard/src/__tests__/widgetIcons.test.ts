import { describe, it, expect } from "vitest";
import { getWidgetIcon } from "../components/widgets/widgetIcons";

describe("getWidgetIcon", () => {
    it("resolves the icon names used by the home configs", () => {
        for (const name of ["FaDollarSign", "FaBook", "FaBuilding", "FaCalendar", "FaHeart"]) {
            expect(typeof getWidgetIcon(name)).toBe("function");
        }
    });

    it("is undefined for unknown, empty and inherited names", () => {
        expect(getWidgetIcon("Nope")).toBeUndefined();
        expect(getWidgetIcon(undefined)).toBeUndefined();
        expect(getWidgetIcon("toString")).toBeUndefined();
    });
});

import { describe, it, expect } from "vitest";
import { DEFAULT_PREFERENCES, UserPreferences } from "../userPreferencesDefaults";

describe("DEFAULT_PREFERENCES", () => {
    it("has all required top-level keys", () => {
        expect(DEFAULT_PREFERENCES).toHaveProperty("theme");
        expect(DEFAULT_PREFERENCES).toHaveProperty("locale");
        expect(DEFAULT_PREFERENCES).toHaveProperty("boxes");
        expect(DEFAULT_PREFERENCES).toHaveProperty("activeFilterPresets");
    });

    it("theme defaults to 'system'", () => {
        expect(DEFAULT_PREFERENCES.theme).toBe("system");
    });

    it("locale defaults to empty string", () => {
        expect(DEFAULT_PREFERENCES.locale).toBe("");
    });

    it("boxes defaults to an empty object", () => {
        expect(DEFAULT_PREFERENCES.boxes).toEqual({});
        expect(typeof DEFAULT_PREFERENCES.boxes).toBe("object");
    });

    it("activeFilterPresets defaults to an empty object", () => {
        expect(DEFAULT_PREFERENCES.activeFilterPresets).toEqual({});
        expect(typeof DEFAULT_PREFERENCES.activeFilterPresets).toBe("object");
    });

    it("has exactly 4 keys (no extra keys)", () => {
        expect(Object.keys(DEFAULT_PREFERENCES)).toHaveLength(4);
    });

    it("exports UserPreferences type that matches the shape", () => {
        // Type-level check: this assignment would fail at compile time if the type is wrong
        const prefs: UserPreferences = {
            theme: "system",
            locale: "",
            boxes: {},
            activeFilterPresets: {},
        };
        expect(prefs).toBeDefined();
    });
});

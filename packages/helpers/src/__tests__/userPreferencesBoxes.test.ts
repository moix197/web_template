import { describe, it, expect } from "vitest";
import { getBoxState, buildBoxPatch } from "../userPreferencesBoxes";
import {
    DEFAULT_PREFERENCES,
    type UserPreferences,
} from "../userPreferencesDefaults";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makePreferences(
    boxes: Record<string, boolean> = {},
): UserPreferences {
    return { ...DEFAULT_PREFERENCES, boxes };
}

// ---------------------------------------------------------------------------
// getBoxState
// ---------------------------------------------------------------------------

describe("getBoxState", () => {
    it("returns true (open) when the boxId key is absent", () => {
        const prefs = makePreferences({});
        expect(getBoxState(prefs, "statsPanel")).toBe(true);
    });

    it("returns the stored value (false = closed) when the key is present", () => {
        const prefs = makePreferences({ statsPanel: false });
        expect(getBoxState(prefs, "statsPanel")).toBe(false);
    });

    it("returns the stored value (true = open) when the key is explicitly set to true", () => {
        const prefs = makePreferences({ statsPanel: true });
        expect(getBoxState(prefs, "statsPanel")).toBe(true);
    });

    it("handles multiple box keys independently", () => {
        const prefs = makePreferences({
            recentItems: false,
            upcomingEvents: true,
        });
        expect(getBoxState(prefs, "recentItems")).toBe(false);
        expect(getBoxState(prefs, "upcomingEvents")).toBe(true);
        // key absent → defaults to true
        expect(getBoxState(prefs, "unknownBox")).toBe(true);
    });
});

// ---------------------------------------------------------------------------
// buildBoxPatch
// ---------------------------------------------------------------------------

describe("buildBoxPatch", () => {
    it("produces a dot-notation path for a simple boxId", () => {
        const { path, value } = buildBoxPatch("statsPanel", false);
        expect(path).toBe("boxes.statsPanel");
        expect(value).toBe(false);
    });

    it("produces the correct path and value when state is open", () => {
        const { path, value } = buildBoxPatch("recentItems", true);
        expect(path).toBe("boxes.recentItems");
        expect(value).toBe(true);
    });

    it("handles kebab-case boxIds correctly", () => {
        const { path, value } = buildBoxPatch("recent-items", false);
        expect(path).toBe("boxes.recent-items");
        expect(value).toBe(false);
    });

    it("path can be passed directly to updatePreference as first argument", () => {
        // Verify the shape matches what useUserPreferences.updatePreference expects:
        // updatePreference("boxes.<boxId>", <boolean>)
        const { path, value } = buildBoxPatch("myWidget", true);
        expect(path.startsWith("boxes.")).toBe(true);
        expect(typeof value).toBe("boolean");
    });
});

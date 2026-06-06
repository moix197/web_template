import { describe, it, expect } from "vitest";
import {
    getBoxState,
    buildBoxPatch,
    buildScalarPatch,
    buildPreferencePatchFromFormData,
} from "../userPreferencesBoxes";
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
// buildBoxPatch — sparse: closed → store false; open → unset key
// ---------------------------------------------------------------------------

describe("buildBoxPatch", () => {
    it("closed=true → set-patch storing false (never true)", () => {
        const patch = buildBoxPatch("main", true);
        expect(patch).toEqual({ path: "boxes.main", value: false });
    });

    it("closed=false → unset-patch (reopen removes the key)", () => {
        const patch = buildBoxPatch("main", false);
        expect(patch).toEqual({ path: "boxes.main", unset: true });
    });

    it("never produces a value:true patch", () => {
        const closedPatch = buildBoxPatch("statsPanel", true);
        const openPatch = buildBoxPatch("statsPanel", false);
        expect("value" in closedPatch && closedPatch.value).not.toBe(true);
        expect("value" in openPatch).toBe(false);
    });

    it("handles kebab-case sectionIds correctly", () => {
        expect(buildBoxPatch("recent-items", true)).toEqual({
            path: "boxes.recent-items",
            value: false,
        });
        expect(buildBoxPatch("recent-items", false)).toEqual({
            path: "boxes.recent-items",
            unset: true,
        });
    });

    it("path is always namespaced under boxes.", () => {
        expect(buildBoxPatch("myWidget", true).path).toBe("boxes.myWidget");
        expect(buildBoxPatch("myWidget", false).path).toBe("boxes.myWidget");
    });
});

// ---------------------------------------------------------------------------
// buildScalarPatch — sets an arbitrary scalar value at a dot-notation path
// ---------------------------------------------------------------------------

describe("buildScalarPatch", () => {
    it("builds a set-patch for the theme scalar", () => {
        expect(buildScalarPatch("theme", "dark")).toEqual({
            path: "theme",
            value: "dark",
        });
    });

    it("builds a set-patch for the locale scalar", () => {
        expect(buildScalarPatch("locale", "es")).toEqual({
            path: "locale",
            value: "es",
        });
    });
});

// ---------------------------------------------------------------------------
// getBoxState — sparse reads (absent = open, false = closed)
// ---------------------------------------------------------------------------

describe("getBoxState (sparse contract)", () => {
    it("returns false when the key is present and false (closed)", () => {
        expect(getBoxState(makePreferences({ main: false }), "main")).toBe(false);
    });

    it("returns true when boxes is empty (absent = open)", () => {
        expect(getBoxState(makePreferences({}), "main")).toBe(true);
    });

    it("returns true for a sibling key that is absent (open)", () => {
        expect(getBoxState(makePreferences({ main: false }), "other")).toBe(true);
    });
});

// ---------------------------------------------------------------------------
// buildPreferencePatchFromFormData — adapts a BasicForm per-field partial
// into a sparse PreferencePatch relative to the inner preferences object
// ---------------------------------------------------------------------------

describe("buildPreferencePatchFromFormData", () => {
    it("flattens a FLAT select theme key to a relative patch", () => {
        expect(
            buildPreferencePatchFromFormData({ "preferences.theme": "dark" }),
        ).toEqual({ path: "theme", value: "dark" });
    });

    it("flattens a FLAT select locale key to a relative patch", () => {
        expect(
            buildPreferencePatchFromFormData({ "preferences.locale": "es" }),
        ).toEqual({ path: "locale", value: "es" });
    });

    it("flattens a NESTED text-input theme leaf to a relative patch", () => {
        expect(
            buildPreferencePatchFromFormData({ preferences: { theme: "dark" } }),
        ).toEqual({ path: "theme", value: "dark" });
    });

    it("ignores top-level tenant-scoping keys (flat shape)", () => {
        expect(
            buildPreferencePatchFromFormData({
                tenantId: "tenant-1",
                userTenantId: "ut-1",
                "preferences.theme": "light",
            }),
        ).toEqual({ path: "theme", value: "light" });
    });

    it("flattens deeper NESTED nesting to a dot-path", () => {
        expect(
            buildPreferencePatchFromFormData({
                preferences: { boxes: { statsPanel: false } },
            }),
        ).toEqual({ path: "boxes.statsPanel", value: false });
    });

    it("flattens a deep FLAT key to a dot-path", () => {
        expect(
            buildPreferencePatchFromFormData({
                "preferences.boxes.statsPanel": false,
            }),
        ).toEqual({ path: "boxes.statsPanel", value: false });
    });

    it("returns null for an empty object", () => {
        expect(buildPreferencePatchFromFormData({})).toBeNull();
    });

    it("returns null when there is no preferences key", () => {
        expect(
            buildPreferencePatchFromFormData({ tenantId: "tenant-1", somethingElse: 1 }),
        ).toBeNull();
    });

    it("returns null for a bare preferences key with no nested leaf", () => {
        expect(buildPreferencePatchFromFormData({ preferences: "x" })).toBeNull();
        expect(buildPreferencePatchFromFormData({ preferences: null })).toBeNull();
    });
});

import { describe, it, expect } from "vitest";
import {
    buildOptimisticPatch,
    stripTransientFields,
    makeVersionKey,
    shouldDiscardResponse,
} from "../utils/optimisticUpdateUtils";

// ---------------------------------------------------------------------------
// buildOptimisticPatch
// ---------------------------------------------------------------------------
describe("buildOptimisticPatch", () => {
    it("merges patch fields onto the existing item", () => {
        const existing = { id: "1", name: "old", status: "active" };
        const patch = { name: "new" };
        const result = buildOptimisticPatch(existing, patch);
        expect(result).toEqual(
            expect.objectContaining({ id: "1", name: "new", status: "active" }),
        );
    });

    it("sets _isPending to true on the result", () => {
        const result = buildOptimisticPatch({ id: "1" }, { name: "new" });
        expect(result._isPending).toBe(true);
    });

    it("overrides an existing _isPending: false with true", () => {
        const existing = { id: "1", _isPending: false };
        const result = buildOptimisticPatch(existing, { name: "new" });
        expect(result._isPending).toBe(true);
    });

    it("does not mutate the original item", () => {
        const existing = { id: "1", name: "old" };
        const existingCopy = { ...existing };
        buildOptimisticPatch(existing, { name: "new" });
        expect(existing).toEqual(existingCopy);
    });

    it("does not mutate the original patch", () => {
        const patch = { name: "new" };
        const patchCopy = { ...patch };
        buildOptimisticPatch({ id: "1" }, patch);
        expect(patch).toEqual(patchCopy);
    });

    it("patch fields take precedence over existing fields", () => {
        const existing = { id: "1", name: "old", count: 5 };
        const patch = { name: "new", count: 10 };
        const result = buildOptimisticPatch(existing, patch);
        expect(result.name).toBe("new");
        expect(result.count).toBe(10);
    });

    it("preserves existing fields not present in the patch", () => {
        const existing = { id: "1", name: "old", extra: "keep" };
        const result = buildOptimisticPatch(existing, { name: "new" });
        expect(result.extra).toBe("keep");
    });
});

// ---------------------------------------------------------------------------
// stripTransientFields
// ---------------------------------------------------------------------------
describe("stripTransientFields", () => {
    it("removes _isPending from the patch", () => {
        const patch = { name: "new", _isPending: true };
        const result = stripTransientFields(patch);
        expect(result).not.toHaveProperty("_isPending");
    });

    it("removes all underscore-prefixed keys", () => {
        const patch = { name: "new", _isPending: true, _localTs: 123, _temp: "x" };
        const result = stripTransientFields(patch);
        expect(Object.keys(result)).toEqual(["name"]);
    });

    it("keeps non-underscore-prefixed fields intact", () => {
        const patch = { name: "new", status: "active", count: 42 };
        const result = stripTransientFields(patch);
        expect(result).toEqual({ name: "new", status: "active", count: 42 });
    });

    it("returns an empty object when all fields are transient", () => {
        const patch = { _isPending: true, _localTs: 123 };
        const result = stripTransientFields(patch);
        expect(result).toEqual({});
    });

    it("returns an empty object for an empty input", () => {
        const result = stripTransientFields({});
        expect(result).toEqual({});
    });

    it("does not mutate the original patch", () => {
        const patch = { name: "new", _isPending: true };
        const patchCopy = { ...patch };
        stripTransientFields(patch);
        expect(patch).toEqual(patchCopy);
    });
});

// ---------------------------------------------------------------------------
// makeVersionKey
// ---------------------------------------------------------------------------
describe("makeVersionKey", () => {
    it("returns category::id format", () => {
        const key = makeVersionKey("filterPresets", "abc123");
        expect(key).toBe("filterPresets::abc123");
    });

    it("works with different categories", () => {
        const a = makeVersionKey("filterPresets", "id1");
        const b = makeVersionKey("userPreferences", "id1");
        expect(a).not.toBe(b);
    });

    it("works with different ids", () => {
        const a = makeVersionKey("filterPresets", "id1");
        const b = makeVersionKey("filterPresets", "id2");
        expect(a).not.toBe(b);
    });

    it("handles empty strings", () => {
        const key = makeVersionKey("", "");
        expect(key).toBe("::");
    });
});

// ---------------------------------------------------------------------------
// shouldDiscardResponse
// ---------------------------------------------------------------------------
describe("shouldDiscardResponse", () => {
    it("returns true when response version is older than current (stale)", () => {
        expect(shouldDiscardResponse(3, 2)).toBe(true);
    });

    it("returns false when response version equals current version", () => {
        expect(shouldDiscardResponse(3, 3)).toBe(false);
    });

    it("returns false when response version is newer than current", () => {
        expect(shouldDiscardResponse(3, 4)).toBe(false);
    });

    it("returns true for version 0 response when current is 1", () => {
        expect(shouldDiscardResponse(1, 0)).toBe(true);
    });

    it("returns false when both versions are 0", () => {
        expect(shouldDiscardResponse(0, 0)).toBe(false);
    });
});

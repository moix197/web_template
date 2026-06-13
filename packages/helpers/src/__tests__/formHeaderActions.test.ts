import { describe, it, expect } from "vitest";
import { shouldRenderFormHeaderActions } from "../formHeaderActions";

// ---------------------------------------------------------------------------
// Fixture factories
// ---------------------------------------------------------------------------

function makeRecord(overrides?: Record<string, unknown>) {
    return { tenantId: "tenant-001", _id: "rec-abc", ...overrides };
}

function makeConfig(headerActions?: unknown[]) {
    if (headerActions === undefined) {
        return {};
    }
    return {
        forms: {
            update: {
                headerActions,
            },
        },
    };
}

// ---------------------------------------------------------------------------
// shouldRenderFormHeaderActions
// ---------------------------------------------------------------------------

describe("shouldRenderFormHeaderActions", () => {
    it("returns true when config declares headerActions + record has _id", () => {
        const config = makeConfig([{ actionType: "updateField", title: "Approve" }]);
        const record = makeRecord();
        expect(shouldRenderFormHeaderActions(config, record)).toBe(true);
    });

    it("returns false when config has no forms key at all", () => {
        expect(shouldRenderFormHeaderActions({}, makeRecord())).toBe(false);
    });

    it("returns false when config has forms but no update key", () => {
        const config = { forms: {} };
        expect(shouldRenderFormHeaderActions(config, makeRecord())).toBe(false);
    });

    it("returns false when config has forms.update but no headerActions key", () => {
        const config = { forms: { update: { values: [] } } };
        expect(shouldRenderFormHeaderActions(config, makeRecord())).toBe(false);
    });

    it("returns false when headerActions is an empty array", () => {
        const config = makeConfig([]);
        expect(shouldRenderFormHeaderActions(config, makeRecord())).toBe(false);
    });

    it("returns false when record is null", () => {
        const config = makeConfig([{ actionType: "updateField" }]);
        expect(shouldRenderFormHeaderActions(config, null)).toBe(false);
    });

    it("returns false when record is undefined", () => {
        const config = makeConfig([{ actionType: "updateField" }]);
        expect(shouldRenderFormHeaderActions(config, undefined)).toBe(false);
    });

    it("returns false when record has no _id field", () => {
        const config = makeConfig([{ actionType: "updateField" }]);
        const record = { tenantId: "tenant-001", name: "Widget" };
        expect(shouldRenderFormHeaderActions(config, record)).toBe(false);
    });

    it("returns false when config itself is null", () => {
        expect(shouldRenderFormHeaderActions(null, makeRecord())).toBe(false);
    });

    it("returns false when config itself is undefined", () => {
        expect(shouldRenderFormHeaderActions(undefined, makeRecord())).toBe(false);
    });
});

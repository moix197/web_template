import { describe, it, expect } from "vitest";
import { AI_DRAFT_PIPELINE_STATUSES } from "../aiEmailDraftHelpers";

describe("AI_DRAFT_PIPELINE_STATUSES", () => {
    const PIPELINE = AI_DRAFT_PIPELINE_STATUSES;

    it("contains all expected in-pipeline statuses", () => {
        expect(PIPELINE).toContain("pending");
        expect(PIPELINE).toContain("classifying");
        expect(PIPELINE).toContain("building_context");
        expect(PIPELINE).toContain("generating");
        expect(PIPELINE).toContain("validating");
        expect(PIPELINE).toContain("regenerating");
    });

    it("does NOT include terminal/actionable statuses", () => {
        const terminal = ["ready", "approved", "sent", "rejected", "failed", "skipped"];
        for (const s of terminal) {
            expect(PIPELINE).not.toContain(s);
        }
    });

    it("does NOT include classified (intermediate but not in indicator scope)", () => {
        expect(PIPELINE).not.toContain("classified");
    });

    it("does NOT include sending / sending_in_progress", () => {
        expect(PIPELINE).not.toContain("sending");
        expect(PIPELINE).not.toContain("sending_in_progress");
    });

    it("has exactly 6 entries", () => {
        expect(PIPELINE).toHaveLength(6);
    });
});

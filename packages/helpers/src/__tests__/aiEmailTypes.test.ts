import { describe, it, expect } from "vitest";
import {
    AiDraftStatusValues,
    isAiDraftTerminal,
    isAiDraftIntermediate,
    isAiDraftActionable,
    isAiDraftPastClassification,
    isAiDraftPastContextBuild,
    isAiDraftPastGeneration,
    isAiDraftPastValidation,
} from "../../index";
import type { AiDraftStatus } from "../../index";

// Exhaustive tests: every status value is checked against every helper.

describe("isAiDraftPastClassification", () => {
    const expected: Record<AiDraftStatus, boolean> = {
        pending: false,
        classifying: false,
        classified: true,
        building_context: true,
        generating: true,
        validating: true,
        ready: true,
        approved: true,
        sending: true,
        sending_in_progress: true,
        sent: true,
        regenerating: false, // valid re-entry point
        rejected: true,
        failed: false,
        skipped: true,
    };

    for (const status of AiDraftStatusValues) {
        it(`returns ${expected[status]} for "${status}"`, () => {
            expect(isAiDraftPastClassification(status)).toBe(expected[status]);
        });
    }
});

describe("isAiDraftPastContextBuild", () => {
    const expected: Record<AiDraftStatus, boolean> = {
        pending: false,
        classifying: false,
        classified: false,
        building_context: false,
        generating: true,
        validating: true,
        ready: true,
        approved: true,
        sending: true,
        sending_in_progress: true,
        sent: true,
        regenerating: false,
        rejected: true,
        failed: true,
        skipped: true,
    };

    for (const status of AiDraftStatusValues) {
        it(`returns ${expected[status]} for "${status}"`, () => {
            expect(isAiDraftPastContextBuild(status)).toBe(expected[status]);
        });
    }
});

describe("isAiDraftPastGeneration", () => {
    const expected: Record<AiDraftStatus, boolean> = {
        pending: false,
        classifying: false,
        classified: false,
        building_context: false,
        generating: false,
        validating: true,
        ready: true,
        approved: true,
        sending: true,
        sending_in_progress: true,
        sent: true,
        regenerating: false,
        rejected: true,
        failed: true,
        skipped: true,
    };

    for (const status of AiDraftStatusValues) {
        it(`returns ${expected[status]} for "${status}"`, () => {
            expect(isAiDraftPastGeneration(status)).toBe(expected[status]);
        });
    }
});

describe("isAiDraftPastValidation", () => {
    const expected: Record<AiDraftStatus, boolean> = {
        pending: false,
        classifying: false,
        classified: false,
        building_context: false,
        generating: false,
        validating: false,
        ready: true,
        approved: true,
        sending: true,
        sending_in_progress: true,
        sent: true,
        regenerating: false,
        rejected: true,
        failed: true,
        skipped: true,
    };

    for (const status of AiDraftStatusValues) {
        it(`returns ${expected[status]} for "${status}"`, () => {
            expect(isAiDraftPastValidation(status)).toBe(expected[status]);
        });
    }
});

// Verify existing helpers still work correctly
describe("isAiDraftTerminal", () => {
    it("returns true for sent, rejected, skipped", () => {
        expect(isAiDraftTerminal("sent")).toBe(true);
        expect(isAiDraftTerminal("rejected")).toBe(true);
        expect(isAiDraftTerminal("skipped")).toBe(true);
    });

    it("returns false for non-terminal statuses", () => {
        expect(isAiDraftTerminal("pending")).toBe(false);
        expect(isAiDraftTerminal("ready")).toBe(false);
        expect(isAiDraftTerminal("sending_in_progress")).toBe(false);
    });
});

describe("isAiDraftIntermediate", () => {
    it("returns true for processing statuses", () => {
        expect(isAiDraftIntermediate("classifying")).toBe(true);
        expect(isAiDraftIntermediate("building_context")).toBe(true);
        expect(isAiDraftIntermediate("generating")).toBe(true);
        expect(isAiDraftIntermediate("validating")).toBe(true);
        expect(isAiDraftIntermediate("regenerating")).toBe(true);
        expect(isAiDraftIntermediate("sending")).toBe(true);
        expect(isAiDraftIntermediate("sending_in_progress")).toBe(true);
    });

    it("returns false for non-intermediate statuses", () => {
        expect(isAiDraftIntermediate("pending")).toBe(false);
        expect(isAiDraftIntermediate("ready")).toBe(false);
        expect(isAiDraftIntermediate("sent")).toBe(false);
    });
});

describe("isAiDraftActionable", () => {
    it("returns true only for ready", () => {
        expect(isAiDraftActionable("ready")).toBe(true);
    });

    it("returns false for all other statuses", () => {
        for (const status of AiDraftStatusValues) {
            if (status !== "ready") {
                expect(isAiDraftActionable(status)).toBe(false);
            }
        }
    });
});

import { describe, it, expect } from "vitest";
import { assertWriteMatched } from "../helpers/assertWriteMatched";

describe("assertWriteMatched", () => {
    it("throws when the update matched no document", () => {
        expect(() => assertWriteMatched({ matchedCount: 0, modifiedCount: 0 }, "invoice")).toThrow(
            "[payments] invoice update matched no document",
        );
    });

    it.each([
        ["a matched update", { matchedCount: 1, modifiedCount: 0 }],
        ["a result without counts (mocked / legacy)", undefined],
    ])("accepts %s", (_label, result) => {
        expect(() => assertWriteMatched(result, "invoice")).not.toThrow();
    });
});

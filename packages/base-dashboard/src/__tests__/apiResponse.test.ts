import { describe, it, expect } from "vitest";
import { readResponseError } from "../utils/apiResponse";

describe("readResponseError", () => {
    it("returns null when there is no error", () => {
        expect(readResponseError({ result: {} })).toBeNull();
        expect(readResponseError(undefined)).toBeNull();
    });

    it("reads response.message for the apiHandler { err: true, message } shape", () => {
        expect(readResponseError({ err: true, message: "No access" })).toBe(
            "No access",
        );
    });

    it("never returns the literal 'true'", () => {
        expect(readResponseError({ err: true })).toBe("Request failed");
    });

    it("keeps the object err form working", () => {
        expect(readResponseError({ err: { message: "bad" } })).toBe("bad");
        expect(readResponseError({ err: "plain" })).toBe("plain");
    });
});

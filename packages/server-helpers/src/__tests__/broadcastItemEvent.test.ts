import { describe, it, expect } from "vitest";
import { shouldBroadcast } from "../routeHelpers";

describe("shouldBroadcast", () => {
    it("(a) returns false when broadcastOnUpdate is false", () => {
        expect(shouldBroadcast({ broadcastOnUpdate: false })).toBe(false);
    });

    it("(b) returns true when broadcastOnUpdate is absent ({})", () => {
        expect(shouldBroadcast({})).toBe(true);
    });

    it("(c) returns true when broadcastOnUpdate is true", () => {
        expect(shouldBroadcast({ broadcastOnUpdate: true })).toBe(true);
    });

    it("(d) returns true when cfg is undefined (default preserved)", () => {
        expect(shouldBroadcast(undefined)).toBe(true);
    });
});

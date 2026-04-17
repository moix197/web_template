import { describe, it, expect } from "vitest";

describe("base-dashboard vitest smoke", () => {
    it("runs", () => {
        expect(1 + 1).toBe(2);
    });

    it("has jsdom environment", () => {
        expect(typeof window).toBe("object");
        expect(typeof document).toBe("object");
    });
});

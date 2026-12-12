import { describe, it, expect } from "vitest";
import * as barrel from "../../index";

describe("package barrel", () => {
    it("does not expose the internal validateUserStatus", () => {
        expect(Object.keys(barrel)).not.toContain("validateUserStatus");
    });
});

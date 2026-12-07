import { describe, it, expect, vi } from "vitest";

vi.mock("next-auth/react", () => ({ signIn: vi.fn(), signOut: vi.fn() }));

import { buildLoginUrl } from "../client/auth";

describe("buildLoginUrl", () => {
    it("keeps the current same-origin path and query as callbackUrl", () => {
        expect(buildLoginUrl("/dashboard/weddings?id=64b000000000000000000001")).toBe(
            "/login?callbackUrl=%2Fdashboard%2Fweddings%3Fid%3D64b000000000000000000001",
        );
    });

    it.each([
        ["protocol-relative", "//evil.example/x"],
        ["backslash trick", "/\\evil.example"],
        ["absolute URL", "https://evil.example/"],
        ["control character", "/dash\nboard"],
        ["empty", ""],
        ["non-string", null],
        ["login page itself", "/login"],
        ["login page with query", "/login?callbackUrl=%2Fdashboard"],
    ])("falls back to plain /login for %s", (_label, path) => {
        expect(buildLoginUrl(path)).toBe("/login");
    });
});

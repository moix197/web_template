import { describe, it, expect } from "vitest";
import { isSafeRelativePath, toSafeRelativePath } from "../safeRelativePath";

describe("isSafeRelativePath", () => {
    it.each([
        "/",
        "/dashboard",
        "/dashboard/acme/clients?tab=1#top",
        "/dashboard/acme?next=//evil.com",
        "/api/auth/pwa-bridge/complete?loginSessionId=abc",
    ])("accepts %s", (url) => {
        expect(isSafeRelativePath(url)).toBe(true);
    });

    it.each([
        "",
        "dashboard",
        "//evil.com",
        "///evil.com",
        "/\\evil.com",
        "\\\\evil.com",
        "/dash\\board",
        "https://evil.com",
        "http://localhost/dashboard",
        "javascript:alert(1)",
        "data:text/html,hi",
        "/\t/evil.com",
        "/\n/evil.com",
        "/dash\u0000",
        " /dashboard",
        // Dot segments the browser resolves to `//evil.com`
        "/dashboard/..//evil.com",
        "/.//evil.com",
        "/%2e//evil.com",
        "/a/%2E%2e//evil.com?x=1",
    ])("rejects %j", (url) => {
        expect(isSafeRelativePath(url)).toBe(false);
    });

    it("rejects non-strings", () => {
        expect(isSafeRelativePath(undefined)).toBe(false);
        expect(isSafeRelativePath(null)).toBe(false);
        expect(isSafeRelativePath(["/dashboard"])).toBe(false);
        expect(isSafeRelativePath({ toString: () => "/x" })).toBe(false);
    });
});

describe("toSafeRelativePath", () => {
    it("returns the path when safe", () => {
        expect(toSafeRelativePath("/dashboard/acme", "/dashboard")).toBe(
            "/dashboard/acme",
        );
    });

    it("returns the fallback when unsafe or missing", () => {
        expect(toSafeRelativePath("//evil.com", "/dashboard")).toBe("/dashboard");
        expect(toSafeRelativePath(null, "/dashboard")).toBe("/dashboard");
    });
});

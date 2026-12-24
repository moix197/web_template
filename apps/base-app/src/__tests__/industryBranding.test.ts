import { describe, it, expect } from "vitest";
import { brand } from "@moix197/product";
import {
    DEFAULT_BRANDING,
    isSafeBrandColor,
    isSafeLogoPath,
    resolveBranding,
} from "../industries/_core/branding";

describe("resolveBranding", () => {
    it("returns the default for no entry or no branding", () => {
        expect(resolveBranding(undefined)).toBe(DEFAULT_BRANDING);
        expect(resolveBranding({ key: "x" })).toBe(DEFAULT_BRANDING);
        expect(DEFAULT_BRANDING).toEqual({ appName: brand.name });
    });

    it("keeps valid values as given", () => {
        expect(resolveBranding({ key: "x", branding: { appName: "Acme CRM", primaryColor: "#0a7" } })).toEqual({
            appName: "Acme CRM",
            primaryColor: "#0a7",
        });
    });

    it("drops an unsafe colour and falls back to the default name", () => {
        const resolved = resolveBranding({ key: "x", branding: { primaryColor: "red;}body{x" } });
        expect(resolved).toEqual({ appName: brand.name });
        expect(resolved.primaryColor).toBeUndefined();
    });

    it.each(["https://evil.example/x.png", "//evil.example/x.png", "javascript:alert(1)", "/a//b.png", "/\\evil"])(
        "drops logo %s",
        (logo) => {
            expect(resolveBranding({ key: "x", branding: { logo } }).logo).toBeUndefined();
        },
    );

    it("keeps a site-relative logo", () => {
        expect(resolveBranding({ key: "x", branding: { logo: "/brands/acme.svg" } }).logo).toBe("/brands/acme.svg");
    });

    it("falls back per field, not all-or-nothing", () => {
        expect(resolveBranding({ key: "x", branding: { appName: "Acme", logo: "//x", primaryColor: "#fff" } })).toEqual({
            appName: "Acme",
            primaryColor: "#fff",
        });
    });

    it("rejects an empty or oversized name", () => {
        expect(resolveBranding({ key: "x", branding: { appName: "   " } }).appName).toBe(brand.name);
        expect(resolveBranding({ key: "x", branding: { appName: "x".repeat(61) } }).appName).toBe(brand.name);
    });
});

describe("validators", () => {
    it.each(["#fff", "#FFFFFF", "#11223344"])("accepts colour %s", (c) => expect(isSafeBrandColor(c)).toBe(true));
    it.each(["fff", "#ff", "#ggg", "#1234567", "red", "#fff;}", 5])("rejects colour %s", (c) =>
        expect(isSafeBrandColor(c)).toBe(false),
    );
    it("accepts and rejects logo paths", () => {
        expect(isSafeLogoPath("/brands/acme.svg")).toBe(true);
        expect(isSafeLogoPath("brands/acme.svg")).toBe(false);
        expect(isSafeLogoPath(undefined)).toBe(false);
    });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { getImageRemotePatterns } from "../../imageRemotePatterns.mjs";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { getSiteUrl } from "@/lib/siteUrl";

afterEach(() => vi.unstubAllEnvs());

function stubSiteEnv(url: string) {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    vi.stubEnv("NEXTAUTH_URL", "");
    vi.stubEnv("BASE_URL", url);
}

describe("getSiteUrl", () => {
    it("takes the first usable URL and keeps only its origin", () => {
        expect(getSiteUrl({ BASE_URL: "https://app.example.com/x/", NEXTAUTH_URL: "https://b.example.com" })).toBe(
            "https://app.example.com",
        );
        expect(getSiteUrl({ BASE_URL: "app.example.com", NEXTAUTH_URL: "https://b.example.com" })).toBe(
            "https://b.example.com",
        );
    });

    it("is undefined when nothing usable is set", () => {
        expect(getSiteUrl({ BASE_URL: " ", NEXTAUTH_URL: "ftp://x" })).toBeUndefined();
    });
});

describe("sitemap and robots", () => {
    it("use the configured site", () => {
        stubSiteEnv("https://app.example.com");
        expect(sitemap().map((entry) => entry.url)).toEqual([
            "https://app.example.com",
            "https://app.example.com/login",
        ]);
        expect(robots().sitemap).toBe("https://app.example.com/sitemap.xml");
    });

    it("name no site when none is configured", () => {
        stubSiteEnv("");
        expect(sitemap()).toEqual([]);
        expect(robots()).not.toHaveProperty("sitemap");
    });
});

describe("getImageRemotePatterns", () => {
    it("allows the storage hosts once each", () => {
        expect(
            getImageRemotePatterns({
                NEXT_PUBLIC_SUPABASE_URL: "https://proj.supabase.co",
                NEXT_PUBLIC_IMAGE_BASE_URL: "https://proj.supabase.co/storage/v1",
            }),
        ).toEqual([{ protocol: "https", hostname: "proj.supabase.co", port: "" }]);
        expect(getImageRemotePatterns({ NEXT_PUBLIC_IMAGE_BASE_URL: "http://localhost:3000/uploads" })).toEqual([
            { protocol: "http", hostname: "localhost", port: "3000" },
        ]);
    });

    it("allows no host when unset or not an http(s) URL", () => {
        expect(getImageRemotePatterns({ NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_IMAGE_BASE_URL: "/uploads" })).toEqual([]);
    });
});

import { afterEach, expect, it, vi } from "vitest";
import sitemap from "@/app/sitemap";

vi.mock("@moix197/product/server", () => ({
    serverSettings: { sitemap: [{ path: "/pricing", priority: 0.5 }] },
}));

afterEach(() => vi.unstubAllEnvs());

it("lists the product's own pages after core's", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    vi.stubEnv("NEXTAUTH_URL", "");
    vi.stubEnv("BASE_URL", "https://app.example.com");
    const entries = sitemap();
    expect(entries.map((entry) => entry.url)).toEqual([
        "https://app.example.com",
        "https://app.example.com/login",
        "https://app.example.com/pricing",
    ]);
    expect(entries[2]).toEqual(expect.objectContaining({ priority: 0.5 }));
    expect(entries[2]).not.toHaveProperty("path");
});

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@moix197/db/server", () => ({
    findOrCreateDocument: vi.fn(),
    insertDocument: vi.fn(),
}));

const URL = "https://project.supabase.co";

describe("getStorageClient", () => {
    beforeEach(() => {
        vi.resetModules();
    });

    it("never falls back to the anon client", async () => {
        const cfg = await import("../../config");
        cfg.initSupabaseClient({ url: URL, anonKey: "anon" });

        expect(() => cfg.getStorageClient()).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
    });

    it("returns the service-role client once initialized", async () => {
        const cfg = await import("../../config");
        cfg.initSupabaseClient({ url: URL, anonKey: "anon" });
        cfg.initSupabaseServiceClient({ url: URL, serviceKey: "service" });

        expect(cfg.getStorageClient()).not.toBe(cfg.getSupabaseClient());
        expect(cfg.isPrivateBucketMode()).toBe(true);
    });
});

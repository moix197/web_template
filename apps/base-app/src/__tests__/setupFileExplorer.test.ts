import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({
    initSupabaseClient: vi.fn(),
    initSupabaseServiceClient: vi.fn(),
    setFileExplorerConfig: vi.fn(),
}));

vi.mock("@/data/models/models", () => ({ basicModels: { fileSystems: {} } }));
vi.mock("@moix197/filex_explorer/config", () => ({
    initSupabaseClient: mocks.initSupabaseClient,
    initSupabaseServiceClient: mocks.initSupabaseServiceClient,
    setFileExplorerConfig: mocks.setFileExplorerConfig,
}));

import { setupFileExplorer } from "../config/setupFileExplorer";

const URL = "https://project.supabase.co";

describe("setupFileExplorer", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubEnv("VERCEL", "");
        vi.stubEnv("STORAGE_ENVIROMENT", "supabase");
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL);
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
        vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service");
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("initializes the service-role client in supabase mode", () => {
        setupFileExplorer();
        expect(mocks.initSupabaseServiceClient).toHaveBeenCalledWith({ url: URL, serviceKey: "service" });
        expect(mocks.setFileExplorerConfig).toHaveBeenCalledWith(expect.objectContaining({ enviroment: "supabase" }));
    });

    it("refuses to start supabase storage without the service-role key (no anon fallback)", () => {
        vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");

        expect(() => setupFileExplorer()).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
        expect(mocks.initSupabaseClient).not.toHaveBeenCalled();
        expect(mocks.initSupabaseServiceClient).not.toHaveBeenCalled();
    });

    it("needs no Supabase keys in local storage mode", () => {
        vi.stubEnv("STORAGE_ENVIROMENT", "");
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
        vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");

        expect(() => setupFileExplorer()).not.toThrow();
        expect(mocks.initSupabaseServiceClient).not.toHaveBeenCalled();
        // uploadFile / createFolder / rename / readStoredFile branch on this:
        // "supabase" here would call the never-initialized storage client.
        expect(mocks.setFileExplorerConfig).toHaveBeenCalledWith(expect.objectContaining({ enviroment: "local" }));
    });

    it("still refuses local storage on Vercel", () => {
        vi.stubEnv("VERCEL", "1");
        vi.stubEnv("STORAGE_ENVIROMENT", "");

        expect(() => setupFileExplorer()).toThrow(/not supported on Vercel/);
        expect(mocks.setFileExplorerConfig).not.toHaveBeenCalled();
    });
});

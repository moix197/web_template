import { describe, it, expect, vi, afterEach } from "vitest";
import { isAllowedFileUrl, validateFileObject } from "../utils/formTyping";

const SUPABASE = "https://proj.supabase.co";
const FILE_ID = "64b7f0c2a1b2c3d4e5f60719";

function makeFileObject(url: string) {
    return { fileId: FILE_ID, name: "a.pdf", url, mimeType: "application/pdf", size: 10 };
}

describe("isAllowedFileUrl", () => {
    const prefixes = [`${SUPABASE}/storage/v1/`, "http://localhost:3000/uploads/"];

    it.each([
        `${SUPABASE}/storage/v1/object/sign/files/t/a.pdf?token=x`,
        "http://localhost:3000/uploads/t/books/a.pdf",
    ])("accepts storage url %s", (url) => {
        expect(isAllowedFileUrl(url, prefixes)).toBe(true);
    });

    it.each([
        "http://169.254.169.254/latest/meta-data",
        "https://evil.example/a.pdf",
        `${SUPABASE}/rest/v1/users`,
        `${SUPABASE}/storage/v1/../../rest/v1/users`,
        `https://proj.supabase.co.evil.example/storage/v1/a.pdf`,
        `https://user:pw@proj.supabase.co/storage/v1/a.pdf`,
        "file:///etc/passwd",
        "not a url",
    ])("rejects %s", (url) => {
        expect(isAllowedFileUrl(url, prefixes)).toBe(false);
    });

    it("allows only https when no storage is configured", () => {
        expect(isAllowedFileUrl("https://cdn.example/a.pdf", [])).toBe(true);
        expect(isAllowedFileUrl("http://cdn.example/a.pdf", [])).toBe(false);
    });
});

describe("validateFileObject url rule", () => {
    afterEach(() => vi.unstubAllEnvs());

    it("accepts a url on the configured Supabase storage", () => {
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE);
        expect(validateFileObject(makeFileObject(`${SUPABASE}/storage/v1/object/public/files/a.pdf`)).err).toBe(false);
    });

    it("accepts a local storage url in local mode", () => {
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
        vi.stubEnv("NEXT_PUBLIC_IMAGE_BASE_URL", "http://localhost:3000/uploads");
        expect(validateFileObject(makeFileObject("http://localhost:3000/uploads/t/a.pdf")).err).toBe(false);
    });

    it("rejects an internal url", () => {
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE);
        expect(validateFileObject(makeFileObject("http://169.254.169.254/latest")).err).toBe(true);
    });
});

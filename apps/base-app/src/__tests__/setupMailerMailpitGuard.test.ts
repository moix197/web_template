import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { isMailpitOnPublicUrl } from "@/config/setupMailer";

const SECRET_SMTP_URL = "smtp://user:s3cret-pass@mailpit:1025";

describe("isMailpitOnPublicUrl (backstop invariant)", () => {
    it.each([
        ["mailpit + public NEXTAUTH_URL", { SMTP_URL: "smtp://mailpit:1025", NEXTAUTH_URL: "https://app.example.com" }, true],
        ["mailpit + public BASE_URL only", { SMTP_URL: "smtp://mailpit:1025", BASE_URL: "https://app.example.com" }, true],
        ["mailpit + localhost", { SMTP_URL: "smtp://mailpit:1025", NEXTAUTH_URL: "http://localhost:3000" }, false],
        ["mailpit + 127.0.0.1", { SMTP_URL: "smtp://mailpit:1025", NEXTAUTH_URL: "http://127.0.0.1:3000" }, false],
        ["mailpit + ::1", { SMTP_URL: "smtp://mailpit:1025", NEXTAUTH_URL: "http://[::1]:3000" }, false],
        ["mailpit + *.localhost", { SMTP_URL: "smtp://mailpit:1025", NEXTAUTH_URL: "http://app.localhost:3000" }, false],
        ["mailpit + no URL set", { SMTP_URL: "smtp://mailpit:1025" }, false],
        ["real SMTP + public URL", { SMTP_URL: "smtp://smtp.mail.example.com:587", NEXTAUTH_URL: "https://app.example.com" }, false],
        ["malformed SMTP_URL", { SMTP_URL: "::not a url::", NEXTAUTH_URL: "https://app.example.com" }, false],
        ["malformed app URL", { SMTP_URL: "smtp://mailpit:1025", NEXTAUTH_URL: "not a url" }, false],
        ["no SMTP_URL", { NEXTAUTH_URL: "https://app.example.com" }, false],
        ["NEXTAUTH_URL wins over BASE_URL", { SMTP_URL: "smtp://mailpit:1025", NEXTAUTH_URL: "http://localhost:3000", BASE_URL: "https://app.example.com" }, false],
    ])("%s → %s", (_label, env, expected) => {
        expect(isMailpitOnPublicUrl(env)).toBe(expected);
    });

    it("never throws on malformed input", () => {
        expect(() => isMailpitOnPublicUrl({ SMTP_URL: "%%%", NEXTAUTH_URL: "%%%" })).not.toThrow();
    });
});

describe("setupMailer backstop log", () => {
    const savedEnv = { ...process.env };
    let errorSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        vi.resetModules();
        errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        delete process.env.BASE_URL;
    });

    afterEach(() => {
        errorSpy.mockRestore();
        process.env = { ...savedEnv };
    });

    async function runSetupMailer(times = 1): Promise<void> {
        const { setupMailer } = await import("@/config/setupMailer");
        for (let i = 0; i < times; i++) setupMailer();
    }

    it("logs one loud error without the URL or credentials when Mailpit meets a public URL", async () => {
        process.env.SMTP_URL = SECRET_SMTP_URL;
        process.env.NEXTAUTH_URL = "https://app.example.com";

        await expect(runSetupMailer(3)).resolves.toBeUndefined();

        expect(errorSpy).toHaveBeenCalledTimes(1);
        const message = String(errorSpy.mock.calls[0]?.[0]);
        expect(message).toContain("Mailpit");
        expect(message).not.toContain("s3cret-pass");
        expect(message).not.toContain("user:");
        expect(message).not.toContain("smtp://");
        expect(message).not.toContain("app.example.com");
    });

    it("stays silent locally", async () => {
        process.env.SMTP_URL = "smtp://mailpit:1025";
        process.env.NEXTAUTH_URL = "http://localhost:3000";

        await runSetupMailer();

        expect(errorSpy).not.toHaveBeenCalled();
    });

    it("does not throw or log on a malformed SMTP_URL", async () => {
        process.env.SMTP_URL = "::not a url::";
        process.env.NEXTAUTH_URL = "https://app.example.com";

        await expect(runSetupMailer()).resolves.toBeUndefined();

        expect(errorSpy).not.toHaveBeenCalled();
    });
});

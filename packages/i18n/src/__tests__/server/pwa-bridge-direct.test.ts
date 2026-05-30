/**
 * Phase 5 — pwa-bridge/poll special case: serverT with explicit localeOverride
 *
 * The pwa-bridge/poll route returns NextResponse.json directly (bypasses apiHandler's catch).
 * Instead of reading locale from ALS, it calls serverT with an explicit localeOverride parsed
 * from the Accept-Language header. This test guards against regressions where the
 * direct-override path silently falls back to a missing-key placeholder.
 */
import { describe, it, expect } from "vitest";
import { serverT } from "../../server/serverT";
import { uiStrings } from "../../uiStrings";

describe("pwa-bridge/poll — serverT with explicit localeOverride (no apiHandler / ALS)", () => {
    it("errors.pwaBridgeSessionExpired ES returns the exact Spanish string", () => {
        const result = serverT("errors.pwaBridgeSessionExpired", {}, "es");
        expect(result).toBe(uiStrings.errors.pwaBridgeSessionExpired.es);
        expect(result).toBeTruthy();
        expect(result).not.toBe("errors.pwaBridgeSessionExpired");
    });

    it("errors.pwaBridgeSessionExpired EN returns the exact English string", () => {
        const result = serverT("errors.pwaBridgeSessionExpired", {}, "en");
        expect(result).toBe(uiStrings.errors.pwaBridgeSessionExpired.en);
        expect(result).toBeTruthy();
        expect(result).not.toBe("errors.pwaBridgeSessionExpired");
    });

    it("errors.pwaBridgeSessionExpired without localeOverride falls back to EN (ALS not initialized)", () => {
        // Outside any runWithLocale context, getRequestLocale() returns "en"
        const result = serverT("errors.pwaBridgeSessionExpired");
        expect(result).toBe(uiStrings.errors.pwaBridgeSessionExpired.en);
        expect(result).toBeTruthy();
        expect(result).not.toBe("errors.pwaBridgeSessionExpired");
    });

    it("ES string is different from EN string (actual translation, not passthrough)", () => {
        const en = serverT("errors.pwaBridgeSessionExpired", {}, "en");
        const es = serverT("errors.pwaBridgeSessionExpired", {}, "es");
        expect(en).not.toBe(es);
    });
});

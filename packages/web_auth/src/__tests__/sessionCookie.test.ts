import { afterEach, describe, expect, it, vi } from "vitest";
import { usesSecureSessionCookie } from "../server/sessionCookie";

describe("usesSecureSessionCookie (Auth.js parity)", () => {
    afterEach(() => vi.unstubAllEnvs());

    it.each([
        ["AUTH_URL https", "https://app.example.com", undefined, "http://internal:3000", true],
        ["AUTH_URL http, even in production", "http://app.local", undefined, "https://app.local", false],
        ["AUTH_URL wins over NEXTAUTH_URL", "http://app.local", "https://app.example.com", "https://x", false],
        ["NEXTAUTH_URL when AUTH_URL unset", undefined, "https://app.example.com", "http://internal", true],
        ["empty AUTH_URL falls back to the request (like reqWithEnvURL)", "", "https://app.example.com", "http://x", false],
        ["no env URL: https request", undefined, undefined, "https://app.vercel.app/api/x", true],
        ["no env URL: http request", undefined, undefined, "http://localhost:3000/api/x", false],
        ["invalid URL", "not a url", undefined, "https://x", false],
    ])("%s", (_label, authUrl: string | undefined, nextAuthUrl: string | undefined, requestUrl, expected) => {
        vi.stubEnv("NODE_ENV", "production");
        vi.stubEnv("AUTH_URL", authUrl);
        vi.stubEnv("NEXTAUTH_URL", nextAuthUrl);
        expect(usesSecureSessionCookie(requestUrl)).toBe(expected);
    });
});

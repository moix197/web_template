import { describe, it, expect } from "vitest";
import { getSessionTokenFromCookieHeader } from "../sessionCookie";

describe("getSessionTokenFromCookieHeader", () => {
    it("reads each supported Auth.js cookie name", () => {
        expect(getSessionTokenFromCookieHeader("authjs.session-token=a")).toBe("a");
        expect(getSessionTokenFromCookieHeader("__Secure-authjs.session-token=b")).toBe("b");
        expect(getSessionTokenFromCookieHeader("next-auth.session-token=c")).toBe("c");
        expect(getSessionTokenFromCookieHeader("__Secure-next-auth.session-token=d")).toBe("d");
    });

    it("picks the token in priority order", () => {
        expect(
            getSessionTokenFromCookieHeader(
                "__Secure-authjs.session-token=b; next-auth.session-token=c"
            )
        ).toBe("b");
        expect(
            getSessionTokenFromCookieHeader(
                "__Secure-next-auth.session-token=d; next-auth.session-token=c; authjs.session-token=a"
            )
        ).toBe("a");
    });

    it("keeps the first value when a cookie name repeats", () => {
        expect(
            getSessionTokenFromCookieHeader("authjs.session-token=a; authjs.session-token=z")
        ).toBe("a");
    });

    it("finds the token among unrelated cookies and decodes it", () => {
        expect(
            getSessionTokenFromCookieHeader("theme=dark; authjs.session-token=a%2Eb; lang=es")
        ).toBe("a.b");
    });

    it("skips an empty session cookie and falls back to the next name", () => {
        expect(
            getSessionTokenFromCookieHeader("authjs.session-token=; next-auth.session-token=c")
        ).toBe("c");
    });

    it("returns null when there is no header or no session cookie", () => {
        expect(getSessionTokenFromCookieHeader("")).toBeNull();
        expect(getSessionTokenFromCookieHeader(undefined)).toBeNull();
        expect(getSessionTokenFromCookieHeader("theme=dark; lang=es")).toBeNull();
        expect(getSessionTokenFromCookieHeader("authjs.session-token=")).toBeNull();
        expect(getSessionTokenFromCookieHeader("garbage-without-equals")).toBeNull();
    });
});

/**
 * Phase 2 — Auth-family errors namespace key tests
 *
 * For each new `errors.*` key added in Phase 2:
 *   - serverT(key, {}, "es") returns a non-empty Spanish string (not the key itself, not undefined)
 *   - serverT(key, {}, "en") returns the expected English string from uiStrings
 */
import { describe, it, expect } from "vitest";
import { serverT } from "../../server/serverT";
import { uiStrings } from "../../uiStrings";

const PHASE_2_KEYS = [
    "errors.serverConfigError",
    "errors.emailRequired",
    "errors.invalidEmailFormat",
    "errors.loginSessionIdRequired",
    "errors.providerRequired",
    "errors.invalidProvider",
    "errors.invitationExpired",
] as const;

describe("Phase 2 auth-family errors — EN strings", () => {
    it("errors.serverConfigError EN matches uiStrings", () => {
        expect(serverT("errors.serverConfigError", {}, "en")).toBe(uiStrings.errors.serverConfigError.en);
    });

    it("errors.emailRequired EN matches uiStrings", () => {
        expect(serverT("errors.emailRequired", {}, "en")).toBe(uiStrings.errors.emailRequired.en);
    });

    it("errors.invalidEmailFormat EN matches uiStrings", () => {
        expect(serverT("errors.invalidEmailFormat", {}, "en")).toBe(uiStrings.errors.invalidEmailFormat.en);
    });

    it("errors.loginSessionIdRequired EN matches uiStrings", () => {
        expect(serverT("errors.loginSessionIdRequired", {}, "en")).toBe(uiStrings.errors.loginSessionIdRequired.en);
    });

    it("errors.providerRequired EN matches uiStrings", () => {
        expect(serverT("errors.providerRequired", {}, "en")).toBe(uiStrings.errors.providerRequired.en);
    });

    it("errors.invalidProvider EN matches uiStrings", () => {
        expect(serverT("errors.invalidProvider", {}, "en")).toBe(uiStrings.errors.invalidProvider.en);
    });

    it("errors.invitationExpired EN matches uiStrings", () => {
        expect(serverT("errors.invitationExpired", {}, "en")).toBe(uiStrings.errors.invitationExpired.en);
    });
});

describe("Phase 2 auth-family errors — ES strings (non-empty, not the key)", () => {
    it("errors.serverConfigError ES is a non-empty string, not the key", () => {
        const result = serverT("errors.serverConfigError", {}, "es");
        expect(result).toBeTruthy();
        expect(result).not.toBe("errors.serverConfigError");
        expect(result).toBe(uiStrings.errors.serverConfigError.es);
    });

    it("errors.emailRequired ES is a non-empty string, not the key", () => {
        const result = serverT("errors.emailRequired", {}, "es");
        expect(result).toBeTruthy();
        expect(result).not.toBe("errors.emailRequired");
        expect(result).toBe(uiStrings.errors.emailRequired.es);
    });

    it("errors.invalidEmailFormat ES is a non-empty string, not the key", () => {
        const result = serverT("errors.invalidEmailFormat", {}, "es");
        expect(result).toBeTruthy();
        expect(result).not.toBe("errors.invalidEmailFormat");
        expect(result).toBe(uiStrings.errors.invalidEmailFormat.es);
    });

    it("errors.loginSessionIdRequired ES is a non-empty string, not the key", () => {
        const result = serverT("errors.loginSessionIdRequired", {}, "es");
        expect(result).toBeTruthy();
        expect(result).not.toBe("errors.loginSessionIdRequired");
        expect(result).toBe(uiStrings.errors.loginSessionIdRequired.es);
    });

    it("errors.providerRequired ES is a non-empty string, not the key", () => {
        const result = serverT("errors.providerRequired", {}, "es");
        expect(result).toBeTruthy();
        expect(result).not.toBe("errors.providerRequired");
        expect(result).toBe(uiStrings.errors.providerRequired.es);
    });

    it("errors.invalidProvider ES is a non-empty string, not the key", () => {
        const result = serverT("errors.invalidProvider", {}, "es");
        expect(result).toBeTruthy();
        expect(result).not.toBe("errors.invalidProvider");
        expect(result).toBe(uiStrings.errors.invalidProvider.es);
    });

    it("errors.invitationExpired ES is a non-empty string, not the key", () => {
        const result = serverT("errors.invitationExpired", {}, "es");
        expect(result).toBeTruthy();
        expect(result).not.toBe("errors.invitationExpired");
        expect(result).toBe(uiStrings.errors.invitationExpired.es);
    });
});

describe("Phase 2 auth-family errors — no undefined values", () => {
    for (const key of PHASE_2_KEYS) {
        it(`${key} has defined EN and ES leaves in uiStrings`, () => {
            const result = serverT(key, {}, "en");
            expect(result).toBeDefined();
            expect(result).not.toBe(key);

            const resultEs = serverT(key, {}, "es");
            expect(resultEs).toBeDefined();
            expect(resultEs).not.toBe(key);
        });
    }
});
